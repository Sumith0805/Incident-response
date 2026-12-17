import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Minus, Pause, Play, Plus, RotateCcw, Waypoints, X } from "lucide-react";

/*
  Memory Sphere: a lightweight 3D view of the agent's memory (no 3D library).
  - Every memory is a point on a Fibonacci sphere. Older memories sit on the
    outer shell, newer ones closer to the core (the current error).
  - While recalling, a scan ring sweeps the sphere.
  - When an answer is ready, beams with travelling particles flow from the
    recalled memories into the core. Memories used in the answer burn brightest.
  - Drag to rotate. Hover to identify a memory, click to open it.
  - Linked focus: when a citation elsewhere is hovered, the sphere turns to
    that memory and zooms in a little.
  - Scroll or +/- to zoom, double-click to reset. Click a star to pin it and
    see its card; lines join memories about the same recurring problem.
  - Keyboard: Tab to the sphere, left/right step through memories, up/down tilt,
    Enter opens the focused memory, Esc clears the focus.
*/

export const KIND_HEX = { incident: "#ff7a45", feedback: "#f2d19b", teaching: "#7de2ff" };
const PHOSPHOR = "#d4ff4f";
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function buildPoints(memories) {
  const n = memories.length;
  return memories.map((m, i) => {
    const y = n === 1 ? 0 : 1 - (i / (n - 1)) * 2;
    const rad = Math.sqrt(1 - y * y);
    const th = i * GOLDEN;
    const age = (n - i - 0.5) / Math.max(n, 1); // oldest → ~1, newest → ~0
    const shell = 0.5 + 0.5 * Math.sqrt(age);
    return { m, x: Math.cos(th) * rad * shell, y: y * shell, z: Math.sin(th) * rad * shell, seed: (i * 0.618) % 1 };
  });
}

export default function MemorySphere({ memories, recalled, used, phase, memoryOn, fresh, onSelect, focus, onFocus, blocked }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const props = useRef({});
  const view = useRef({ yaw: 0.6, pitch: -0.32, vy: 0, vp: 0, drag: null, hoverId: null });
  const projected = useRef([]);
  const [tip, setTip] = useState(null);
  const [pin, setPin] = useState(null); // pinned memory id (info card)
  const [hidden, setHidden] = useState(() => new Set()); // kinds filtered out
  const [links, setLinks] = useState(true);
  const [paused, setPaused] = useState(false);

  props.current = {
    points: props.current.memSig === memories ? props.current.points : buildPoints(memories),
    memSig: memories,
    recalled: new Set(recalled),
    used: new Set(used),
    phase,
    memoryOn,
    fresh,
    focus: focus || null,
    pin,
    hidden,
    links,
    paused,
  };

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv.getContext("2d");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf;
    let last = performance.now();
    let doneAt = 0;
    let prevPhase = null;
    let zoom = 1;

    const resize = () => {
      const w = wrap.current.clientWidth;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = w * dpr;
      cv.height = w * dpr;
      cv.style.width = `${w}px`;
      cv.style.height = `${w}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap.current);
    const wheel = (e) => {
      e.preventDefault();
      const v = view.current;
      v.zoomUser = Math.max(0.7, Math.min(2, (v.zoomUser || 1) * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    };
    cv.addEventListener("wheel", wheel, { passive: false });

    const frame = (now) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const t = now / 1000;
      const P = props.current;
      const v = view.current;
      const W = cv.clientWidth;
      const H = W;
      const cx = W / 2;
      const cy = H / 2;
      const on = P.memoryOn;
      const beamPhase = (ph) => ph === "thinking" || ph === "done";
      const target = P.focus && P.focus.src !== "hover-sphere" ? P.focus.id : P.pin;
      const fp = target && P.points.find((p) => p.m.memory_id === target);
      const follow = fp && !v.drag;
      zoom += ((follow ? 1.14 : 1) - zoom) * Math.min(1, dt * 4);
      const R = W * 0.36 * zoom * (v.zoomUser || 1);

      if (P.phase !== prevPhase) {
        if (beamPhase(P.phase) && !beamPhase(prevPhase)) doneAt = t;
        prevPhase = P.phase;
      }

      if (follow) {
        // turn the focused memory to face the viewer
        const ty = Math.atan2(fp.x, fp.z);
        const z1 = Math.hypot(fp.x, fp.z);
        const tp = Math.max(-1.2, Math.min(1.2, -Math.atan2(fp.y, z1)));
        const dy = ((ty - v.yaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
        const k = reduce ? 1 : Math.min(1, dt * 5);
        v.yaw += dy * k;
        v.pitch += (tp - v.pitch) * k;
        v.vy = 0;
        v.vp = 0;
      } else if (!v.drag) {
        const spin = reduce || (P.paused && P.phase !== "recalling") ? 0 : on ? (P.phase === "recalling" ? 0.55 : 0.12) : 0.03;
        v.yaw += (spin + v.vy) * dt;
        v.pitch += v.vp * dt;
        v.vy *= 0.94;
        v.vp *= 0.94;
        v.pitch += (-0.32 - v.pitch) * 0.6 * dt;
      }
      const cyw = Math.cos(v.yaw), syw = Math.sin(v.yaw);
      const cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
      const D = 3.4;
      const project = (x, y, z) => {
        const x1 = x * cyw - z * syw;
        const z1 = x * syw + z * cyw;
        const y2 = y * cp - z1 * sp;
        const z2 = y * sp + z1 * cp;
        const s = D / (D - z2);
        return { sx: cx + x1 * R * s, sy: cy + y2 * R * s, z: z2, s };
      };

      ctx.clearRect(0, 0, W, H);

      // atmosphere
      const atm = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.45);
      atm.addColorStop(0, on ? "rgba(212,255,79,0.07)" : "rgba(255,255,255,0.02)");
      atm.addColorStop(0.6, "rgba(125,226,255,0.025)");
      atm.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = atm;
      ctx.fillRect(0, 0, W, H);

      // wireframe globe: latitudes + meridians, depth-faded
      const ring = (pts, alpha, color = "255,255,255") => {
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          const depth = (a.z + b.z) / 2;
          ctx.strokeStyle = `rgba(${color},${alpha * (0.35 + 0.65 * ((depth + 1) / 2))})`;
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }
      };
      ctx.lineWidth = 1;
      for (const lat of [-0.66, -0.33, 0, 0.33, 0.66]) {
        const r = Math.sqrt(1 - lat * lat);
        const pts = [];
        for (let k = 0; k <= 64; k++) {
          const a = (k / 64) * Math.PI * 2;
          pts.push(project(Math.cos(a) * r, lat, Math.sin(a) * r));
        }
        ring(pts, on ? 0.07 : 0.035);
      }
      for (let mIdx = 0; mIdx < 6; mIdx++) {
        const a0 = (mIdx / 6) * Math.PI;
        const pts = [];
        for (let k = 0; k <= 64; k++) {
          const b = (k / 64) * Math.PI * 2;
          pts.push(project(Math.cos(a0) * Math.cos(b), Math.sin(b), Math.sin(a0) * Math.cos(b)));
        }
        ring(pts, on ? 0.05 : 0.025);
      }

      // scan ring while recalling
      if (on && P.phase === "recalling") {
        const lat = Math.sin(t * 1.6) * 0.92;
        const r = Math.sqrt(1 - lat * lat);
        const pts = [];
        for (let k = 0; k <= 80; k++) {
          const a = (k / 80) * Math.PI * 2;
          pts.push(project(Math.cos(a) * r, lat, Math.sin(a) * r));
        }
        ctx.lineWidth = 2;
        ring(pts, 0.75, "212,255,79");
        ctx.lineWidth = 1;
      }

      // project memories
      const nodes = P.points.map((p) => ({ ...p, ...project(p.x, p.y, p.z) }));
      projected.current = nodes.filter((n) => !P.hidden.has(n.m.kind));
      const showBeams = on && beamPhase(P.phase);

      // constellation lines: memories about the same recurring problem
      if (on && !P.phase.startsWith("rec")) {
        const anchorId = v.hoverId || target;
        const anchor = anchorId && nodes.find((n) => n.m.memory_id === anchorId);
        const groups = {};
        nodes.forEach((n) => {
          if (n.m.kind === "incident" && !P.hidden.has("incident")) (groups[n.m.topic] = groups[n.m.topic] || []).push(n);
        });
        for (const [topic, g] of Object.entries(groups)) {
          if (g.length < 2) continue;
          const strong = anchor && anchor.m.topic === topic && anchor.m.kind === "incident";
          if (!P.links && !strong) continue;
          g.sort((a, b) => (a.m.date < b.m.date ? -1 : 1));
          ctx.save();
          ctx.setLineDash(strong ? [] : [2, 5]);
          ctx.lineWidth = strong ? 1.4 : 1;
          for (let k = 0; k < g.length - 1; k++) {
            const a = g[k], b = g[k + 1];
            const depth = ((a.z + b.z) / 2 + 1) / 2;
            ctx.strokeStyle = rgba(KIND_HEX.incident, (strong ? 0.75 : 0.16) * (0.4 + 0.6 * depth));
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
      const since = t - doneAt;

      // beams + particles (behind the core for far nodes, drawn first)
      if (showBeams) {
        nodes.forEach((n, i) => {
          if (!P.recalled.has(n.m.memory_id)) return;
          const isUsed = P.used.has(n.m.memory_id);
          const grow = Math.min(1, Math.max(0, (since - i * 0.04) / 0.9));
          const mx = (n.sx + cx) / 2 - (cy - n.sy) * 0.16;
          const my = (n.sy + cy) / 2 + (cx - n.sx) * 0.16;
          const color = isUsed ? PHOSPHOR : "#ffffff";
          const depthA = 0.45 + 0.55 * ((n.z + 1) / 2);
          // draw partial curve (grow-in)
          ctx.strokeStyle = rgba(color, (isUsed ? 0.55 : 0.14) * depthA);
          ctx.lineWidth = isUsed ? 1.6 : 1;
          ctx.beginPath();
          const steps = 28;
          for (let k = 0; k <= steps * grow; k++) {
            const u = k / steps;
            const x = (1 - u) * (1 - u) * n.sx + 2 * (1 - u) * u * mx + u * u * cx;
            const y = (1 - u) * (1 - u) * n.sy + 2 * (1 - u) * u * my + u * u * cy;
            k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
          }
          ctx.stroke();
          // particles flowing into the core
          if (grow >= 1 && !reduce) {
            const count = isUsed ? 3 : 1;
            for (let q = 0; q < count; q++) {
              const u = (t * (isUsed ? 0.45 : 0.3) + n.seed + q / count) % 1;
              const x = (1 - u) * (1 - u) * n.sx + 2 * (1 - u) * u * mx + u * u * cx;
              const y = (1 - u) * (1 - u) * n.sy + 2 * (1 - u) * u * my + u * u * cy;
              ctx.fillStyle = rgba(color, isUsed ? 0.95 : 0.45);
              ctx.beginPath();
              ctx.arc(x, y, isUsed ? 1.8 : 1.1, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        });
      }

      // core: the current error
      const coreR = W * 0.035;
      const pulse = P.phase === "recalling" ? 1 + 0.25 * Math.sin(t * 6) : 1;
      const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 4.5 * pulse);
      const coreColor = on && P.phase !== "idle" ? "212,255,79" : "255,255,255";
      cg.addColorStop(0, `rgba(${coreColor},0.9)`);
      cg.addColorStop(0.25, `rgba(${coreColor},0.25)`);
      cg.addColorStop(1, `rgba(${coreColor},0)`);
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 4.5 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = on && P.phase !== "idle" ? PHOSPHOR : "#e8efe9";
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 0.55, 0, Math.PI * 2);
      ctx.fill();
      if (on && P.phase === "recalling") {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.9 + k * 0.5) % 1);
          ctx.strokeStyle = `rgba(212,255,79,${0.6 * (1 - ph)})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, coreR * (1 + ph * 5), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // stars, far → near
      nodes.sort((a, b) => a.z - b.z);
      const labels = [];
      for (const n of nodes) {
        const id = n.m.memory_id;
        const isUsed = showBeams && P.used.has(id);
        const isRec = showBeams && P.recalled.has(id);
        const depth = (n.z + 1) / 2; // 0 far … 1 near
        const base = on ? KIND_HEX[n.m.kind] || "#ffffff" : "#8a968f";
        let size = (isUsed ? 5.6 : isRec ? 4 : 3.2) * n.s;
        let alpha = on ? (showBeams && !isRec ? 0.22 : 0.45 + 0.55 * depth) : 0.25;
        if (P.hidden.has(n.m.kind)) alpha *= 0.12;
        const twinkle = reduce ? 1 : 0.85 + 0.15 * Math.sin(t * 2 + n.seed * 12);
        const isFocus = P.focus?.id === id;
        if (view.current.hoverId === id || isFocus) {
          size *= 1.6;
          alpha = Math.max(alpha, 0.95);
        }

        const isPin = P.pin === id;
        if (isPin) labels.unshift({ id, x: n.sx, y: n.sy, size });
        if (isUsed || isRec || isPin || view.current.hoverId === id) {
          const g = ctx.createRadialGradient(n.sx, n.sy, 0, n.sx, n.sy, size * 5);
          g.addColorStop(0, rgba(isUsed ? PHOSPHOR : base, 0.55 * alpha));
          g.addColorStop(1, rgba(base, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(n.sx, n.sy, size * 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = rgba(base, alpha * twinkle);
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, size, 0, Math.PI * 2);
        ctx.fill();
        if (isUsed) {
          ctx.strokeStyle = rgba(PHOSPHOR, 0.9);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(n.sx, n.sy, size + 3, 0, Math.PI * 2);
          ctx.stroke();
          labels.push({ id, x: n.sx, y: n.sy, size });
        }
        if (isFocus) {
          ctx.save();
          ctx.setLineDash([3, 4]);
          ctx.lineDashOffset = -t * 12;
          ctx.strokeStyle = rgba(PHOSPHOR, 0.95);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(n.sx, n.sy, size + 8, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          if (!isUsed) labels.unshift({ id, x: n.sx, y: n.sy, size });
        }
        if (P.fresh.has(id)) {
          const ph = (t * 0.8) % 1;
          ctx.strokeStyle = rgba(base, 0.8 * (1 - ph));
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(n.sx, n.sy, size + ph * 22, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // labels last, nudged so they never overlap
      ctx.font = "600 10.5px 'Geist Mono', ui-monospace, monospace";
      ctx.textAlign = "center";
      const placed = [];
      for (const l of labels) {
        const w = ctx.measureText(l.id).width + 8;
        const tries = [
          [0, -l.size - 9], [0, l.size + 17], [w / 2 + l.size + 4, 4], [-(w / 2 + l.size + 4), 4],
          [0, -l.size - 23], [0, l.size + 31],
        ];
        let pos = tries[0];
        for (const [dx, dy] of tries) {
          const box = { x: l.x + dx - w / 2, y: l.y + dy - 10, w, h: 13 };
          if (!placed.some((b) => box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h)) {
            pos = [dx, dy];
            placed.push(box);
            break;
          }
        }
        ctx.fillStyle = "rgba(7,10,9,0.75)";
        const tx = l.x + pos[0], ty = l.y + pos[1];
        ctx.fillRect(tx - w / 2, ty - 10, w, 13);
        ctx.fillStyle = "rgba(238,242,236,0.95)";
        ctx.fillText(l.id, tx, ty);
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      cv.removeEventListener("wheel", wheel);
    };
  }, []);

  // ---- interaction ----
  const hit = (e) => {
    const rect = canvas.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best = null;
    let bestD = 12;
    for (const n of projected.current) {
      const d = Math.hypot(n.sx - x, n.sy - y);
      if (d < bestD * (view.current.zoomUser || 1) && n.z > -0.9) {
        best = n;
        bestD = d;
      }
    }
    return best;
  };

  const onDown = (e) => {
    view.current.drag = { x: e.clientX, y: e.clientY, moved: false, at: performance.now() };
    canvas.current.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    const v = view.current;
    if (v.drag) {
      const dx = e.clientX - v.drag.x;
      const dy = e.clientY - v.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) v.drag.moved = true;
      v.yaw += dx * 0.008;
      v.pitch = Math.max(-1.2, Math.min(1.2, v.pitch + dy * 0.006));
      v.vy = dx * 0.4;
      v.vp = dy * 0.3;
      v.drag.x = e.clientX;
      v.drag.y = e.clientY;
      setTip(null);
      return;
    }
    const n = hit(e);
    const id = n ? n.m.memory_id : null;
    if (id !== v.hoverId) {
      v.hoverId = id;
      onFocus?.(id ? { id, src: "hover-sphere" } : null);
      setTip(n ? { m: n.m, x: n.sx, y: n.sy } : null);
    } else if (n && tip) {
      setTip({ m: n.m, x: n.sx, y: n.sy });
    }
  };
  const onUp = (e) => {
    const v = view.current;
    if (v.drag && !v.drag.moved) {
      const n = hit(e);
      if (n) pinMemory(n.m.memory_id === pin ? null : n.m.memory_id);
      else if (pin) pinMemory(null);
    }
    v.drag = null;
  };
  const onLeave = () => {
    view.current.hoverId = null;
    view.current.drag = null;
    setTip(null);
    if (focus?.src === "hover-sphere") onFocus?.(pin ? { id: pin, src: "pin" } : null);
  };
  const pinMemory = (id) => {
    setPin(id);
    onFocus?.(id ? { id, src: "pin" } : null);
  };
  const resetView = () => {
    Object.assign(view.current, { yaw: 0.6, pitch: -0.32, vy: 0, vp: 0, zoomUser: 1 });
    pinMemory(null);
  };
  const zoomBy = (f) => (view.current.zoomUser = Math.max(0.7, Math.min(2, (view.current.zoomUser || 1) * f)));
  const toggleKind = (k) =>
    setHidden((h) => {
      const n = new Set(h);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });
  const pinned = pin && memories.find((m) => m.memory_id === pin);
  const related = pinned && pinned.kind === "incident" ? memories.filter((m) => m.kind === "incident" && m.topic === pinned.topic) : [];

  // Keyboard: step through memories (recalled ones first), tilt, open.
  const order = () => {
    const rec = new Set(recalled);
    return [...memories.filter((m) => rec.has(m.memory_id)), ...memories.filter((m) => !rec.has(m.memory_id)).reverse()];
  };
  const onKey = (e) => {
    const list = order();
    if (!list.length) return;
    const i = list.findIndex((m) => m.memory_id === focus?.id);
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const next = e.key === "ArrowRight" ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
      onFocus?.({ id: list[i < 0 ? 0 : next].memory_id, src: "keyboard" });
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      view.current.vp += e.key === "ArrowUp" ? -1.2 : 1.2;
    } else if (e.key === "Enter" && i >= 0) {
      e.preventDefault();
      if (pin === list[i].memory_id) onSelect?.(list[i]);
      else pinMemory(list[i].memory_id);
    } else if (e.key === "+" || e.key === "=" || e.key === "-") {
      e.preventDefault();
      zoomBy(e.key === "-" ? 1 / 1.15 : 1.15);
    } else if (e.key === "Escape" && focus) {
      e.stopPropagation();
      onFocus?.(null);
      setPin(null);
    }
  };
  const focused = focus && memories.find((m) => m.memory_id === focus.id);

  return (
    <div className={`sphere ${memoryOn ? "" : "offline"}`} ref={wrap}>
      <canvas
        onDoubleClick={resetView}
        ref={canvas}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={onLeave}
        tabIndex={0}
        onKeyDown={onKey}
        role="application"
        aria-roledescription="3D memory map"
        aria-label={`Memory map with ${memories.length} memories. Use left and right arrows to step through memories, Enter to open one.`}
      />
      <div className="sr-only" aria-live="polite">
        {focused ? `${focused.memory_id}, ${focused.kind}, ${focused.date}. ${focused.title || ""}` : ""}
      </div>
      {tip && (
        <div className="sphere-tip" style={{ left: tip.x, top: tip.y }}>
          <div className="tip-row">
            <i style={{ background: KIND_HEX[tip.m.kind] }} />
            <b>{tip.m.memory_id}</b>
            <span>{tip.m.date}</span>
          </div>
          {tip.m.title && <div className="tip-title">{tip.m.title}</div>}
          <div className="tip-hint">click to pin</div>
        </div>
      )}
      {blocked && (
        <div className="veil">
          <span>{blocked.title}</span>
          <p>{blocked.text}</p>
        </div>
      )}
      {!blocked && !memoryOn && (
        <div className="veil">
          <span>Memory offline</span>
          <p>The agent is answering from general knowledge only.</p>
        </div>
      )}
      {!blocked && memoryOn && memories.length === 0 && (
        <div className="veil">
          <span>Memory is empty</span>
          <p>Load the sample incidents to give the agent a past.</p>
        </div>
      )}
      {memoryOn && !blocked && memories.length > 0 && (
        <>
          <div className="sph-filters" role="group" aria-label="Show memory kinds">
            {[["incident", "Incidents"], ["feedback", "Feedback"], ["teaching", "Lessons"]].map(([k, label]) => (
              <button key={k} className={`sph-chip ${hidden.has(k) ? "off" : ""}`} style={{ "--kc": KIND_HEX[k] }} aria-pressed={!hidden.has(k)} onClick={() => toggleKind(k)}>
                <i />
                {label}
              </button>
            ))}
          </div>
          <div className="sph-tools" role="group" aria-label="Globe controls">
            <button className={`sph-tool ${links ? "on" : ""}`} onClick={() => setLinks(!links)} aria-pressed={links} title="Link recurring problems">
              <Waypoints size={13} />
            </button>
            <button className="sph-tool" onClick={() => setPaused(!paused)} title={paused ? "Resume spin" : "Pause spin"} aria-label={paused ? "Resume spin" : "Pause spin"}>
              {paused ? <Play size={13} /> : <Pause size={13} />}
            </button>
            <button className="sph-tool" onClick={() => zoomBy(1.15)} title="Zoom in" aria-label="Zoom in">
              <Plus size={13} />
            </button>
            <button className="sph-tool" onClick={() => zoomBy(1 / 1.15)} title="Zoom out" aria-label="Zoom out">
              <Minus size={13} />
            </button>
            <button className="sph-tool" onClick={resetView} title="Reset view" aria-label="Reset view">
              <RotateCcw size={13} />
            </button>
          </div>
        </>
      )}
      {pinned && (
        <div className="sph-card" style={{ "--kc": KIND_HEX[pinned.kind] }}>
          <div className="sc-top">
            <i />
            <b>{pinned.memory_id}</b>
            <span>{pinned.date}</span>
            <button className="sc-x" onClick={() => pinMemory(null)} aria-label="Unpin">
              <X size={12} />
            </button>
          </div>
          <p>{pinned.title || "Untitled memory"}</p>
          <div className="sc-meta">
            {pinned.kind === "incident" ? (
              <span>
                {pinned.topic}
                {related.length > 1 ? ` · happened ${related.length}×` : ""}
              </span>
            ) : (
              <span>{pinned.result ? `result: ${pinned.result}` : pinned.kind === "teaching" ? "lesson you taught" : "feedback"}</span>
            )}
          </div>
          <div className="sc-actions">
            <button onClick={() => onSelect?.(pinned)}>
              Open <ArrowUpRight size={12} />
            </button>
            {related.length > 1 && (
              <button
                onClick={() => {
                  const i = related.findIndex((m) => m.memory_id === pinned.memory_id);
                  pinMemory(related[(i + 1) % related.length].memory_id);
                }}
              >
                Next related →
              </button>
            )}
          </div>
        </div>
      )}
      <div className="sphere-hint">{pinned ? "double-click to reset" : "drag · scroll to zoom · click a star"}</div>
    </div>
  );
}
