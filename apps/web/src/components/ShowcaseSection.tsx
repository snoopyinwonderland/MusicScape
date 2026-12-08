"use client";

import { useEffect, useRef, useState } from "react";

import { ShowcaseHero } from "@/components/ShowcaseHero";
import { SongFinder } from "@/components/SongFinder";
import { parseShowcase, songFromUrl, type Showcase } from "@/lib/showcase";
import "./showcase.css";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** The main page's opening: a landscape that sings, then "where is my song hidden?". */
export function ShowcaseSection() {
  const [showcase, setShowcase] = useState<Showcase | null>(null);
  const [song, setSong] = useState<string | null>(null);
  const finder = useRef<HTMLElement>(null);

  useEffect(() => {
    let current = true;
    fetch(`${BASE}/showcase/index.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const parsed = parseShowcase(data);
        if (!current || !parsed) return;
        setShowcase(parsed);
        const linked = songFromUrl(window.location.search, parsed.songs);
        if (linked) {
          setSong(linked);
          requestAnimationFrame(() => finder.current?.scrollIntoView({ block: "start" }));
        }
      })
      .catch(() => {
        // No showcase: the page still works as the photo tool.
      });
    return () => { current = false; };
  }, []);

  if (!showcase || showcase.scenes.length === 0) return null;

  function findSong(id: string) {
    setSong(id);
    finder.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return <>
    <ShowcaseHero showcase={showcase} onFindSong={findSong} />
    <SongFinder ref={finder} showcase={showcase} selected={song} onSelect={setSong} />
  </>;
}
