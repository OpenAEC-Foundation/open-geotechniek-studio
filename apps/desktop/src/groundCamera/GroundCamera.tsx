// Grond op camera: het camerabeeld met daaroverheen de grondkolom uit GeoTOP op de positie van het toestel.
// Als kolom naast het beeld, of als schacht onder je voeten die meebeweegt als je het toestel kantelt.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LITHOCLASSES } from "../components/soil3d/subsurface/geotop";
import { OaIcon } from "../components/icons/oaIcon";
import { crossesCell, fetchGroundColumn, toDepth, wgs84ToRd, type GroundColumn } from "./column";
import Shaft, { askMotion } from "./ShaftView";
import { shaftRadius } from "./shaft";
import "./GroundCamera.css";

const DEPTHS = [5, 10, 20, 30, 50];
export const OPEN_GROUND_CAMERA = "ogs:ground-camera";
/** Rechtstreekse link voor op de telefoon. */
const HASH = "#grondcamera";

type Problem = "denied" | "unavailable" | "outside" | "noData" | "offline";
type State = { step: "locating" | "loading" } | { step: "failed"; problem: Problem } | { step: "ready"; column: GroundColumn; accuracy: number };

const position = () => new Promise<GeolocationPosition>((resolve, reject) =>
  navigator.geolocation ? navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 5_000 }) : reject(new Error("no geolocation")));

export function GroundCameraHost() {
  const [open, setOpen] = useState(() => window.location.hash === HASH);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_GROUND_CAMERA, show);
    return () => window.removeEventListener(OPEN_GROUND_CAMERA, show);
  }, []);
  const close = useCallback(() => {
    if (window.location.hash === HASH) history.replaceState(null, "", window.location.pathname + window.location.search);
    setOpen(false);
  }, []);
  return open ? <GroundCamera onClose={close} /> : null;
}

export default function GroundCamera({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation("groundCamera");
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<State>({ step: "locating" });
  const [camera, setCamera] = useState(true);
  const [depth, setDepth] = useState(10);
  const [look, setLook] = useState<"column" | "shaft">("column");
  const [sensor, setSensor] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const m = (v: number, digits = 1) => v.toLocaleString(i18n.language, { minimumFractionDigits: digits, maximumFractionDigits: digits });

  useEffect(() => {
    let stream: MediaStream | undefined, gone = false;
    const devices = navigator.mediaDevices;
    void (devices?.getUserMedia ? devices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false }) : Promise.reject(new Error("no camera")))
      .then((s) => {
        if (gone) return s.getTracks().forEach((track) => track.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
        setCamera(true);
      })
      .catch(() => { if (!gone) setCamera(false); });
    return () => { gone = true; stream?.getTracks().forEach((track) => track.stop()); };
  }, []);

  useEffect(() => {
    const stop = new AbortController();
    const set = (next: State) => { if (!stop.signal.aborted) setState(next); };
    void (async () => {
      set({ step: "locating" });
      let at: GeolocationPosition;
      try { at = await position(); }
      catch (error) { return set({ step: "failed", problem: (error as GeolocationPositionError).code === 1 ? "denied" : "unavailable" }); }
      const rd = wgs84ToRd(at.coords.latitude, at.coords.longitude);
      if (!rd) return set({ step: "failed", problem: "outside" });
      set({ step: "loading" });
      try {
        const column = await fetchGroundColumn(rd.x, rd.y, stop.signal);
        set(column ? { step: "ready", column, accuracy: at.coords.accuracy } : { step: "failed", problem: "noData" });
      } catch (error) { set({ step: "failed", problem: error instanceof TypeError ? "offline" : "noData" }); }
    })();
    return () => stop.abort();
  }, [attempt]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const layers = useMemo(() => (state.step === "ready" ? toDepth(state.column, depth) : []), [state, depth]);
  const name = useCallback((code: number) => t(`litho.${code}`, { defaultValue: LITHOCLASSES[code]?.name ?? String(code) }), [t]);
  const metres = useCallback((v: number) => v.toLocaleString(i18n.language, { maximumFractionDigits: 1 }), [i18n.language]);
  return (
    <div className="ground-camera" role="dialog" aria-modal="true" aria-label={t("title")}>
      <video ref={video} className="ground-camera-video" autoPlay playsInline muted />
      <header className="ground-camera-bar">
        <h2>{t("title")}</h2>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} disabled={state.step === "locating" || state.step === "loading"} aria-label={t("again")} title={t("again")}><OaIcon id="ui.refresh" size={24} /></button>
        <button type="button" onClick={onClose} aria-label={t("close")} title={t("close")}><OaIcon id="ui.close" size={24} /></button>
      </header>
      {!camera && <p className="ground-camera-note">{t("noCamera")}</p>}
      {state.step === "ready" ? (
        <>
          {look === "shaft" ? <Shaft layers={layers} surface={state.column.surface} depth={depth} label={t("shaft")} name={name} metres={metres} onSensor={setSensor} /> : (
          <div className="ground-camera-column" aria-label={t("column")}>
            {layers.map((layer) => {
              const share = (layer.top - layer.bottom) / depth;
              return (
                <div key={layer.top} className="ground-camera-layer" style={{ flexGrow: share }} title={`${name(layer.code)}: ${m(layer.top)} / ${m(layer.bottom)} m NAP`}>
                  <span className="ground-camera-soil" style={{ background: LITHOCLASSES[layer.code]?.color ?? "#9ca3af" }} />
                  {share >= 0.045 && <span className="ground-camera-label"><b>{name(layer.code)}</b> <span className="ground-camera-range">{m(state.column.surface - layer.top)}–{m(state.column.surface - layer.bottom)} m</span></span>}
                </div>
              );
            })}
          </div>
          )}
          <footer className="ground-camera-info">
            <div className="ground-camera-depths" role="group" aria-label={t("depth")}>
              {DEPTHS.map((d) => <button type="button" key={d} aria-pressed={d === depth} onClick={() => setDepth(d)}>{d} m</button>)}
            </div>
            <div className="ground-camera-depths" role="group" aria-label={t("look")}>
              <button type="button" aria-pressed={look === "column"} onClick={() => setLook("column")}>{t("column")}</button>
              <button type="button" aria-pressed={look === "shaft"} onClick={() => void askMotion().then((works) => { setSensor(works); setLook("shaft"); })}>{t("shaft")}</button>
            </div>
            {look === "shaft" && <p>{t(sensor ? "shaftHelp" : "shaftDrag", { width: m(2 * shaftRadius(depth), 0) })}</p>}
            <p>{t("surface", { level: m(state.column.surface, 2) })}</p>
            <p>{t("accuracy", { gps: Math.ceil(state.accuracy), cell: state.column.cell, step: m(state.column.dz) })}</p>
            {crossesCell(state.column, state.accuracy) && <p className="ground-camera-warning"><OaIcon id="status.warning" /> {t("neighbour")}</p>}
            <p>{t("model")}</p>
          </footer>
        </>
      ) : (
        <div className="ground-camera-status" role="status">
          <p>{state.step === "failed" ? t(`problem.${state.problem}`) : t(state.step)}</p>
          {state.step === "failed" && <button type="button" onClick={() => setAttempt((n) => n + 1)}>{t("again")}</button>}
        </div>
      )}
    </div>
  );
}
