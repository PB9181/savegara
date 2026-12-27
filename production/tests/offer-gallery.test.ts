import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite available Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";

function makeD1() {
  const db = new DatabaseSync(":memory:");
  const root = join(process.cwd(), "database");
  db.exec(readFileSync(join(root, "schema.sql"), "utf8"));
  db.exec(readFileSync(join(root, "seed-demo.sql"), "utf8"));
  const prepare = (sql: string) => {
    let params: unknown[] = [];
    const stmt = {
      bind(...p: unknown[]) { params = p; return stmt; },
      async first() { return db.prepare(sql).get(...(params as any[])) ?? null; },
      async all() { return { results: db.prepare(sql).all(...(params as any[])) }; },
      async run() { const r = db.prepare(sql).run(...(params as any[])); return { meta: { changes: Number(r.changes) } }; },
    };
    return stmt;
  };
  return { prepare, batch: async (s: any[]) => Promise.all(s.map((x) => x.run())) } as any;
}
function makeR2() {
  const objects = new Map<string, any>();
  return { objects,
    async put(key: string, bytes: any, opts: any) { objects.set(key, { bytes, ...opts, httpEtag: `"${key}"` }); },
    async get(key: string) { const o = objects.get(key); return o ? { ...o, body: o.bytes } : null; },
    async delete(key: string) { objects.delete(key); } };
}
async function req(db: any, media: any, path: string, opts: any = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json", ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test", MEDIA: media });
  return { status: res.status, json: await res.json() as any };
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
async function upload(db: any, media: any, token: string, offerId: string, position?: string) {
  const form = new FormData();
  form.append("photo", new File([PNG as any], "new.png", { type: "image/png" }));
  if (position) form.append("position", position);
  const res = await app.request(`/api/v1/vendor/offers/${offerId}/photo`, {
    method: "POST", headers: { authorization: `Bearer ${token}` }, body: form,
  }, { DB: db, APP_ENV: "test", MEDIA: media });
  return { status: res.status, json: await res.json() as any };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("duplicate edit + photo gallery", () => {
  it("edit duplicate: title saves, new photo becomes cover, old removed, original untouched", async () => {
    const db = makeD1(); const media = makeR2();
    const vendor = await req(db, media, "/api/v1/vendor/auth/login", { method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const token = vendor.json.token;
    // Original with an uploaded (shared-after-duplicate) cover photo
    const up0 = await upload(db, media, token, "demo_deal");
    expect(up0.status).toBe(201);
    const oldCover = up0.json.photoUrl;
    const dup = await req(db, media, "/api/v1/vendor/offers/demo_deal/duplicate",
      { method: "POST", token, body: {} });
    const copyId = dup.json.offer.id;
    expect(dup.json.offer.photoUrls).toContain(oldCover);

    // Vendor changes picture on the copy: upload as new cover
    const up1 = await upload(db, media, token, copyId, "front");
    expect(up1.status).toBe(201);
    expect(up1.json.photoUrls[0]).toBe(up1.json.photoUrl);

    // Vendor edits title + removes old photo + saves & goes live
    const patch = await req(db, media, `/api/v1/vendor/offers/${copyId}`, { method: "PATCH", token,
      body: { title: "Full Body Massage Deluxe", publish: true, photoUrls: [up1.json.photoUrl] } });
    expect(patch.status).toBe(200);
    expect(patch.json.offer.title).toBe("Full Body Massage Deluxe");
    expect(patch.json.offer.status).toBe("live");
    expect(patch.json.offer.photoUrl).toBe(up1.json.photoUrl);
    expect(patch.json.offer.photoUrls).toEqual([up1.json.photoUrl]);

    const offers = await req(db, media, "/api/v1/vendor/offers", { token });
    const copy = offers.json.offers.find((o: any) => o.id === copyId);
    const original = offers.json.offers.find((o: any) => o.id === "demo_deal");
    expect(copy.title).toBe("Full Body Massage Deluxe");
    expect(copy.photoUrl).toBe(up1.json.photoUrl);
    // Original still has its photo and the shared R2 object was NOT deleted
    expect(original.photoUrls).toContain(oldCover);
    expect(media.objects.has(oldCover.replace("/media/", ""))).toBe(true);
  });

  it("reorder via PATCH photoUrls; removing unshared photo deletes its R2 object", async () => {
    const db = makeD1(); const media = makeR2();
    const vendor = await req(db, media, "/api/v1/vendor/auth/login", { method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const token = vendor.json.token;
    const a = await upload(db, media, token, "demo_deal");
    const b = await upload(db, media, token, "demo_deal");
    const reorder = await req(db, media, "/api/v1/vendor/offers/demo_deal", { method: "PATCH", token,
      body: { photoUrls: [b.json.photoUrl, a.json.photoUrl] } });
    expect(reorder.json.offer.photoUrls).toEqual([b.json.photoUrl, a.json.photoUrl]);
    const remove = await req(db, media, "/api/v1/vendor/offers/demo_deal", { method: "PATCH", token,
      body: { photoUrls: [b.json.photoUrl] } });
    expect(remove.json.offer.photoUrls).toEqual([b.json.photoUrl]);
    expect(media.objects.has(a.json.photoUrl.replace("/media/", ""))).toBe(false);
    expect(media.objects.has(b.json.photoUrl.replace("/media/", ""))).toBe(true);
  });

  it("UI: visible gallery manager with cover/remove/reorder/add-many", () => {
    const vendorApp = read("src/vendor/App.tsx");
    const css = read("src/shared/portal.css");
    expect(vendorApp).toContain("Offer photos");
    expect(vendorApp).toContain("Make cover");
    expect(vendorApp).toContain("Remove photo");
    expect(vendorApp).toContain("Move photo earlier");
    expect(vendorApp).toContain("Move photo later");
    expect(vendorApp).toContain("Add photos");
    expect(vendorApp).not.toContain("they append to the gallery when you save");
    expect(css).toContain(".pt-gallery");
  });
});
