import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  clampMapViewToNepal, isMapDragGesture, mapTiles, panMapView,
  pinPixelPosition, pointFromMapClick, zoomMapAtPoint,
  type MapView, type PinPoint,
} from "./location-input";
import "./osm-map.css";

export interface OsmMarker extends PinPoint {
  id: string;
  label: string;
  title?: string;
  className?: string;
  content: ReactNode;
  onClick?: () => void;
}

/**
 * Real slippy map (OSM tiles, no API key/billing) replacing the old
 * iframe+painted-pin maps (Silver, 1 Jan 2027: "pin floats here and
 * there, map moves with cursor, if i press i can take that pin to any
 * other country").
 *
 * Behaviour, like a real map:
 * - Drag pans the map live; pins stay fixed to their coordinates and
 *   move WITH the map, never following the cursor.
 * - A pin is placed only on a deliberate click/tap (press that did not
 *   move >6px). Dragging never drops/moves a pin on release.
 * - Scroll-wheel zooms at the cursor; pinch zooms; +/- buttons zoom.
 * - The view is clamped to Nepal — it cannot be dragged abroad.
 * - Read-only maps (Where to redeem) pass no onMapClick:
 *   pan/zoom only, pins fixed and tappable.
 */
export function OsmMap({ initialView, view: controlledView, onViewChange, markers = [],
  onMapClick, ariaLabel, className = "" }: {
  initialView: MapView;
  view?: MapView;
  onViewChange?: (view: MapView) => void;
  markers?: OsmMarker[];
  onMapClick?: (pin: PinPoint) => void;
  ariaLabel: string;
  className?: string;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 420 });
  const [internalView, setInternalView] = useState<MapView>(() =>
    clampMapViewToNepal(initialView, 800, 420));
  const view = controlledView ?? internalView;
  const viewRef = useRef(view);
  viewRef.current = view;
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const setView = (next: MapView) => {
    const clamped = clampMapViewToNepal(next, sizeRef.current.width, sizeRef.current.height);
    if (!controlledView) setInternalView(clamped);
    onViewChange?.(clamped);
  };
  const setViewRef = useRef(setView);
  setViewRef.current = setView;

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const update = () => setSize({
      width: Math.max(280, el.clientWidth),
      height: Math.max(200, el.clientHeight || 360),
    });
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);

  // Wheel zoom at cursor. Non-passive so the page does not scroll while
  // zooming the map; only over the map itself.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const step = e.deltaY < 0 ? 1 : -1;
      setViewRef.current(zoomMapAtPoint(viewRef.current, rect.width, rect.height,
        e.clientX - rect.left, e.clientY - rect.top, viewRef.current.zoom + step));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    startX: number; startY: number; lastX: number; lastY: number;
    moved: boolean; pinchDist: number | null; multiTouch: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      gesture.current = {
        startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY,
        moved: false, pinchDist: null, multiTouch: false,
      };
    } else if (gesture.current) {
      gesture.current.multiTouch = true;
      gesture.current.moved = true;
      const pts = [...pointers.current.values()];
      gesture.current.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rect = frameRef.current!.getBoundingClientRect();
    if (pointers.current.size === 2 && g.pinchDist) {
      const pts = [...pointers.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (Math.abs(dist - g.pinchDist) > 24) {
        const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
        setView(zoomMapAtPoint(view, rect.width, rect.height, midX, midY,
          view.zoom + (dist > g.pinchDist ? 1 : -1)));
        g.pinchDist = dist;
      }
      return;
    }
    if (pointers.current.size !== 1) return;
    const dx = e.clientX - g.lastX, dy = e.clientY - g.lastY;
    g.lastX = e.clientX; g.lastY = e.clientY;
    if (isMapDragGesture(e.clientX - g.startX, e.clientY - g.startY)) {
      g.moved = true;
      setDragging(true);
    }
    // Live pan: map and pins move together under the hand.
    if (g.moved && (dx || dy)) setView(panMapView(view, dx, dy, rect.width, rect.height));
  };

  const endPointer = (e: React.PointerEvent, cancelled = false) => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) return;
    gesture.current = null;
    setDragging(false);
    if (!g || cancelled || g.moved || g.multiTouch || !onMapClick) return;
    // Deliberate click/tap only — a drag release never drops the pin.
    const rect = frameRef.current!.getBoundingClientRect();
    onMapClick(pointFromMapClick(view, rect.width, rect.height,
      e.clientX - rect.left, e.clientY - rect.top));
  };

  const tiles = mapTiles(view, size.width, size.height);
  return (
    <div ref={frameRef} className={`sg-osm-map ${className}${dragging ? " is-dragging" : ""}`}
      role="application" aria-label={ariaLabel} tabIndex={0}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={(e) => endPointer(e)} onPointerCancel={(e) => endPointer(e, true)}
      onKeyDown={(e) => {
        const step = 80;
        if (e.key === "ArrowLeft") setView(panMapView(view, step, 0, size.width, size.height));
        else if (e.key === "ArrowRight") setView(panMapView(view, -step, 0, size.width, size.height));
        else if (e.key === "ArrowUp") setView(panMapView(view, 0, step, size.width, size.height));
        else if (e.key === "ArrowDown") setView(panMapView(view, 0, -step, size.width, size.height));
        else if (e.key === "+" || e.key === "=")
          setView(zoomMapAtPoint(view, size.width, size.height, size.width / 2, size.height / 2, view.zoom + 1));
        else if (e.key === "-")
          setView(zoomMapAtPoint(view, size.width, size.height, size.width / 2, size.height / 2, view.zoom - 1));
        else if (e.key === "Enter" && onMapClick) onMapClick({ lat: view.lat, lng: view.lng });
        else return;
        e.preventDefault();
      }}>
      {tiles.map((tile) => (
        <img key={tile.key} className="sg-osm-tile" src={tile.url} alt="" aria-hidden
          draggable={false} loading="eager" decoding="async"
          style={{ left: tile.left, top: tile.top }} />
      ))}
      {markers.map((marker) => {
        const pos = pinPixelPosition(view, marker, size.width, size.height);
        if (pos.x < -40 || pos.y < -40 || pos.x > size.width + 40 || pos.y > size.height + 40)
          return null;
        const style = { left: pos.x, top: pos.y };
        return marker.onClick ? (
          <button key={marker.id} type="button" className={`sg-osm-marker ${marker.className ?? ""}`}
            style={style} aria-label={marker.label} title={marker.title ?? marker.label}
            onClick={marker.onClick}>{marker.content}</button>
        ) : (
          <span key={marker.id} className={`sg-osm-marker ${marker.className ?? ""}`}
            style={style} role="img" aria-label={marker.label} title={marker.title ?? marker.label}>
            {marker.content}</span>
        );
      })}
      <div className="sg-osm-zoom">
        <button type="button" aria-label="Zoom in"
          onClick={() => setView(zoomMapAtPoint(view, size.width, size.height, size.width / 2, size.height / 2, view.zoom + 1))}>+</button>
        <button type="button" aria-label="Zoom out"
          onClick={() => setView(zoomMapAtPoint(view, size.width, size.height, size.width / 2, size.height / 2, view.zoom - 1))}>−</button>
      </div>
      <small className="sg-osm-attrib">Map ©{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer"
          onPointerDown={(e) => e.stopPropagation()}>OpenStreetMap contributors</a></small>
    </div>
  );
}
