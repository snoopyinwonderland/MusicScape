"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useLang } from "@/components/Lang";
import { PhraseStaff } from "@/components/PhraseStaff";
import { ScenePreview } from "@/components/ScenePreview";
import { WalkMap } from "@/components/WalkMap";
import { lighting, sunPosition } from "@/lib/daylight";
import { barEvents, type Bar } from "@/lib/expedition";
import { composerName, placeName, songTitle } from "@/lib/i18n/names";
import { saveMapStart } from "@/lib/mapStart";
import type { Key } from "@/lib/melody";
import { play, stopPlayback } from "@/lib/player";
import { barKey } from "@/lib/showcase";
import { compassLabel } from "@/lib/viewMap";
import {
  canStand, collections, facesPhrase, forkBetween, forksOn, forkWays, hint, isWall, joinedEvents, joinedSpans, knownCollected, landmarkNear,
  lineLength, loadCollected, moreHidden, moveBy, nearestLine, nearestView, parseWalk, parseWalkIndex, poseAt, QUIET_BAR, saveCollected,
  routeBetween, routeLength, runOn, skylineBar, skylinePlace, spanPlayhead, spotInEarshot, stickAt, stickAxis, stopBetween, turnBetween, walkLines,
  DEFAULT_FRIEND, FRIENDS, friendName, loadFriend, saveFriend, type Fork, type Friend, type Gait, type Leg, type Walk, type WalkEntry, type WalkSpot,
} from "@/lib/walk";
import { landmarkLine, pickLine, type LineKind } from "@/lib/walkLines";
import { translate } from "@/lib/i18n";
import "./walk.css";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
/** A collected phrase's shape likeness to its roofline, in points. */
const likeness = (bar: Bar) => Math.round((bar.places[0]?.score ?? 0) * 100);
const AUTO_SPEED = 16; // m/s on screen along the street (a stroll would take too long)
const WALK_SPEED = 9; // m/s when moved by hand
// A tap on a map ♪ runs there along the streets: at least three times the auto-walk, and fast
// enough that even the far end of a 4 km walk is reached in about RUN_SECONDS.
const RUN_SPEED = AUTO_SPEED * 3;
const RUN_SECONDS = 10;
const TURN_SPEED = 110; // degrees per second while a turn key is held
const C_MAJOR: Key = { tonic: 0, mode: "major" };
const STICK_RADIUS = 44; // px the stick's knob may travel from its centre
const clampUnit = (v: number) => Math.max(-1, Math.min(1, v));

type Input = "fwd" | "back" | "left" | "right";
const KEYS: Record<string, Input> = {
  ArrowUp: "fwd", KeyW: "fwd", ArrowDown: "back", KeyS: "back",
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
};

function walkId(): string {
  const id = new URLSearchParams(window.location.search).get("route") ?? "gwanghwamun";
  return /^[a-z0-9-]{1,64}$/.test(id) ? id : "gwanghwamun";
}

/**
 * The street is lit by the sun as it stands there now; `?time=` (any date the browser reads, e.g.
 * 2026-12-11T17:20+09:00) fixes another moment, to see the walk at dusk or at night.
 */
function fixedClock(): number | null {
  const at = new URLSearchParams(window.location.search).get("time");
  const ms = at ? Date.parse(at) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

const norm = (deg: number) => ((deg % 360) + 360) % 360;

/** Keep receiving a finger's moves and release after it slides off; harmless if the browser refuses. */
function capture(e: React.PointerEvent<HTMLElement>) {
  try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
}

interface View { lat: number; lon: number; heading: number; gait: Gait }

export default function WalkPage() {
  const { lang, t } = useLang();
  // Read by the callbacks below without making them new (which would reload the walk).
  const langRef = useRef(lang);
  useEffect(() => { langRef.current = lang; }, [lang]);
  const [walk, setWalk] = useState<Walk | null>(null);
  const [walks, setWalks] = useState<WalkEntry[]>([]);
  const [error, setError] = useState(false);
  const [view, setView] = useState<View>({ lat: 0, lon: 0, heading: 0, gait: "idle" });
  const [auto, setAuto] = useState(false);
  const [line, setLine] = useState("");
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [ownBar, setOwnBar] = useState<Bar | null>(null);
  const [collected, setCollected] = useState<string[]>([]);
  const [boxPlaying, setBoxPlaying] = useState<string | null>(null);
  const [boxPlayhead, setBoxPlayhead] = useState<number | null>(null);
  // The music-box song picked from the list: its staff takes the place of the sound's staff above.
  const [boxPick, setBoxPick] = useState<string | null>(null);
  const sceneRef = useRef<HTMLElement>(null);
  const [friend, setFriend] = useState<Friend>(DEFAULT_FRIEND);
  // Auto-walk stopped where a branch leaves the street: which way now?
  const [fork, setFork] = useState<Fork | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number } | null>(null);
  // Running to a stop tapped on the map: the stop's id while on the way.
  const [running, setRunning] = useState<string | null>(null);
  const runRef = useRef<{ legs: Leg[]; speed: number; spot: WalkSpot } | null>(null);
  // The moment the street is lit for (ms); set after mount, then kept current once a minute.
  const [clock, setClock] = useState<number | null>(null);
  useEffect(() => {
    const fixed = fixedClock();
    setClock(fixed ?? Date.now());
    if (fixed !== null) return;
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const viewRef = useRef<View>(view);
  const held = useRef(new Set<Input>());
  // The on-screen stick, -1..1 per axis (y down = backwards), 0 when let go.
  const stick = useRef({ x: 0, y: 0 });
  const forkRef = useRef<Fork | null>(null);
  const autoRef = useRef(false);
  const autoLine = useRef(0);
  const passedForks = useRef(new Set<number>());
  const autoAt = useRef(0);
  const autoOffset = useRef({ lat: 0, lon: 0 });
  const visited = useRef(new Set<string>());
  const turnAnim = useRef<{ from: number; turn: number; start: number } | null>(null);
  const lastLine = useRef({ text: "", at: 0 });
  const lineTimer = useRef(0);
  const spin = useRef(0);
  const blockedAt = useRef(0);
  const drag = useRef<{ x: number; heading: number; width: number } | null>(null);
  const spokenLandmarks = useRef(new Set<string>());

  const say = useCallback((text: string, ms = 3800) => {
    window.clearTimeout(lineTimer.current);
    lastLine.current = { text, at: performance.now() };
    setLine(text);
    lineTimer.current = window.setTimeout(() => setLine(""), ms);
  }, []);
  const sayKind = useCallback((kind: LineKind, ms?: number) =>
    say(pickLine(kind, lastLine.current.text, Math.random, langRef.current), ms), [say]);

  // After the first render, so server and client agree.
  useEffect(() => setFriend(loadFriend()), []);
  const choose = (next: Friend) => { setFriend(next); saveFriend(next); };

  useEffect(() => {
    const id = walkId();
    fetch(`${BASE}/walk/${id}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        const parsed = parseWalk(data);
        if (!parsed) throw new Error("format");
        const start = poseAt(parsed.route, 0);
        const first: View = { lat: start.lat, lon: start.lon, heading: start.bearing, gait: "idle" };
        viewRef.current = first;
        setView(first);
        setWalk(parsed);
        setCollected(knownCollected(parsed, loadCollected(parsed.id)));
        sayKind("start", 5000);
      })
      .catch(() => setError(true));
    fetch(`${BASE}/walk/index.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setWalks(parseWalkIndex(data)))
      .catch(() => setWalks([]));
    return () => { stopPlayback(); window.clearTimeout(lineTimer.current); };
  }, [sayKind]);

  const silence = useCallback(() => {
    stopPlayback();
    setPlayhead(null);
    setOwnBar(null);
    setBoxPlaying(null);
    setBoxPlayhead(null);
  }, []);

  // One loop for every way of moving: keys and pad held by hand, the automatic walk along the
  // street, and the turn towards a sound when the automatic walk reaches a stop.
  useEffect(() => {
    if (!walk) return;
    const lines = walkLines(walk);
    const lengths = lines.map(lineLength);
    let last = performance.now();
    let frame = 0;
    let wasTurning = false;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const cur = viewRef.current;
      let { lat, lon, heading } = cur;
      let gait: Gait = "idle";
      const keys = held.current;
      const turnInput = clampUnit((keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0) + stickAxis(stick.current.x));
      const moveInput = clampUnit((keys.has("fwd") ? 1 : 0) - (keys.has("back") ? 1 : 0) - stickAxis(stick.current.y));
      if ((turnInput || moveInput) && (autoRef.current || turnAnim.current || runRef.current)) {
        autoRef.current = false;
        setAuto(false);
        turnAnim.current = null;
        runRef.current = null;
        setRunning(null);
      }
      // Walking off by hand answers the fork question too: whichever way the walker goes.
      if ((turnInput || moveInput) && forkRef.current) { forkRef.current = null; setFork(null); }
      const anim = turnAnim.current;
      if (anim) {
        const t = Math.min(1, (now - anim.start) / 1400);
        if (t > 0) {
          const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
          heading = norm(anim.from + anim.turn * eased);
          if (t < 1) gait = anim.turn >= 0 ? "turn-right" : "turn-left";
        }
        if (t >= 1) turnAnim.current = null;
      } else if (runRef.current) {
        // Running to a tapped stop: along the streets, past other sounds and forks without stopping.
        const run = runRef.current;
        const next = runOn(run.legs, run.speed * dt);
        run.legs = next.legs;
        const pose = poseAt(lines[next.line].route, next.at);
        const fade = Math.max(0, 1 - dt * 2.5);
        autoOffset.current = { lat: autoOffset.current.lat * fade, lon: autoOffset.current.lon * fade };
        lat = pose.lat + autoOffset.current.lat;
        lon = pose.lon + autoOffset.current.lon;
        heading = norm(heading + turnBetween(heading, next.backwards ? pose.bearing + 180 : pose.bearing) * Math.min(1, dt * 6));
        gait = "run";
        if (!next.legs.length) {
          runRef.current = null;
          setRunning(null);
          gait = "idle";
          // Auto-walk goes on from here; this sound is the one being heard, not one to stop at again.
          autoLine.current = next.line;
          autoAt.current = next.at;
          visited.current.add(run.spot.id);
          turnAnim.current = { from: heading, turn: turnBetween(heading, run.spot.bar.places[0].heading), start: now + 300 };
        }
      } else if (autoRef.current) {
        const line = autoLine.current;
        const from = autoAt.current;
        const to = Math.min(lengths[line], from + AUTO_SPEED * dt);
        let spot = stopBetween(walk.spots, from, to, visited.current, line);
        const forkHere = forkBetween(lines, line, from, to, passedForks.current);
        if (forkHere && (!spot || forkHere.at < spot.at)) spot = null;
        autoAt.current = forkHere && !spot ? forkHere.at : spot ? spot.at : to;
        const pose = poseAt(lines[line].route, autoAt.current);
        const fade = Math.max(0, 1 - dt * 2.5);
        autoOffset.current = { lat: autoOffset.current.lat * fade, lon: autoOffset.current.lon * fade };
        lat = pose.lat + autoOffset.current.lat;
        lon = pose.lon + autoOffset.current.lon;
        heading = norm(heading + turnBetween(heading, pose.bearing) * Math.min(1, dt * 2.5));
        gait = "run";
        if (spot) {
          visited.current.add(spot.id);
          autoRef.current = false;
          setAuto(false);
          gait = "idle";
          // Ears up, a breath, then turn to where the sound comes from.
          turnAnim.current = { from: heading, turn: turnBetween(heading, spot.bar.places[0].heading), start: now + 700 };
        } else if (forkHere) {
          autoRef.current = false;
          setAuto(false);
          gait = "idle";
          forkRef.current = forkHere;
          setFork(forkHere);
          sayKind("fork", 5000);
        } else if (autoAt.current >= lengths[line]) {
          autoRef.current = false;
          setAuto(false);
          sayKind("end", 5000);
        }
      } else {
        if (turnInput) {
          const step = turnInput * TURN_SPEED * dt;
          heading = norm(heading + step);
          spin.current += Math.abs(step);
          gait = turnInput > 0 ? "turn-right" : "turn-left";
        }
        // Letting go of a turn close to a sound settles exactly on it.
        if (!turnInput && wasTurning) {
          const spot = spotInEarshot(walk, lat, lon);
          if (spot && facesPhrase(spot, heading)) heading = spot.bar.places[0].heading;
        }
        if (moveInput) {
          // A small push of the stick strolls, a full one walks at the keys' pace.
          const next = moveBy(lat, lon, heading, moveInput * WALK_SPEED * dt);
          if (canStand(walk, next.lat, next.lon)) { lat = next.lat; lon = next.lon; gait = moveInput > 0 ? "walk" : "back"; }
          else if (now - blockedAt.current > 4000) { blockedAt.current = now; sayKind("blocked"); }
        }
      }
      wasTurning = !!turnInput;
      // Dizziness builds while turning (110°/s) and wears off only once the turning stops.
      if (!turnInput) spin.current = Math.max(0, spin.current - 120 * dt);
      if (spin.current > 600) { spin.current = 0; sayKind("dizzy"); }
      // A drag on the view turns the body too: keep its turning pose until the finger lifts.
      if (gait === "idle" && drag.current && cur.gait.startsWith("turn")) gait = cur.gait;
      if (lat !== cur.lat || lon !== cur.lon || heading !== cur.heading || gait !== cur.gait) {
        viewRef.current = { lat, lon, heading, gait };
        setView(viewRef.current);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [walk, sayKind]);

  // Keyboard: arrows or WASD to walk and turn, space to listen.
  const listenRef = useRef<() => void>(() => {});
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const input = KEYS[e.code];
      if (input) { e.preventDefault(); held.current.add(input); return; }
      if (e.code === "Space" && !e.repeat && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); listenRef.current(); }
    };
    const up = (e: KeyboardEvent) => { const input = KEYS[e.code]; if (input) held.current.delete(input); };
    const clear = () => held.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", clear); };
  }, []);

  const spot = useMemo(() => (walk ? spotInEarshot(walk, view.lat, view.lon) : null), [walk, view.lat, view.lon]);
  const facing = !!spot && facesPhrase(spot, view.heading);
  const near = useMemo(() => (walk ? nearestView(walk, view.lat, view.lon) : null), [walk, view.lat, view.lon]);
  const look = near?.look ?? spot?.look ?? null;
  const land = near?.look ? near.land : spot?.land ?? null;
  const key = useMemo<Key>(() => (spot ? barKey(spot.bar) : C_MAJOR), [spot]);
  const landmark = walk ? landmarkNear(walk, view.lat, view.lon) : null;
  // Always the skyline where the walker stands, also when facing a sound: the player has turned
  // to compare that roofline with the notes, so the view must not jump to the stop's own point.
  const frontPlace = useMemo(() => {
    if (!walk || !look) return null;
    return skylinePlace(look, walk.look_step, view.heading, walk.fov, { lat: view.lat, lon: view.lon, label: landmark ?? undefined }, land);
  }, [walk, look, land, view.heading, view.lat, view.lon, landmark]);
  const frontBar = spot && facing ? spot.bar : ownBar ?? QUIET_BAR;
  // One sun for the whole walk (its start), so it does not drift while walking.
  const sun = useMemo(() => (walk && clock !== null ? sunPosition(new Date(clock), walk.route[0][0], walk.route[0][1]) : null), [walk, clock]);
  const frontLight = useMemo(() => (walk && sun ? lighting(sun, view.heading, walk.fov) : undefined), [walk, sun, view.heading]);

  // Things the squirrel notices: a sound nearby, finding it, a landmark, a wall, and idle chatter.
  const spotId = spot?.id ?? null;
  useEffect(() => { if (spotId) say(translate(langRef.current, "walk.whatSound"), 2200); }, [spotId, say]);
  useEffect(() => { if (facing) sayKind("found", 2600); }, [facing, sayKind]);
  // Turning to a sound puts its staff back in place of a music-box song's.
  useEffect(() => { if (facing) setBoxPick(null); }, [facing, spotId]);
  // A song picked down in the music box shows its staff up here: bring it into view.
  useEffect(() => { if (boxPick) sceneRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [boxPick]);
  useEffect(() => {
    const words = landmark ? landmarkLine(landmark, langRef.current) : undefined;
    if (!landmark || spokenLandmarks.current.has(landmark) || !words) return;
    spokenLandmarks.current.add(landmark);
    say(words, 5000);
  }, [landmark, say]);
  const wall = !!frontPlace && !facing && isWall(frontPlace.ridge);
  // Not while running to a tapped stop: the view sweeps past walls on the way.
  useEffect(() => { if (wall && !runRef.current) sayKind("wall"); }, [wall, sayKind]);
  useEffect(() => {
    if (!walk) return;
    const timer = window.setInterval(() => {
      if (performance.now() - lastLine.current.at < 11_000) return;
      if (spotInEarshot(walk, viewRef.current.lat, viewRef.current.lon)) return;
      sayKind(viewRef.current.gait === "walk" || viewRef.current.gait === "run" ? "walking" : "idle");
    }, 1000);
    return () => window.clearInterval(timer);
  }, [walk, sayKind]);

  // Turning or walking away while a direction's own melody plays stops it: the tape would lie.
  const ownPlaying = ownBar !== null;
  useEffect(() => { if (ownPlaying) silence(); }, [view.heading, view.lat, view.lon]);

  const collect = useCallback((s: WalkSpot) => {
    setCollected((ids) => {
      if (ids.includes(s.id) || !walk) return ids;
      const next = [...ids, s.id];
      saveCollected(walk.id, next);
      return next;
    });
  }, [walk]);

  /** Space or ▶: the stop's phrase when facing it, else what this direction's skyline sings. */
  const listen = useCallback(() => {
    if (!walk || !look) return;
    if (playhead !== null) { silence(); return; }
    setBoxPlaying(null);
    if (spot && facing) {
      const s = spot;
      setBoxPick(null);
      play(barEvents(s.bar), {
        bpm: walk.bpm, instrument: "music_box", onProgress: setPlayhead,
        // Only a phrase heard to the end goes in the music box.
        onEnd: (finished) => { setPlayhead(null); if (finished) { collect(s); sayKind("collected"); } },
      });
      return;
    }
    const bar = skylineBar(look, walk.look_step, viewRef.current.heading, walk.fov, key);
    setOwnBar(bar);
    play(barEvents(bar), {
      bpm: walk.bpm, instrument: "music_box", onProgress: setPlayhead,
      onEnd: () => { setPlayhead(null); setOwnBar(null); },
    });
  }, [walk, look, playhead, spot, facing, key, collect, silence, sayKind]);
  useEffect(() => { listenRef.current = listen; }, [listen]);

  if (error) return <main className="walk-page"><p className="error">{t("walk.loadFailed")}</p><Link href="/">{t("common.back")}</Link></main>;
  if (!walk) return <main className="walk-page"><p className="muted">{t("walk.loading")}</p></main>;

  const found = new Set(collected);
  const heard = !!spot && found.has(spot.id);
  const song = spot ? walk.songs.find((s) => s.id === spot.song) : undefined;
  const box = collections(walk, collected);
  // The music-box song shown in the staff area: the one playing, else the one picked.
  const picked = box.find((c) => c.song.id === (boxPlaying ?? boxPick)) ?? null;
  const pickedSpans = picked ? joinedSpans(picked.bars) : [];
  const bubble = line || (spot && !facing ? hint(view.heading, spot.bar.places[0].heading, lang) : "");
  const lines = walkLines(walk);
  const here = nearestLine(lines, view.lat, view.lon);
  const progress = Math.round((here.at / (lineLength(lines[here.line]) || 1)) * 100);
  const ways = fork ? forkWays(lines, fork, view.heading, lang) : [];

  function go(line: number, at: number) {
    autoLine.current = line;
    autoAt.current = at;
    forkRef.current = null;
    setFork(null);
    turnAnim.current = null;
    autoRef.current = true;
    setAuto(true);
  }

  /** A ♪ tapped on the map: run there along the streets and turn to the sound. */
  function runTo(id: string) {
    const target = walk?.spots.find((s) => s.id === id);
    if (!target) return;
    silence();
    setBoxPick(null);
    const { lat, lon } = viewRef.current;
    const near = nearestLine(lines, lat, lon, autoLine.current);
    const pose = poseAt(lines[near.line].route, near.at);
    autoOffset.current = { lat: lat - pose.lat, lon: lon - pose.lon };
    autoRef.current = false;
    setAuto(false);
    forkRef.current = null;
    setFork(null);
    turnAnim.current = null;
    const legs = routeBetween(lines, near, { line: target.line ?? 0, at: target.at });
    const length = routeLength(legs);
    if (length < 1) {
      runRef.current = null;
      setRunning(null);
      visited.current.add(target.id);
      turnAnim.current = { from: viewRef.current.heading, turn: turnBetween(viewRef.current.heading, target.bar.places[0].heading), start: performance.now() };
      return;
    }
    runRef.current = { legs, speed: Math.max(RUN_SPEED, length / RUN_SECONDS), spot: target };
    setRunning(target.id);
    say(t(length > 300 ? "walk.runFar" : "walk.runNear"), 2000);
  }

  function startAuto() {
    if (!walk) return;
    silence();
    runRef.current = null;
    setRunning(null);
    const { lat, lon } = viewRef.current;
    const near = nearestLine(lines, lat, lon, autoLine.current);
    const length = lineLength(lines[near.line]);
    const pose = poseAt(lines[near.line].route, near.at);
    autoOffset.current = { lat: lat - pose.lat, lon: lon - pose.lon };
    // Do not stop again for a sound already being heard.
    walk.spots.forEach((s) => { if ((s.line ?? 0) === near.line && s.at <= near.at + 1) visited.current.add(s.id); });
    // Starting at a junction asks which way, like arriving there.
    const atFork = forksOn(lines, near.line).find((f) => Math.abs(f.at - near.at) < 15)
      ?? (lines[near.line].from && near.at < 15 ? { ...lines[near.line].from!, branch: near.line } : undefined);
    if (atFork) {
      autoLine.current = atFork.line;
      autoAt.current = atFork.at;
      forkRef.current = atFork;
      setFork(atFork);
      sayKind("fork", 5000);
      return;
    }
    if (near.at >= length - 1) {
      // The end of this street: walk it again from its start.
      visited.current.clear();
      passedForks.current.clear();
      autoOffset.current = { lat: 0, lon: 0 };
      go(near.line, 0);
      return;
    }
    go(near.line, near.at);
  }

  /** At a fork: keep to the street (and do not ask about this branch again) or take the branch. */
  function takeWay(line: number, at: number) {
    if (fork && line === fork.line) passedForks.current.add(fork.branch);
    go(line, at);
  }

  function stopAuto() { autoRef.current = false; setAuto(false); runRef.current = null; setRunning(null); }

  function faceSound() {
    if (!spot) return;
    turnAnim.current = { from: viewRef.current.heading, turn: turnBetween(viewRef.current.heading, spot.bar.places[0].heading), start: performance.now() };
  }

  function playBox(songId: string) {
    if (boxPlaying === songId) { silence(); return; }
    const group = box.find((c) => c.song.id === songId);
    if (!group || !walk) return;
    silence();
    setBoxPlaying(songId);
    setBoxPick(songId);
    play(joinedEvents(group.bars), {
      bpm: walk.bpm, instrument: "music_box", onProgress: setBoxPlayhead,
      onEnd: () => { setBoxPlaying(null); setBoxPlayhead(null); },
    });
  }

  // The stick: push up to walk, down to step back, sideways to turn; how far sets how fast.
  // Pointer capture keeps it held while the finger slides past the rim.
  const stickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = stickAt(e.clientX - (box.left + box.width / 2), e.clientY - (box.top + box.height / 2), STICK_RADIUS);
    stick.current = at;
    setKnob(at);
  };
  const stickDown = (e: React.PointerEvent<HTMLDivElement>) => { capture(e); stickMove(e); };
  const stickUp = () => { stick.current = { x: 0, y: 0 }; setKnob(null); };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    capture(e);
    drag.current = { x: e.clientX, heading: viewRef.current.heading, width: e.currentTarget.clientWidth || 1 };
    stopAuto();
    turnAnim.current = null;
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // Dragging the view right turns the body left, as when panning a panorama.
    const heading = norm(d.heading - ((e.clientX - d.x) / d.width) * walk.fov);
    const turn = turnBetween(viewRef.current.heading, heading);
    const gait: Gait = Math.abs(turn) < 0.2 ? viewRef.current.gait : turn > 0 ? "turn-right" : "turn-left";
    viewRef.current = { ...viewRef.current, heading, gait };
    setView(viewRef.current);
  };
  const onPointerUp = () => {
    drag.current = null;
    const heading = spot && facesPhrase(spot, viewRef.current.heading) ? spot.bar.places[0].heading : viewRef.current.heading;
    viewRef.current = { ...viewRef.current, heading, gait: "idle" };
    setView(viewRef.current);
  };

  return <main className="walk-page">
    <header className="walk-head">
      <Link href="/" className="back" aria-label={t("common.home")}>←</Link>
      <div>
        <h1>{t("walk.title", { where: `${walk.city ? `${placeName(walk.city, lang)} ` : ""}${placeName(walk.name, lang)}` })}</h1>
        <p>{t("walk.intro", { friend: friendName(friend, lang) })}</p>
      </div>
    </header>
    <div className="walk-friends" role="radiogroup" aria-label={t("walk.friendsAria")}>
      {(Object.keys(FRIENDS) as Friend[]).map((f) => <button key={f} role="radio" aria-checked={friend === f}
        className={friend === f ? "on" : ""} onClick={() => choose(f)}>{friendName(f, lang)}</button>)}
    </div>
    {walks.length > 1 && <nav className="walk-cities" aria-label={t("walk.citiesAria")}>
      {walks.map((w) => w.id === walk.id
        ? <span key={w.id} className="on" aria-current="page">{placeName(w.city, lang)}</span>
        // A full page load: every walk starts fresh (its own route, stops and music box).
        : <a key={w.id} href={`${BASE}/walk/?route=${w.id}`} title={placeName(w.name, lang)}>{placeName(w.city, lang)}</a>)}
    </nav>}

    <div className="walk-stage">
      <div className="walk-front" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; }} aria-label={t("walk.frontAria")}>
        {frontPlace
          ? <ScenePreview bar={frontBar} place={frontPlace} finders={[]} finderArt={null} playhead={playhead} caption="" tape="ridge" buildings light={frontLight} />
          : <div className="scene-preview walk-blank" />}
        <span className="walk-compass">{compassLabel(view.heading, lang)} {Math.round(view.heading)}°{landmark ? ` · ${placeName(landmark, lang)}` : ""}</span>
        {spot && <span className={`walk-ear${facing ? " on" : ""}`}>{t(facing ? "walk.facing" : "walk.near")}</span>}
      </div>
      <div className="walk-map-wrap">
        <WalkMap walk={walk} lat={view.lat} lon={view.lon} bearing={view.heading}
          gait={view.gait} listening={!!spot} say={bubble} found={found} friend={friend} onPick={runTo} target={running} />
        <div className="walk-progress" aria-label={t("walk.progress", { line: lines.length > 1 ? placeName(lines[here.line].name, lang) : t("walk.street"), pct: progress })}>
          <span style={{ width: `${progress}%` }} /></div>
      </div>
    </div>

    <div className="walk-controls">
      <div className={`walk-stick${knob ? " on" : ""}`} role="group"
        aria-label={t("walk.stickAria")}
        onPointerDown={stickDown} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) stickMove(e); }} onPointerUp={stickUp} onPointerCancel={stickUp}
        onLostPointerCapture={stickUp} onContextMenu={(e) => e.preventDefault()}>
        <span className="stick-mark up" aria-hidden="true">▲</span>
        <span className="stick-mark down" aria-hidden="true">▼</span>
        <span className="stick-mark left" aria-hidden="true">⟲</span>
        <span className="stick-mark right" aria-hidden="true">⟳</span>
        <span className="walk-stick-knob" aria-hidden="true"
          style={knob ? { transform: `translate(${knob.x * STICK_RADIUS}px, ${knob.y * STICK_RADIUS}px)` } : undefined} />
      </div>
      <div className="walk-side">
        <button className="button primary" onClick={listen} disabled={!look}>
          {t(playhead !== null ? "common.stop" : facing ? "walk.listenRoof" : "walk.listenHere")}</button>
        {fork
          ? <div className="walk-fork" role="group" aria-label={t("walk.forkAria")}>
              <span className="muted">{t("walk.fork")}</span>
              {ways.map((w) => <button key={w.line} className="button" onClick={() => takeWay(w.line, w.at)}>{w.label}</button>)}
            </div>
          : running
            ? <button className="button" onClick={stopAuto}>{t("walk.stopRun")}</button>
          : auto
            ? <button className="button" onClick={stopAuto}>{t("walk.stopAuto")}</button>
            : <button className="button" onClick={startAuto}>{t(spot ? "walk.keepWalking" : "walk.auto")}</button>}
        {spot && !facing && <button className="button" onClick={faceSound}>{t("walk.faceSound")}</button>}
        <span className="muted walk-count">{t("walk.count", { n: collected.length, total: walk.spots.length })}</span>
      </div>
    </div>

    {picked
      ? <section className="walk-scene" ref={sceneRef} aria-label={t("walk.scoreAria", { song: songTitle(picked.song, lang) })}>
          <div className="walk-box-staff">
            {picked.bars.map((b, i) => <div key={b.index}>
              <PhraseStaff bar={b} landscape playhead={boxPlaying === picked.song.id ? spanPlayhead(pickedSpans[i], boxPlayhead) : null} />
            </div>)}
          </div>
          <div className="walk-answer">
            <span className="hero-song">♪ {songTitle(picked.song, lang)}</span>
            <span className="muted"> · {composerName(picked.song.composer, lang)} · {t("common.likeness", { n: Math.max(...picked.bars.map(likeness)) })}</span>
            {" "}<button className="walk-scene-close" onClick={() => { if (boxPlaying) silence(); setBoxPick(null); }}>
              {t(spot && facing ? "walk.toSound" : "common.close")}</button>
          </div>
        </section>
      : spot && facing && <section className="walk-scene" ref={sceneRef} aria-label={t("walk.heardAria")}>
      <PhraseStaff bar={spot.bar} landscape playhead={playhead} />
      <div className="walk-answer" aria-live="polite">
        {heard && song
          ? <><span className="hero-song">♪ {songTitle(song, lang)}</span>
              <span className="muted"> · {composerName(song.composer, lang)} · {t("common.likeness", { n: Math.round(spot.bar.places[0].score * 100) })}</span></>
          : <span className="muted">{t(playhead === null ? "walk.tryPlay" : "walk.playing")}</span>}
      </div>
      <p className="walk-links">
        <Link href="/">{t("walk.shootHere")}</Link>
        <Link href="/map" onClick={() => saveMapStart({ lat: spot.bar.places[0].lat, lon: spot.bar.places[0].lon, heading: view.heading })}>
          {t("walk.mapHere")}</Link>
      </p>
    </section>}

    <section className="walk-box" aria-label={t("walk.box")}>
      <h2>{t("walk.box")}</h2>
      {box.length === 0
        ? <p className="muted">{t("walk.boxEmpty")}</p>
        : <ul>
            {box.map((c) => <li key={c.song.id} className={picked?.song.id === c.song.id ? "on" : undefined}>
              <button className="walk-box-pick" aria-pressed={picked?.song.id === c.song.id}
                onClick={() => { if (boxPlaying && boxPlaying !== c.song.id) silence(); setBoxPick(c.song.id); }}>
                <b>♪ {songTitle(c.song, lang)}</b> <span className="muted">{composerName(c.song.composer, lang)} · {t("walk.similar", { n: Math.max(...c.bars.map(likeness)) })}</span>
                {c.total > 1 && <span className="walk-box-more">{moreHidden(c.bars.length, c.total, lang)}</span>}</button>
              <button className="button" onClick={() => playBox(c.song.id)}>
                {t(boxPlaying === c.song.id ? "common.stop" : c.bars.length > 1 ? "walk.playJoined" : "walk.play")}</button>
            </li>)}
          </ul>}
      <p className="muted walk-note">{t("walk.boxNote")}</p>
    </section>
    <p className="walk-note muted walk-foot">{t("walk.foot")}</p>
  </main>;
}
