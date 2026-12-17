import { useEffect, useState } from "react";
import { KIND_HEX } from "./MemorySphere.jsx";

export function useCountUp(value, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf;
    const start = performance.now();
    const from = 0;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setV(Math.round(from + (value - from) * e));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
}

/* Recurring problems: incidents grouped by topic. */
function Recurring({ memories, usedTopics }) {
  const groups = {};
  memories
    .filter((m) => m.kind === "incident")
    .forEach((m) => {
      groups[m.topic] = (groups[m.topic] || 0) + 1;
    });
  const rows = Object.entries(groups)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6);
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="ins-card">
      <div className="ins-head">
        <span className="eyebrow">Recurring problems</span>
        <span className="ins-sub">incidents by topic</span>
      </div>
      {rows.length === 0 && <p className="muted tiny">No incidents in memory yet.</p>}
      <div className="bars">
        {rows.map(([topic, n], i) => (
          <div key={topic} className={`bar-row ${usedTopics.has(topic) ? "hot" : ""}`}>
            <span className="bar-label">{topic}</span>
            <span className="bar-track">
              <span className="bar-fill" style={{ "--w": `${(n / max) * 100}%`, animationDelay: `${i * 80}ms` }} />
            </span>
            <span className="bar-n">
              {n}
              {n >= 2 && <em>×</em>}
            </span>
          </div>
        ))}
      </div>
      <p className="ins-foot">
        {usedTopics.size ? (
          <>
            <b>Highlighted:</b> the problem behind your current error.
          </>
        ) : (
          <>Topics marked × have happened more than once.</>
        )}
      </p>
    </div>
  );
}

/* Memory growth: memories per month (stacked by kind) + cumulative line. */
function Growth({ memories }) {
  const byMonth = {};
  memories.forEach((m) => {
    const key = (m.date || "").slice(0, 7);
    if (!key) return;
    byMonth[key] = byMonth[key] || { incident: 0, feedback: 0, teaching: 0 };
    if (byMonth[key][m.kind] !== undefined) byMonth[key][m.kind]++;
  });
  const keys = Object.keys(byMonth).sort();
  if (keys.length) {
    // fill gaps between first and last month
    const [y0, m0] = keys[0].split("-").map(Number);
    const [y1, m1] = keys[keys.length - 1].split("-").map(Number);
    const all = [];
    for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1); m === 12 ? (y++, (m = 1)) : m++) {
      all.push(`${y}-${String(m).padStart(2, "0")}`);
    }
    keys.splice(0, keys.length, ...all);
  }
  const W = 300, H = 120, pad = 6;
  const bw = keys.length ? (W - pad * 2) / keys.length : 0;
  const maxM = Math.max(1, ...keys.map((k) => Object.values(byMonth[k] || {}).reduce((a, b) => a + b, 0)));
  let cum = 0;
  const total = memories.length || 1;
  const line = keys.map((k, i) => {
    cum += Object.values(byMonth[k] || {}).reduce((a, b) => a + b, 0);
    return [pad + bw * i + bw / 2, H - 14 - (cum / total) * (H - 30)];
  });
  const linePath = line.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const areaPath = line.length ? `${linePath} L${line[line.length - 1][0]},${H - 14} L${line[0][0]},${H - 14} Z` : "";
  const monthName = (k) => new Date(`${k}-01T00:00:00`).toLocaleString("en", { month: "short" })[0];

  return (
    <div className="ins-card">
      <div className="ins-head">
        <span className="eyebrow">Memory growth</span>
        <span className="ins-sub">per month · cumulative</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="growth">
        <defs>
          <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#d4ff4f" stopOpacity="0.28" />
            <stop offset="1" stopColor="#d4ff4f" stopOpacity="0" />
          </linearGradient>
        </defs>
        {keys.map((k, i) => {
          const c = byMonth[k] || {};
          let y = H - 14;
          return (
            <g key={k} className="col" style={{ animationDelay: `${i * 50}ms` }}>
              {["incident", "feedback", "teaching"].map((kind) => {
                const h = ((c[kind] || 0) / maxM) * (H - 46);
                y -= h;
                return h > 0 ? (
                  <rect key={kind} x={pad + bw * i + bw * 0.22} y={y} width={bw * 0.56} height={h} rx="2" fill={KIND_HEX[kind]} opacity="0.85" />
                ) : null;
              })}
              <text x={pad + bw * i + bw / 2} y={H - 2} textAnchor="middle" className="axis">
                {monthName(k)}
              </text>
            </g>
          );
        })}
        {areaPath && <path d={areaPath} fill="url(#area)" className="area" />}
        {linePath && <path d={linePath} className="cum-line" pathLength="1" />}
      </svg>
    </div>
  );
}

/* Composition: donut of incidents / feedback / lessons. */
function Composition({ memories }) {
  const counts = { incident: 0, feedback: 0, teaching: 0 };
  memories.forEach((m) => counts[m.kind] !== undefined && counts[m.kind]++);
  const total = memories.length;
  const shown = useCountUp(total);
  const r = 38, C = 2 * Math.PI * r;
  let acc = 0;
  const labels = { incident: "Incidents", feedback: "Feedback", teaching: "Lessons" };
  return (
    <div className="ins-card comp">
      <div className="ins-head">
        <span className="eyebrow">What it knows</span>
      </div>
      <div className="comp-body">
        <svg viewBox="0 0 100 100" className="donut">
          <circle cx="50" cy="50" r={r} className="donut-track" />
          {total > 0 &&
            Object.entries(counts).map(([k, n]) => {
              const len = (n / total) * C;
              const el = (
                <circle
                  key={k}
                  cx="50"
                  cy="50"
                  r={r}
                  className="donut-seg"
                  stroke={KIND_HEX[k]}
                  strokeDasharray={`${Math.max(0, len - 1.5)} ${C}`}
                  strokeDashoffset={-acc}
                />
              );
              acc += len;
              return el;
            })}
          <text x="50" y="52" textAnchor="middle" className="donut-n">{shown}</text>
          <text x="50" y="63" textAnchor="middle" className="donut-l">memories</text>
        </svg>
        <div className="comp-legend">
          {Object.entries(counts).map(([k, n]) => (
            <div key={k}>
              <i style={{ background: KIND_HEX[k] }} />
              <span>{labels[k]}</span>
              <b>{n}</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Insights({ memories, diag }) {
  const usedIds = new Set(diag?.memory_on ? diag.result.used_memories.map((m) => m.memory_id) : []);
  const usedTopics = new Set(memories.filter((m) => usedIds.has(m.memory_id) && m.kind === "incident").map((m) => m.topic));
  return (
    <section className="insights">
      <div className="section-title">
        <span className="eyebrow">Memory insights</span>
        <h3>
          What the agent has <em>learned so far</em>
        </h3>
      </div>
      <div className="ins-grid">
        <Recurring memories={memories} usedTopics={usedTopics} />
        <Growth memories={memories} />
        <Composition memories={memories} />
      </div>
    </section>
  );
}
