"use client";

import { useEffect, useState } from "react";
import { choicesKey, consentKey, defaults, historyKey, readChoices, recordConditions, requestSettings, type Choices } from "@/lib/conditions";
import type { Conditions } from "@/lib/types";

export function useCaptureConditions() {
  const [choices, setChoices] = useState(defaults);
  const [remember, setRemember] = useState(false);
  const [storageMessage, setStorageMessage] = useState("");

  function withStorage(action: (s: Storage) => void) {
    try { action(window.localStorage); }
    catch { setStorageMessage("이 브라우저에서 조건 기록을 읽거나 저장할 수 없습니다."); }
  }
  useEffect(() => {
    withStorage(s => {
      setRemember(s.getItem(consentKey) === "1");
      setChoices(readChoices(s));
    });
  }, []);
  function change(next: Choices) {
    setChoices(next);
    if (remember && requestSettings(next)) withStorage(s => {
      if (s.getItem(consentKey) === "1") s.setItem(choicesKey, JSON.stringify(next));
    });
  }
  function toggle(enabled: boolean) {
    setRemember(enabled);
    withStorage(s => {
      if (enabled) {
        s.setItem(consentKey, "1");
        if (requestSettings(choices)) s.setItem(choicesKey, JSON.stringify(choices));
      } else {
        s.removeItem(consentKey);
        s.removeItem(choicesKey);
      }
    });
  }
  function clear() {
    withStorage(s => {
      s.removeItem(historyKey);
      s.removeItem(choicesKey);
      setStorageMessage("저장된 조건을 지웠습니다.");
    });
  }
  function record(point: { lat: number; lon: number }, conditions: Conditions) {
    if (remember) withStorage(s => recordConditions(s, point, conditions));
  }
  /** Show these values for this visit only (e.g. a photo's conditions), without saving them. */
  function preset(next: Choices) {
    setChoices(next);
  }
  return { choices, change, preset, remember, toggle, clear, record, storageMessage, settings: requestSettings(choices) };
}

export function ConditionControls({ state, disabled }: { state: ReturnType<typeof useCaptureConditions>; disabled: boolean }) {
  const { choices: c, change } = state;
  return <fieldset className="conditions" disabled={disabled}>
    <legend>촬영 조건</legend>
    <div className="condition-inputs">
      <label>서 있는 곳
        <select value={c.eye} onChange={e => change({ ...c, eye: e.target.value as Choices["eye"], height: "" })}>
          <option value="ground">땅 위 (1.6m)</option><option value="floor">건물 층수</option><option value="custom">높이 직접 입력</option>
        </select>
      </label>
      {c.eye !== "ground" && <label>{c.eye === "floor" ? "층수 (1–332층)" : "땅 위 높이 (m)"}
        <input type="number" min={c.eye === "floor" ? 1 : 0} max={c.eye === "floor" ? 332 : 1000}
          step={c.eye === "floor" ? 1 : "any"} value={c.height} onChange={e => change({ ...c, height: e.target.value })}/>
      </label>}
      <label>오늘 얼마나 멀리 보이나요
        <select value={c.visibility} onChange={e => change({ ...c, visibility: e.target.value as Choices["visibility"] })}>
          <option value="">선택 안 함</option><option value="50">맑음 · 50km</option><option value="20">보통 · 20km</option>
          <option value="8">뿌옇다 · 8km</option><option value="custom">거리 직접 입력</option>
        </select>
      </label>
      {c.visibility === "custom" && <label>시정 (0.5–200km)
        <input type="number" min="0.5" max="200" step="any" value={c.distance}
          onChange={e => change({ ...c, distance: e.target.value })}/>
      </label>}
    </div>
    {!state.settings && <p>범위 안의 값을 입력해 주세요. 땅 위 높이는 0m 초과, 1000m 이하입니다.</p>}
    <div className="condition-storage">
      <label><input type="checkbox" checked={state.remember} onChange={e => state.toggle(e.target.checked)}/> 이 조건 기억하기</label>
      <button type="button" onClick={state.clear}>저장 기록 지우기</button>
    </div>
    {state.remember && <small>선택값과 이후 분석 결과 20개를 이 기기에 저장합니다. 위치는 소수 셋째 자리로 반올림합니다.</small>}
    {state.storageMessage && <small role="status">{state.storageMessage}</small>}
  </fieldset>;
}

export function ConditionsLine({ value: c }: { value: Conditions }) {
  const eyeSource = { default: "기본", user: "직접 선택", photo: "사진 추정" }[c.eye_height.source];
  const fovSource = { default: "기본", user: "직접 지정", exif: "사진 정보" }[c.hfov_source];
  return <p className="conditions-line"><strong>이 결과의 조건</strong> 땅 위 {c.eye_height.value_m}m ({eyeSource}) ·
    {" "}{c.visibility_km === null ? "시정 미지정" : `시정 ${c.visibility_km}km`} · 최대 거리 {c.max_distance_m / 1000}km ·
    {" "}화각 {Number(c.hfov_deg.toFixed(1))}° ({fovSource})</p>;
}
