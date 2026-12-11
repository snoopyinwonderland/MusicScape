// UI language: Korean (default), English, Simplified Chinese. A small typed dictionary per language
// (src/lib/i18n/*.ts) and `{name}` placeholders; React reads it through components/Lang.tsx.
// Pure apart from the active-language note below, so it runs in Node tests.
import { en } from "./i18n/en.ts";
import { ko, type Key } from "./i18n/ko.ts";
import { zh } from "./i18n/zh.ts";

export type { Key } from "./i18n/ko.ts";

export type Lang = "ko" | "en" | "zh-Hans";
export const LANGS: Lang[] = ["ko", "en", "zh-Hans"];
/** Each language's name in itself, for the switch. */
export const LANG_NAMES: Record<Lang, string> = { ko: "한국어", en: "English", "zh-Hans": "中文" };
export const DICTS: Record<Lang, Record<Key, string>> = { ko, en, "zh-Hans": zh };
export const LANG_KEY = "musicscape.lang";

export type Vars = Record<string, string | number>;

/** A stored choice, or null when it is not one of the languages. */
export function parseLang(value: unknown): Lang | null {
  return LANGS.includes(value as Lang) ? (value as Lang) : null;
}

/** The first visit's language from the browser's list: ko → ko, any zh → zh-Hans, else en. */
export function pickLang(preferred: readonly string[] | string | null | undefined): Lang {
  const list = typeof preferred === "string" ? [preferred] : preferred ?? [];
  for (const tag of list) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if (base === "ko") return "ko";
    if (base === "zh") return "zh-Hans";
    if (base === "en") return "en";
  }
  return list.length ? "en" : "ko";
}

/**
 * Fill a template: `{name}` takes a value; `{n:one|other}` picks by n (1 → one), `#` inside
 * standing for the number. A missing value leaves the placeholder as written.
 */
export function format(template: string, vars: Vars = {}): string {
  return template.replace(/\{(\w+)(?::([^{}]*))?\}/g, (whole, name: string, forms?: string) => {
    const v = vars[name];
    if (v === undefined) return whole;
    if (forms === undefined) return String(v);
    const [one, other = one] = forms.split("|");
    return (Number(v) === 1 ? one : other).replace(/#/g, String(v));
  });
}

/** Names used in a template, plural selectors included. */
export function placeholders(template: string): string[] {
  return [...new Set([...template.matchAll(/\{(\w+)(?::[^{}]*)?\}/g)].map((m) => m[1]))].sort();
}

export function translate(lang: Lang, key: Key, vars?: Vars): string {
  return format(DICTS[lang][key] ?? ko[key], vars);
}

export type T = (key: Key, vars?: Vars) => string;
export const translator = (lang: Lang): T => (key, vars) => translate(lang, key, vars);

// The language picked on this page, for messages made far from React (sensor and server errors).
let active: Lang = "ko";
export function setActiveLang(lang: Lang) { active = lang; }
export function activeLang(): Lang { return active; }
/** A message in the page's language, for code without the hook. */
export const tNow: T = (key, vars) => translate(active, key, vars);
