// De schacht over het camerabeeld. Kantelen van het toestel beweegt het beeld; zonder sensor sleep je.
import { useEffect, useRef, useState } from "react";
import { LITHOCLASSES } from "../components/soil3d/subsurface/geotop";
import type { GroundLayer } from "./column";
import { shaftPicture, viewOf } from "./shaft";

type Asked = { requestPermission?: () => Promise<"granted" | "denied"> };
/** Vraagt de bewegingssensor aan waar dat moet (iOS); alleen vanuit een klik. */
export async function askMotion(): Promise<boolean> {
  const ask = (window.DeviceOrientationEvent as unknown as Asked | undefined)?.requestPermission;
  if (!ask) return typeof window.DeviceOrientationEvent !== "undefined";
  try { return (await ask()) === "granted"; } catch { return false; }
}

interface Props {
  layers: GroundLayer[]; surface: number; depth: number; label: string;
  name: (code: number) => string; metres: (value: number) => string;
  /** Meldt of het toestel zijn stand doorgeeft. */
  onSensor: (works: boolean) => void;
}

export default function Shaft({ layers, surface, depth, label, name, metres, onSensor }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Schuin omlaag: zo is zonder sensor meteen de wand te zien.
  const [tilt, setTilt] = useState({ beta: 40, gamma: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const sensor = useRef(false);

  useEffect(() => {
    const turned = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return;
      if (!sensor.current) { sensor.current = true; onSensor(true); }
      setTilt({ beta: event.beta, gamma: event.gamma });
    };
    window.addEventListener("deviceorientation", turned);
    const none = window.setTimeout(() => { if (!sensor.current) onSensor(false); }, 1500);
    return () => { window.removeEventListener("deviceorientation", turned); window.clearTimeout(none); };
  }, [onSensor]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const watch = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current, context = element?.getContext("2d");
    if (!element || !context || !size.width || !size.height) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = size.width * ratio;
    element.height = size.height * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    const picture = shaftPicture(layers, surface, depth, viewOf(tilt.beta, tilt.gamma, window.screen.orientation?.angle ?? 0), size);
    const path = (points: [number, number][]) => {
      context.beginPath();
      points.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
      context.closePath();
    };
    if (picture.floor.length) { path(picture.floor); context.fillStyle = "rgba(24, 24, 27, 0.92)"; context.fill(); }
    for (const patch of picture.patches) {
      path(patch.points);
      context.fillStyle = context.strokeStyle = LITHOCLASSES[patch.code]?.color ?? "#9ca3af";
      context.fill();
      // Dicht de naad tussen twee vlakken; het camerabeeld schijnt door het hele beeld heen (zie de stijl).
      context.stroke();
    }
    context.strokeStyle = "rgba(39, 39, 42, 0.55)";
    for (const edge of picture.edges) {
      context.beginPath();
      edge.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
      context.stroke();
    }
    if (picture.rim.length) { path(picture.rim); context.strokeStyle = "#fafaf9"; context.lineWidth = 3; context.stroke(); context.lineWidth = 1; }
    context.font = "600 13px Inter, system-ui, sans-serif";
    context.textBaseline = "middle";
    let last = -Infinity;
    for (const item of [...picture.labels].sort((a, b) => a.y - b.y)) {
      if (item.size < 14 || item.y < 12 || item.y > size.height - 12 || item.y - last < 22) continue;
      last = item.y;
      const text = `${name(item.code)}  ${metres(item.from)}–${metres(item.to)} m`, width = context.measureText(text).width + 16;
      const x = Math.min(Math.max(item.x - width / 2, 8), size.width - width - 8);
      context.fillStyle = "rgba(39, 39, 42, 0.82)";
      context.beginPath();
      context.roundRect(x, item.y - 11, width, 22, 4);
      context.fill();
      context.fillStyle = "#fafaf9";
      context.fillText(text, x + 8, item.y);
    }
  }, [layers, surface, depth, tilt, size, name, metres]);

  // Slepen kantelt, voor een scherm zonder bewegingssensor.
  const from = useRef<{ x: number; y: number; beta: number; gamma: number } | null>(null);
  return (
    <canvas ref={canvas} className="ground-camera-shaft" role="img" aria-label={label}
      onPointerDown={(event) => { if (!sensor.current) { from.current = { x: event.clientX, y: event.clientY, ...tilt }; event.currentTarget.setPointerCapture(event.pointerId); } }}
      onPointerMove={(event) => {
        const start = from.current;
        if (start) setTilt({ beta: Math.min(120, Math.max(0, start.beta + (event.clientY - start.y) * 0.25)), gamma: Math.min(60, Math.max(-60, start.gamma + (event.clientX - start.x) * 0.25)) });
      }}
      onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }} />
  );
}
