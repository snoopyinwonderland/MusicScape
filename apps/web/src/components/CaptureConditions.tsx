"use client";

import { useEffect, useState } from "react";
import { useLang } from "@/components/Lang";
import { tNow } from "@/lib/i18n";
import { choicesKey, consentKey, defaults, historyKey, readChoices, recordConditions, requestSettings, type Choices } from "@/lib/conditions";
import type { Conditions } from "@/lib/types";

export function useCaptureConditions() {
  const [choices, setChoices] = useState(defaults);
  const [remember, setRemember] = useState(false);
  const [storageMessage, setStorageMessage] = useState("");

  function withStorage(action: (s: Storage) => void) {
    try { action(window.localStorage); }
    catch { setStorageMessage(tNow("cond.storageError")); }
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
      setStorageMessage(tNow("cond.cleared"));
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
  const { t } = useLang();
  const { choices: c, change } = state;
  return <fieldset className="conditions" disabled={disabled}>
    <legend>{t("cond.legend")}</legend>
    <div className="condition-inputs">
      <label>{t("cond.standing")}
        <select value={c.eye} onChange={e => change({ ...c, eye: e.target.value as Choices["eye"], height: "" })}>
          <option value="ground">{t("cond.ground")}</option><option value="floor">{t("cond.floor")}</option><option value="custom">{t("cond.custom")}</option>
        </select>
      </label>
      {c.eye !== "ground" && <label>{t(c.eye === "floor" ? "cond.floorLabel" : "cond.heightLabel")}
        <input type="number" min={c.eye === "floor" ? 1 : 0} max={c.eye === "floor" ? 332 : 1000}
          step={c.eye === "floor" ? 1 : "any"} value={c.height} onChange={e => change({ ...c, height: e.target.value })}/>
      </label>}
      <label>{t("cond.visibility")}
        <select value={c.visibility} onChange={e => change({ ...c, visibility: e.target.value as Choices["visibility"] })}>
          <option value="">{t("cond.visNone")}</option><option value="50">{t("cond.vis50")}</option><option value="20">{t("cond.vis20")}</option>
          <option value="8">{t("cond.vis8")}</option><option value="custom">{t("cond.visCustom")}</option>
        </select>
      </label>
      {c.visibility === "custom" && <label>{t("cond.visLabel")}
        <input type="number" min="0.5" max="200" step="any" value={c.distance}
          onChange={e => change({ ...c, distance: e.target.value })}/>
      </label>}
    </div>
    {!state.settings && <p>{t("cond.invalid")}</p>}
    <div className="condition-storage">
      <label><input type="checkbox" checked={state.remember} onChange={e => state.toggle(e.target.checked)}/> {t("cond.remember")}</label>
      <button type="button" onClick={state.clear}>{t("cond.clear")}</button>
    </div>
    {state.remember && <small>{t("cond.rememberNote")}</small>}
    {state.storageMessage && <small role="status">{state.storageMessage}</small>}
  </fieldset>;
}

export function ConditionsLine({ value: c }: { value: Conditions }) {
  const { t } = useLang();
  const eyeSource = t(`cond.src.${c.eye_height.source}`);
  const fovSource = t(c.hfov_source === "default" ? "cond.src.default" : `cond.fov.${c.hfov_source}`);
  return <p className="conditions-line"><strong>{t("cond.lineTitle")}</strong> {t("cond.line", {
    eye: c.eye_height.value_m, eyeSource,
    vis: c.visibility_km === null ? t("cond.visUnset") : t("cond.visKm", { km: c.visibility_km }),
    max: c.max_distance_m / 1000, fov: Number(c.hfov_deg.toFixed(1)), fovSource,
  })}</p>;
}
