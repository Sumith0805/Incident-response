import { useEffect, useRef, useState } from "react";
import { MessageSquare, Minus, Square } from "lucide-react";

/*
  Echo: a small companion that narrates what the agent is doing.
  - Eyes follow the cursor, blink now and then.
  - Mood changes the antenna/chest light and the body motion:
    idle · listening · scanning · thinking · happy · alert
  - Speaks through a typewriter bubble. Click Echo to hide or show it.
*/

const MOOD_COLOR = {
  idle: "#d4ff4f",
  listening: "#7de2ff",
  scanning: "#d4ff4f",
  thinking: "#f2d19b",
  happy: "#7cf0b0",
  alert: "#ff6b6b",
};

function useTypewriter(text) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(text);
    let i = 0;
    setShown("");
    const step = Math.max(1, Math.round(text.length / 60));
    const id = setInterval(() => {
      i += step;
      setShown(text.slice(0, i));
      if (i >= text.length) clearInterval(id);
    }, 18);
    return () => clearInterval(id);
  }, [text]);
  return shown;
}

export default function Robot({ mood = "idle", text, demo, onStopDemo }) {
  const [open, setOpen] = useState(true);
  const [eye, setEye] = useState({ x: 0, y: 0 });
  const head = useRef(null);
  const shown = useTypewriter(text || "");
  const talking = shown.length < (text || "").length;
  const color = MOOD_COLOR[mood] || MOOD_COLOR.idle;

  // eyes follow the pointer (scanning mood sweeps on its own)
  useEffect(() => {
    const move = (e) => {
      const r = head.current?.getBoundingClientRect();
      if (!r) return;
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 260);
      setEye({ x: (dx / d) * 4 * k, y: (dy / d) * 3 * k });
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, []);

  // something new to say: pop the bubble open again
  const lastText = useRef(text);
  useEffect(() => {
    if (text !== lastText.current && (mood === "alert" || mood === "happy" || demo)) setOpen(true);
    lastText.current = text;
  }, [text, mood, demo]);

  return (
    <div className={`echo mood-${mood} ${open ? "open" : "closed"}`} style={{ "--mc": color }}>
      {open && text && (
        <div className="echo-bubble" role="status" aria-live="polite">
          <div className="eb-head">
            <b>Echo</b>
            <span>{demo ? `guided demo · ${demo.i + 1}/${demo.n}` : { idle: "standing by", listening: "listening", scanning: "searching memory", thinking: "thinking", happy: "done", alert: "heads up" }[mood]}</span>
            <button className="eb-min" onClick={() => setOpen(false)} aria-label="Hide Echo's messages">
              <Minus size={12} />
            </button>
          </div>
          <p>
            {shown}
            {talking && <span className="eb-caret" />}
          </p>
          {demo && (
            <div className="eb-demo">
              <div className="eb-prog">
                {Array.from({ length: demo.n }, (_, i) => (
                  <i key={i} className={i < demo.i ? "done" : i === demo.i ? "now" : ""} />
                ))}
              </div>
              <button onClick={onStopDemo}>
                <Square size={10} /> Stop demo
              </button>
            </div>
          )}
        </div>
      )}
      <button className="echo-bot" onClick={() => setOpen(!open)} aria-label={open ? "Echo, the agent companion. Click to hide messages" : "Show Echo's messages"}>
        {!open && (
          <span className="echo-ping">
            <MessageSquare size={10} />
          </span>
        )}
        <svg viewBox="0 0 120 140" width="96" height="112" aria-hidden="true">
          <defs>
            <linearGradient id="echo-shell" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#4a5c54" />
              <stop offset="1" stopColor="#1c2723" />
            </linearGradient>
            <radialGradient id="echo-glow">
              <stop offset="0" stopColor={color} stopOpacity="0.55" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </radialGradient>
          </defs>
          <ellipse className="echo-shadow" cx="60" cy="134" rx="26" ry="4" fill="#000" opacity="0.5" />
          <g className="echo-body">
            {/* antenna */}
            <line x1="60" y1="20" x2="60" y2="8" stroke="#3a4741" strokeWidth="3" strokeLinecap="round" />
            <circle cx="60" cy="7" r="12" fill="url(#echo-glow)" className="echo-halo" />
            <circle cx="60" cy="7" r="4.5" fill={color} className="echo-bulb" />
            {/* arms */}
            <g className="echo-arm left">
              <rect x="16" y="86" width="12" height="28" rx="6" fill="url(#echo-shell)" stroke="#33413b" />
            </g>
            <g className="echo-arm right">
              <rect x="92" y="86" width="12" height="28" rx="6" fill="url(#echo-shell)" stroke="#33413b" />
            </g>
            {/* torso */}
            <rect x="32" y="80" width="56" height="44" rx="18" fill="url(#echo-shell)" stroke={color} strokeOpacity="0.35" />
            <circle cx="60" cy="101" r="9" fill="#0a0f0d" stroke="#33413b" />
            <circle cx="60" cy="101" r="4.5" fill={color} className="echo-core" />
            {/* head */}
            <g ref={head}>
              <rect x="22" y="38" width="8" height="20" rx="4" fill="#2b3833" />
              <rect x="90" y="38" width="8" height="20" rx="4" fill="#2b3833" />
              <rect x="26" y="20" width="68" height="56" rx="22" fill="url(#echo-shell)" stroke={color} strokeOpacity="0.55" strokeWidth="1.5" />
              <rect x="34" y="31" width="52" height="33" rx="13" fill="#050807" />
              <rect x="34" y="31" width="52" height="33" rx="13" fill={color} opacity="0.05" />
              <g className="echo-eyes" transform={`translate(${eye.x} ${eye.y})`}>
                <ellipse cx="49" cy="46" rx="5.5" ry="6.5" fill={color} />
                <ellipse cx="71" cy="46" rx="5.5" ry="6.5" fill={color} />
                <circle cx="51" cy="43.5" r="1.6" fill="#fff" opacity="0.8" />
                <circle cx="73" cy="43.5" r="1.6" fill="#fff" opacity="0.8" />
              </g>
              <rect className={`echo-mouth ${talking ? "talk" : ""}`} x="53" y="56" width="14" height="3" rx="1.5" fill={color} opacity="0.85" />
            </g>
          </g>
        </svg>
      </button>
    </div>
  );
}
