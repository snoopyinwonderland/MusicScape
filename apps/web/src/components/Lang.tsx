"use client";

import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { LANG_KEY, LANG_NAMES, LANGS, parseLang, pickLang, setActiveLang, translator, type Lang, type T } from "@/lib/i18n";

interface LangState {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: T;
}

const LangContext = createContext<LangState>({ lang: "ko", setLang: () => {}, t: translator("ko") });

/**
 * The page's language. The server and the first client render are Korean (a static export cannot
 * know the visitor); after mount the stored choice, else the browser's language, takes over.
 */
export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ko");
  // Messages made outside React (sensor and server errors) follow the same language.
  setActiveLang(lang);

  useEffect(() => {
    let stored: Lang | null = null;
    try { stored = parseLang(localStorage.getItem(LANG_KEY)); } catch { /* storage blocked */ }
    setLangState(stored ?? pickLang(navigator.languages?.length ? navigator.languages : navigator.language));
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try { localStorage.setItem(LANG_KEY, next); } catch { /* private mode: keep it for this visit */ }
  }, []);
  const value = useMemo(() => ({ lang, setLang, t: translator(lang) }), [lang, setLang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);

/** Text whose `{name}` placeholders are filled with React nodes (a bold name, a <code>). */
export function rich(text: string, nodes: Record<string, ReactNode>): ReactNode {
  return text.split(/(\{\w+\})/).map((part, i) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    return <Fragment key={i}>{name && name in nodes ? nodes[name] : part}</Fragment>;
  });
}

/** 한국어 / English / 中文, on every page. */
export function LangSwitch() {
  const { lang, setLang, t } = useLang();
  return <nav className="lang-switch" aria-label={t("lang.aria")}>
    {LANGS.map((l) => <button key={l} type="button" lang={l} aria-pressed={l === lang} onClick={() => setLang(l)}>
      {LANG_NAMES[l]}
    </button>)}
  </nav>;
}
