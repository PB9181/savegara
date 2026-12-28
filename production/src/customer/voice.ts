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

export type VoiceLanguageMode = "auto" | "ne-NP" | "en-NP";

/** Browsers run one recogniser language at a time. Auto uses the Nepali
 * recogniser, which also picks up the English words Nepali speakers mix in
 * ("spa deal chha?", "cheapest deals"); the server understands the result
 * in Devanagari, Roman Nepali and English. */
export function recognitionLangFor(mode: VoiceLanguageMode): string {
  return mode === "en-NP" ? "en-NP" : "ne-NP";
}

const ROMAN_NEPALI = ["chha", "cha", "kasari", "sasto", "kati", "mero", "garnu",
  "bolnuhos", "chahiyo", "aaja", "ahile", "kunai", "bhannuhos", "hernu"];

/** Pick the spoken-answer language from the reply itself. */
export function detectSpeechLang(text: string): "ne-NP" | "en-NP" {
  if (/[\u0900-\u097F]/.test(text)) return "ne-NP";
  const words = text.toLowerCase().split(/[^a-z]+/);
  const nepaliHits = words.filter((w) => ROMAN_NEPALI.includes(w)).length;
  return nepaliHits >= 3 ? "ne-NP" : "en-NP";
}

const TRANSCRIPT_KEYWORDS = ["deal", "sasto", "cheapest", "spa", "massage",
  "claim", "code", "plus", "points", "scratch", "refund", "payment",
  "kasari", "kati", "chha", "wallet", "vendor", "login", "otp",
  "डिल", "सस्तो", "स्पा", "मसाज", "कसरी", "कति", "छ", "कोड", "प्लस",
  "पोइन्ट", "फिर्ता", "भुक्तानी", "सहयोग", "समस्या"];

/** With several recognition alternatives, keep the one that sounds most
 * like a SaveGara question in either language. */
export function pickTranscript(alternatives: string[]): string {
  const cleaned = alternatives.map((a) => a.trim()).filter(Boolean);
  if (!cleaned.length) return "";
  const score = (t: string) => {
    const lower = t.toLowerCase();
    return TRANSCRIPT_KEYWORDS.reduce((n, k) => n + (lower.includes(k) ? 2 : 0), 0)
      + Math.min(t.length, 60) / 100;
  };
  return cleaned.sort((a, b) => score(b) - score(a))[0];
}

export function speakText(text: string, lang: VoiceLanguageMode | string = "auto"): boolean {
  if (!speechSynthesisSupported()) return false;
  const clean = cleanSpeechText(text);
  if (!clean) return false;
  const spokenLang = lang === "auto" ? detectSpeechLang(clean) : lang;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = spokenLang;
  utterance.rate = 0.98;
  utterance.pitch = 1;
  const voice = chooseVoice(window.speechSynthesis.getVoices(), spokenLang);
  if (voice) utterance.voice = voice as SpeechSynthesisVoice;
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking() {
  if (speechSynthesisSupported()) window.speechSynthesis.cancel();
}
