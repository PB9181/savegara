/** Browser voice for Ask SaveGara.
 * Speech recognition uses the browser's Web Speech API where available
 * (Chrome/Edge/Android Chrome are the usual support; Safari/Firefox vary).
 * SaveGara receives only the final text question — no audio is uploaded to
 * SaveGara. The browser vendor may process recognition audio under its own
 * privacy terms, which the chat UI states plainly.
 * Speech synthesis is fully on-device/browser-provided. */

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives?: number;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export function getSpeechRecognitionCtor(
  win: any = typeof window !== "undefined" ? window : undefined,
): (new () => SpeechRecognitionLike) | null {
  if (!win) return null;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function speechRecognitionSupported(
  win: any = typeof window !== "undefined" ? window : undefined,
) {
  return !!getSpeechRecognitionCtor(win);
}

export function speechSynthesisSupported(
  win: any = typeof window !== "undefined" ? window : undefined,
) {
  return !!win?.speechSynthesis && typeof win.SpeechSynthesisUtterance === "function";
}

/** Strip markdown/emoji-ish decoration so spoken answers sound natural. */
export function cleanSpeechText(text: string) {
  return text
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/[*_`#>]/g, "")
    .replace(/[🎟️🎉⭐🍀💬🎡🏆🗓️👆✓•]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 900);
}

export function chooseVoice(
  voices: { name: string; lang: string; default?: boolean }[],
  preferredLang = "en-NP",
) {
  if (!voices.length) return null;
  const exact = voices.find((v) => v.lang?.toLowerCase() === preferredLang.toLowerCase());
  if (exact) return exact;
  const language = preferredLang.split("-")[0].toLowerCase();
  return voices.find((v) => v.lang?.toLowerCase().startsWith(`${language}-`)) ??
    voices.find((v) => v.lang?.toLowerCase().startsWith("en-")) ??
    voices.find((v) => v.default) ?? voices[0];
}

export function speakText(text: string, lang = "en-NP"): boolean {
  if (!speechSynthesisSupported()) return false;
  const clean = cleanSpeechText(text);
  if (!clean) return false;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = lang;
  utterance.rate = 0.98;
  utterance.pitch = 1;
  const voice = chooseVoice(window.speechSynthesis.getVoices(), lang);
  if (voice) utterance.voice = voice as SpeechSynthesisVoice;
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking() {
  if (speechSynthesisSupported()) window.speechSynthesis.cancel();
}
