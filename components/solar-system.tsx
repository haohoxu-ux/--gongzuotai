"use client";
import {
  useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight, Orbit, Gauge, Pause, Play, RotateCcw } from "lucide-react";

const rings = [
  { horizontal: 18, vertical: 18 },
  { horizontal: 30, vertical: 28 },
  { horizontal: 42, vertical: 36 },
];
const centerY = 46;
const motionQuery = "(prefers-reduced-motion: reduce)";
const fullTurn = Math.PI * 2;

type OrbitPosition = { ring: number; angle: number };
type OrbitGroup = { label: string; color: string; id: string };

export function teacherOrbit(ring: number, platform: number, count=3): OrbitPosition {
  const startingAngle = [-62, -22, -102][ring];
  return { ring, angle: startingAngle * Math.PI / 180 + platform * fullTurn / count };
}

export function workOrbit(index: number): OrbitPosition {
  return teacherOrbit([2, 1, 0][index % 3], Math.floor(index / 3));
}

type Planet = {
  id: string;
  orbit: OrbitPosition;
  title: string;
  caption: ReactNode;
  label: string;
  color: string;
  face: ReactNode;
  selected: boolean;
  size?: number;
  alert?: boolean;
};
type Drag = { id: number; x: number; y: number; phase: number; moved: boolean };

function coordinates(position: OrbitPosition, phase: number) {
  const ring = rings[position.ring];
  const angle = position.angle + phase;
  const depth = Math.sin(angle);
  return {
    left: (50 + Math.cos(angle) * ring.horizontal).toFixed(3) + "%",
    top: (centerY + depth * ring.vertical).toFixed(3) + "%",
    depth: (0.86 + (depth + 1) * 0.09).toFixed(3),
    layer: String(Math.round((depth + 1) * 14)),
  };
}

function subscribeMotion(notify: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export function SolarSystem({
  label, planets, hub, hubLabel, select, preview, groups, groupId, toggleGroup,
}: {
  label: string;
  planets: Planet[];
  hub: ReactNode;
  hubLabel: string;
  select: (id: string) => void;
  preview?: (id: string) => void;
  groups?: readonly OrbitGroup[];
  groupId?: string;
  toggleGroup?: (id: string) => void;
}) {
  const stage = useRef<HTMLElement>(null);
  const hintId = useId();
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  const reduced = useSyncExternalStore(subscribeMotion, () => window.matchMedia(motionQuery).matches, () => false);
  const phase = useRef(0);
  const targetPhase = useRef(0);
  const drag = useRef<Drag | null>(null);
  const blockedClick = useRef(false);
  const manualUntil = useRef(0);
  const planetHovered = useRef(false);
  const controlsFocused = useRef(false);

  const paint = useCallback(() => {
    const scene = stage.current;
    if (!scene) return;
    for (const node of scene.querySelectorAll<HTMLElement>("[data-orbit-ring]")) {
      const { left, top, depth, layer } = coordinates({ ring: Number(node.dataset.orbitRing), angle: Number(node.dataset.orbitAngle) }, phase.current);
      node.style.left = left;
      node.style.top = top;
      node.style.setProperty("--depth", depth);
      node.style.setProperty("--layer", layer);
    }
  }, []);

  const rotate = useCallback((delta: number) => {
    targetPhase.current += delta;
    manualUntil.current = performance.now() + 1200;
    if (reduced) {
      phase.current = targetPhase.current;
      paint();
    }
  }, [paint, reduced]);

  useLayoutEffect(() => { paint(); });

  useEffect(() => {
    const scene = stage.current;
    if (!scene) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || drag.current?.moved) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      const scaled = delta * (event.deltaMode === 1 ? 15 : event.deltaMode === 2 ? 100 : 1);
      rotate(Math.max(-0.65, Math.min(0.65, scaled * 0.0028)));
    };
    scene.addEventListener("wheel", wheel, { passive: false });
    return () => scene.removeEventListener("wheel", wheel);
  }, [rotate]);

  useEffect(() => {
    if (reduced) return;
    let prior = 0;
    let frame = 0;
    const tick = (now: number) => {
      if (prior && !drag.current) {
        const elapsed = Math.min(now - prior, 40);
        if (!paused && !planetHovered.current && !controlsFocused.current && now > manualUntil.current) {
          targetPhase.current += elapsed * speed * fullTurn / 72000;
        }
        const difference = targetPhase.current - phase.current;
        if (difference) {
          phase.current = Math.abs(difference) < 0.0001 ? targetPhase.current : phase.current + difference * (1 - Math.exp(-elapsed / 85));
          paint();
        }
      }
      prior = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [paint, paused, reduced, speed]);

  function start(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    controlsFocused.current = false;
    blockedClick.current = false;
    targetPhase.current = phase.current;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, phase: phase.current, moved: false };
  }

  function move(event: PointerEvent<HTMLElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    const dx = event.clientX - active.x;
    const dy = event.clientY - active.y;
    if (!active.moved && Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
    if (!active.moved) {
      if (event.pointerType === "touch" && Math.abs(dy) > Math.abs(dx)) {
        drag.current = null;
        return;
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.dragging = "true";
      active.moved = true;
      blockedClick.current = true;
      planetHovered.current = false;
    }
    const range = Math.max(280, event.currentTarget.clientWidth);
    phase.current = active.phase + (dx + dy * 0.45) / range * Math.PI * 2;
    targetPhase.current = phase.current;
    paint();
  }

  function end(event: PointerEvent<HTMLElement>) {
    if (drag.current?.id !== event.pointerId) return;
    if (drag.current.moved) {
      delete event.currentTarget.dataset.dragging;
      manualUntil.current = performance.now() + 1200;
    }
    drag.current = null;
  }

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    controlsFocused.current = true;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      rotate(event.key === "ArrowLeft" ? -0.35 : 0.35);
    }
  }

  const selectedRing = planets.find((planet) => planet.selected)?.orbit.ring;
  return <div className={groups ? "solar-system solar-grouped" : "solar-system"}>
    <section ref={stage} aria-label={label} aria-describedby={hintId} tabIndex={0} className="solar-scene" style={{ "--center-y": centerY + "%" } as CSSProperties} data-paused={paused || reduced}
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onPointerLeave={(event) => { planetHovered.current = false; if (!drag.current?.moved) end(event); }}
      onFocusCapture={event => { controlsFocused.current = event.target.matches(":focus-visible"); }}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) controlsFocused.current = false; }}
      onKeyDown={keyboard}
      onClickCapture={(event) => {
        if (blockedClick.current && event.detail > 0) { event.preventDefault(); event.stopPropagation(); blockedClick.current = false; }
      }}>
      <div className="solar-horizon" aria-hidden="true" />
      <div className="solar-plane" aria-hidden="true" />
      {rings.map((ring, index) => <div key={ring.horizontal} className={"solar-ring solar-ring-" + index} data-active={groups ? selectedRing === index : undefined}
        style={{ width: ring.horizontal * 2 + "%", height: ring.vertical * 2 + "%", "--orbit-tint": groups?.[index]?.color } as CSSProperties} aria-hidden="true" />)}
      {!groups && <div className="solar-ring solar-ring-guide" aria-hidden="true" />}
      <div className="solar-core" aria-hidden="true">
        <span className="solar-core-face">{hub}</span><span className="solar-core-label">{hubLabel}</span>
      </div>
      {planets.map((planet) => {
        const point = coordinates(planet.orbit, 0);
        const style = {
          left: point.left, top: point.top, "--layer": point.layer,
          "--depth": point.depth, "--solar-color": planet.color,
          "--planet-size": (planet.size ?? 50) + "px",
        } as CSSProperties;
        return <button type="button" key={planet.id} className="solar-planet" data-orbit-ring={planet.orbit.ring} data-orbit-angle={planet.orbit.angle} style={style}
          title={planet.label} aria-label={planet.label} aria-pressed={planet.selected}
          onPointerEnter={(event) => { if (event.pointerType === "mouse" && !drag.current?.moved) { planetHovered.current = true; preview?.(planet.id); } }}
          onPointerLeave={() => { planetHovered.current = false; }}
          onFocus={() => preview?.(planet.id)} onClick={() => select(planet.id)}>
          <span className="solar-planet-face" aria-hidden="true">{planet.face}{planet.alert && <span className="solar-alert" />}</span>
          <span className="solar-planet-label" aria-hidden="true"><strong>{planet.title}</strong><span>{planet.caption}</span></span>
        </button>;
      })}
    </section>
    {groups && <ul className="solar-legend" aria-label="老师轨道，从内到外">
      {groups.map((group, index) => <li key={group.label} data-active={selectedRing === index}
        style={{ "--orbit-tint": group.color } as CSSProperties}>
          <button type="button" aria-label={"筛选" + group.label} aria-pressed={groupId === group.id} onClick={() => toggleGroup?.(groupId === group.id ? "" : group.id)}><span aria-hidden="true" />{group.label}</button></li>)}
    </ul>}
    <div className="solar-controls">
      <p id={hintId}><Orbit size={15} /><span className="solar-pointer-hint">拖动或滚轮旋转<span className="solar-keyboard-hint"> · 方向键调整</span></span><span className="solar-touch-hint">横滑旋转星球</span></p>
      <div className="solar-control-buttons">
        {!reduced && <button type="button" className="speed" aria-label={"公转速度 " + speed + " 倍，点击切换"} title="切换公转速度" onClick={() => setSpeed(speed === 1 ? 0.5 : speed === 0.5 ? 1.5 : 1)}><Gauge size={15}/>{speed}×</button>}
        <button type="button" className="icon-button" aria-label="向左旋转" title="向左旋转" onClick={() => rotate(-0.35)}><ChevronLeft size={16} /></button>
        <button type="button" className="icon-button" aria-label={paused || reduced ? "开始公转" : "暂停公转"} title={paused || reduced ? "开始公转" : "暂停公转"} disabled={reduced}
          onClick={() => setPaused((value) => !value)}>{paused || reduced ? <Play size={15} /> : <Pause size={15} />}</button>
        <button type="button" className="icon-button" aria-label="向右旋转" title="向右旋转" onClick={() => rotate(0.35)}><ChevronRight size={16} /></button>
        <button type="button" className="icon-button" aria-label="重置轨道角度" title="重置轨道角度" onClick={() => rotate(Math.round(targetPhase.current / fullTurn) * fullTurn - targetPhase.current)}><RotateCcw size={14} /></button>
      </div>
    </div>
  </div>;
}

