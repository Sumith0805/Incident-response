import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookMarked,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleX,
  Columns2,
  Command,
  Copy,
  DatabaseZap,
  Download,
  GraduationCap,
  Loader2,
  Play,
  Power,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Telescope,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { api } from "./api.js";
import MemorySphere, { KIND_HEX } from "./MemorySphere.jsx";
import Insights, { useCountUp } from "./Insights.jsx";
import Robot from "./Robot.jsx";

const KIND_LABEL = { incident: "Incident", feedback: "Feedback", teaching: "Lesson" };
const KIND_PLURAL = { all: "All", incident: "Incidents", feedback: "Feedback", teaching: "Lessons" };
const EXAMPLES = [
  { label: "Postgres · too many clients", text: "psycopg2.OperationalError: FATAL: sorry, too many clients already" },
  { label: "Node · heap out of memory", text: "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory" },
  { label: "TLS · cert expired", text: "SSL: CERTIFICATE_VERIFY_FAILED certificate has expired" },
];
// The demo always teaches the same lesson, so replaying it updates one memory instead of adding new ones.
const DEMO_LESSON = {
  problem: "JavaScript heap out of memory during the frontend production build (webpack) in CI",
  worked: "Split the webpack build into two smaller builds (app and vendor) so each one fits in memory",
  failed: "Raising --max-old-space-size to 8192: the CI runner only has 7 GB of RAM, so the build was OOM-killed",
};

/* Shared "what is focused" state: hovering a citation, a step or a star lights up
   the same memory everywhere, and the sphere turns to face it. */
const Fx = createContext({ focus: null, setFocus: () => {}, sources: {}, index: {} });

/* ------------------------------ helpers ------------------------------ */

function useTilt(max = 5) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || window.matchMedia("(hover: none)").matches) return;
    const move = (e) => {
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      el.style.setProperty("--rx", `${(-py * max).toFixed(2)}deg`);
      el.style.setProperty("--ry", `${(px * max).toFixed(2)}deg`);
      el.style.setProperty("--mx", `${((px + 0.5) * 100).toFixed(1)}%`);
      el.style.setProperty("--my", `${((py + 0.5) * 100).toFixed(1)}%`);
    };
    const leave = () => {
      el.style.setProperty("--rx", "0deg");
      el.style.setProperty("--ry", "0deg");
    };
    el.addEventListener("mousemove", move);
    el.addEventListener("mouseleave", leave);
    return () => {
      el.removeEventListener("mousemove", move);
      el.removeEventListener("mouseleave", leave);
    };
  }, [max]);
  return ref;
}

function Tilt({ className = "", children, max }) {
  const ref = useTilt(max);
  return (
    <div ref={ref} className={`tilt ${className}`}>
      <div className="tilt-shine" />
      {children}
    </div>
  );
}

function Notice({ kind = "info", children }) {
  if (!children) return null;
  const Icon = { info: CircleAlert, success: CircleCheck, warning: TriangleAlert, error: CircleX }[kind];
  return (
    <div className={`notice notice-${kind}`} role={kind === "error" ? "alert" : "status"}>
      <Icon size={15} />
      <div>{children}</div>
    </div>
  );
}

/* Hover handlers that light up one memory everywhere. */
function useLink(id) {
  const { focus, setFocus } = useContext(Fx);
  const lit = !!id && focus?.id === id;
  const on = () => id && setFocus({ id, src: "answer" });
  const off = () => setFocus((f) => (f?.src === "answer" && f.id === id ? null : f));
  return { lit, handlers: id ? { onMouseEnter: on, onMouseLeave: off, onFocus: on, onBlur: off } : {} };
}

/* A memory citation. Hover or focus it to read the recalled source text. */
function Cite({ id, prefix = "" }) {
  const { sources, index } = useContext(Fx);
  const { lit, handlers } = useLink(id);
  const [pop, setPop] = useState(false);
  const meta = sources[id] || index[id] || {};
  const facts = (sources[id]?.facts || []).map((f) => f.split(" | ")[0]);
  const snippet = facts.join(" ").slice(0, 280) + (facts.join(" ").length > 280 ? "…" : "");
  return (
    <span
      className={`cite ${lit ? "lit" : ""}`}
      style={{ "--kc": KIND_HEX[meta.kind] || "#eef2ec" }}
      tabIndex={0}
      {...handlers}
      onMouseEnter={() => {
        handlers.onMouseEnter?.();
        setPop(true);
      }}
      onMouseLeave={() => {
        handlers.onMouseLeave?.();
        setPop(false);
      }}
      onFocus={() => {
        handlers.onFocus?.();
        setPop(true);
      }}
      onBlur={() => {
        handlers.onBlur?.();
        setPop(false);
      }}
    >
      <i />
      {prefix}
      {id}
      {meta.date && <span>{meta.date}</span>}
      {pop && (
        <span className="cite-pop" role="tooltip">
          <span className="cp-head">
            <i style={{ background: KIND_HEX[meta.kind] }} />
            <b>{id}</b>
            <span>{KIND_LABEL[meta.kind] || "Memory"} · {meta.date || "unknown date"}</span>
          </span>
          {meta.title && <span className="cp-title">{meta.title}</span>}
          <span className="cp-text">{snippet || "Source text was not recalled for this memory."}</span>
          <span className="cp-hint">what the agent read · recalled from Hindsight</span>
        </span>
      )}
    </span>
  );
}

function CopyBtn({ text, label = "Copy" }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="icon-btn"
      title={label}
      aria-label={label}
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        });
      }}
    >
      {done ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

function toMarkdown(diag) {
  const r = diag.result;
  const lines = [
    `# Incident diagnosis`,
    ``,
    `_Generated by Incident Memory Agent on ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC. Memory: ${diag.memory_on ? "on" : "off"}._`,
    ``,
    `## Error`,
    "```",
    diag.error,
    "```",
    ``,
    `## Grounding`,
    r.used_memories.length
      ? r.used_memories.map((m) => `- ${m.memory_id} (${m.kind}, ${m.date})`).join("\n")
      : diag.memory_on ? "No relevant past incident found." : "Memory was off: general answer.",
    ``,
    `## Likely cause (${r.confidence} confidence)`,
    r.likely_cause,
    ``,
    `## Fix plan`,
    ...r.fix_steps.map(
      (s, i) => `${i + 1}. ${s.step} _(${s.source === "memory" ? `from ${s.memory_id}` : "general advice"})_${s.risky ? `\n   - ⚠️ Risky: ${s.warning || "check and back up first"}` : ""}`
    ),
    ``,
    `## Do not repeat (failed before)`,
    r.failed_before.length ? r.failed_before.map((f) => `- ~~${f.attempt}~~ (${f.memory_id}, ${f.date})`).join("\n") : "- none recorded",
    ``,
    `## General advice (not from memory)`,
    r.general_advice.length ? r.general_advice.map((a) => `- ${a}`).join("\n") : "- none",
    ``,
    `> ${r.caveat}`,
    ``,
  ];
  return lines.join("\n");
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------ Memory panel ------------------------------ */

function Stat({ kind, n }) {
  const v = useCountUp(n);
  return (
    <div className="stat" style={{ "--kc": KIND_HEX[kind] }}>
      <b>{v}</b>
      <span>{n === 1 ? KIND_LABEL[kind] : KIND_PLURAL[kind]}</span>
    </div>
  );
}

function MemoryPanel({ memoryOn, setMemoryOn, status, memories, recalled, used, phase, fresh, learned, loadSamples, sampleMsg, sampleBusy, onExplore, blocked, sphereBlock, focus, setFocus }) {
  const counts = { incident: 0, feedback: 0, teaching: 0 };
  memories.forEach((m) => counts[m.kind] !== undefined && counts[m.kind]++);

  let caption;
  if (sphereBlock) caption = sphereBlock.title;
  else if (!memoryOn) caption = "Memory switched off";
  else if (phase === "recalling") caption = `Scanning ${memories.length} memories…`;
  else if (phase === "thinking") caption = `${recalled.length} recalled · the model is reading them`;
  else if (phase === "done") caption = `${recalled.length} recalled · ${used.length} used in the answer`;
  else caption = `${memories.length} memories · newer ones orbit closer to the core`;

  return (
    <aside className="memory-panel" aria-label="Memory">
      <div className="mp-head">
        <div>
          <span className="eyebrow">Agent memory</span>
          <div className="mp-title">
            Hindsight · <code>{status?.bank || "incidents"}</code>
          </div>
        </div>
        <button className={`switch ${memoryOn ? "on" : ""}`} role="switch" aria-checked={memoryOn} aria-label="Use memory" onClick={() => setMemoryOn(!memoryOn)}>
          <span className="switch-knob" />
          <span className="switch-text">{memoryOn ? "ON" : "OFF"}</span>
        </button>
      </div>

      <MemorySphere
        memories={memories}
        recalled={recalled}
        used={used}
        phase={phase}
        memoryOn={memoryOn}
        fresh={fresh}
        onSelect={onExplore}
        focus={focus}
        onFocus={setFocus}
        blocked={sphereBlock}
      />

      <div className="mp-caption" aria-live="polite">
        <span className={`live ${memoryOn && !sphereBlock ? "on" : ""}`} />
        {caption}
      </div>

      <div className="stats">
        {["incident", "feedback", "teaching"].map((k) => (
          <Stat key={k} kind={k} n={counts[k]} />
        ))}
      </div>

      <div className="mp-actions">
        <button className="btn btn-outline" onClick={loadSamples} disabled={sampleBusy || blocked}>
          {sampleBusy ? <Loader2 size={15} className="spin" /> : <DatabaseZap size={15} />}
          {sampleBusy ? "Writing…" : "Load samples"}
        </button>
        <button className="btn btn-outline" onClick={() => onExplore(null)} disabled={!memories.length}>
          <Telescope size={15} /> Explore
        </button>
      </div>
      {sampleMsg && <Notice kind={sampleMsg.kind}>{sampleMsg.text}</Notice>}

      {learned.length > 0 && (
        <div className="learned">
          <span className="eyebrow">Learned this session</span>
          {[...learned].reverse().map((l) => (
            <div key={l.text} className="learned-item" style={{ "--kc": KIND_HEX[l.kind] }}>
              <i />
              {l.text}
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}

/* ------------------------------ Drawers ------------------------------ */

function Drawer({ open, onClose, label, children, wide }) {
  const ref = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement;
    const k = (e) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", k);
    setTimeout(() => ref.current?.querySelector("input, textarea, button")?.focus(), 30);
    return () => {
      window.removeEventListener("keydown", k);
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="drawer-wrap" onClick={onClose}>
      <aside ref={ref} className={`drawer ${wide ? "wide" : ""}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </aside>
    </div>
  );
}

function Explorer({ open, focus, memories, onClose, onChanged, blocked, askReset }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [confirm, setConfirm] = useState(null); // memory id or "reset"
  const [working, setWorking] = useState(null);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    if (open) {
      setQ(focus ? focus.memory_id : "");
      setKind("all");
      setMsg(null);
      setConfirm(askReset ? "reset" : null);
    }
  }, [open, focus, askReset]);
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(null), askReset && confirm === "reset" ? 15000 : 4000);
    return () => clearTimeout(t);
  }, [confirm, askReset]);

  async function forget(id) {
    if (confirm !== id) return setConfirm(id);
    setWorking(id);
    setMsg(null);
    try {
      await api.forget(id);
      setMsg({ kind: "success", text: `${id} forgotten. The agent will not recall it again.` });
      onChanged({ forgot: id });
    } catch (e) {
      setMsg({ kind: "error", text: e.message });
    } finally {
      setWorking(null);
      setConfirm(null);
    }
  }

  async function reset() {
    if (confirm !== "reset") return setConfirm("reset");
    setWorking("reset");
    setMsg(null);
    try {
      const r = await api.reset();
      setMsg({
        kind: "success",
        text: `Demo reset. Forgot ${r.removed.length} feedback and lesson ${r.removed.length === 1 ? "memory" : "memories"}${r.restored_incidents ? `, restored ${r.restored_incidents} incidents` : ""}. ${r.incidents} incidents in memory.`,
      });
      onChanged({ reset: true });
    } catch (e) {
      setMsg({ kind: "error", text: e.message });
    } finally {
      setWorking(null);
      setConfirm(null);
    }
  }

  const ql = q.toLowerCase();
  const list = memories
    .filter((m) => kind === "all" || m.kind === kind)
    .filter((m) => !ql || `${m.memory_id} ${m.title} ${m.topic} ${m.date}`.toLowerCase().includes(ql))
    .slice()
    .reverse();
  return (
    <Drawer open={open} onClose={onClose} label="Memory explorer">
      <div className="drawer-head">
        <div>
          <span className="eyebrow">Memory explorer</span>
          <h3>Everything the agent remembers</h3>
        </div>
        <button className="icon-btn lg" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>
      <label className="search">
        <Search size={15} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by ID, title, topic or date" aria-label="Search memories" />
      </label>
      <div className="filters" role="group" aria-label="Filter by kind">
        {["all", "incident", "feedback", "teaching"].map((k) => (
          <button key={k} className={`filter ${kind === k ? "on" : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)} style={{ "--kc": KIND_HEX[k] || "#eef2ec" }}>
            {KIND_PLURAL[k]}
            <span>{k === "all" ? memories.length : memories.filter((m) => m.kind === k).length}</span>
          </button>
        ))}
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="drawer-list">
        {list.length === 0 && <p className="muted">No memories match.</p>}
        {list.map((m, i) => (
          <div key={m.memory_id} className={`mem-row ${focus?.memory_id === m.memory_id ? "focus" : ""}`} style={{ "--kc": KIND_HEX[m.kind], animationDelay: `${Math.min(i, 12) * 25}ms` }}>
            <i />
            <div className="mem-row-body">
              <div className="mem-row-top">
                <b>{m.memory_id}</b>
                <span>{KIND_LABEL[m.kind] || "Memory"}</span>
                <span>{m.date}</span>
              </div>
              <div className="mem-row-title">{m.title || "Untitled memory"}</div>
              {m.kind === "incident" && <div className="mem-row-topic">{m.topic}</div>}
              {m.result && <div className="mem-row-topic">result: {m.result}</div>}
            </div>
            <button
              className={`forget ${confirm === m.memory_id ? "armed" : ""}`}
              onClick={() => forget(m.memory_id)}
              disabled={!!working || blocked}
              aria-label={confirm === m.memory_id ? `Confirm: forget ${m.memory_id}` : `Forget ${m.memory_id}`}
            >
              {working === m.memory_id ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />}
              <span>{confirm === m.memory_id ? "Confirm" : "Forget"}</span>
            </button>
          </div>
        ))}
      </div>
      <div className="drawer-foot">
        <div>
          <b>Reset the demo</b>
          <span>Forgets every feedback and lesson. Keeps the 15 sample incidents (and restores any that were forgotten).</span>
        </div>
        <button className={`btn btn-outline sm ${confirm === "reset" ? "danger" : ""}`} onClick={reset} disabled={!!working || blocked}>
          {working === "reset" ? <Loader2 size={13} className="spin" /> : <RotateCcw size={13} />}
          {confirm === "reset" ? "Click again to confirm" : "Reset demo"}
        </button>
      </div>
    </Drawer>
  );
}

function TeachDrawer({ open, onClose, form, setForm, saving, msg, onSubmit, blocked }) {
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <Drawer open={open} onClose={onClose} label="Teach the agent" wide>
      <div className="drawer-head">
        <div>
          <span className="eyebrow">Teach the agent</span>
          <h3>
            Write a lesson <em>into memory.</em>
          </h3>
        </div>
        <button className="icon-btn lg" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>
      <p className="teach-lede">Solved something the agent didn't know? Tell it once. It will use the lesson in future answers and never suggest what you list as failed.</p>
      <form
        className="teach-fields"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <label className="field">
          <span>Problem or error</span>
          <input value={form.problem} onChange={set("problem")} placeholder="Redis connection refused after node upgrade" />
        </label>
        <label className="field ok">
          <span>
            <CircleCheck size={13} /> What worked
          </span>
          <textarea rows={3} value={form.worked} onChange={set("worked")} placeholder="Pointed REDIS_HOST at the service DNS name" />
        </label>
        <label className="field bad">
          <span>
            <CircleX size={13} /> What failed
          </span>
          <textarea rows={3} value={form.failed} onChange={set("failed")} placeholder="Restarting the pods (stale IP came back)" />
        </label>
        <div className="teach-actions">
          <button className="btn btn-primary" type="submit" disabled={saving || blocked}>
            {saving ? <Loader2 size={15} className="spin" /> : <ArrowUpRight size={15} />}
            {saving ? "Committing…" : "Commit to memory"}
          </button>
        </div>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      </form>
    </Drawer>
  );
}

/* ------------------------------ Command palette (Ctrl+K) ------------------------------ */

function Palette({ open, onClose, commands, memories, onOpenMemory }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef(null);
  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);
  const ql = q.trim().toLowerCase();
  const items = useMemo(() => {
    const cmds = commands.filter((c) => !c.hidden && (!ql || `${c.label} ${c.keywords || ""}`.toLowerCase().includes(ql)));
    const mems = ql
      ? memories
          .filter((m) => `${m.memory_id} ${m.title} ${m.topic}`.toLowerCase().includes(ql))
          .slice(-6)
          .reverse()
          .map((m) => ({ id: `mem-${m.memory_id}`, label: `${m.memory_id} · ${m.title || KIND_LABEL[m.kind]}`, group: "Memories", kind: m.kind, run: () => onOpenMemory(m) }))
      : [];
    return [...cmds, ...mems];
  }, [commands, memories, ql, onOpenMemory]);
  useEffect(() => setSel(0), [ql]);
  useEffect(() => {
    listRef.current?.querySelector(".pal-item.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  if (!open) return null;

  const run = (item) => {
    if (!item || item.disabled) return;
    onClose();
    setTimeout(item.run, 10);
  };
  const onKey = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(items.length - 1, s + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(items[sel]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };
  let lastGroup = null;
  return (
    <div className="pal-wrap" onClick={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()}>
        <label className="pal-input">
          <Command size={16} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder="Run a command or search memory…"
            role="combobox"
            aria-expanded="true"
            aria-controls="pal-list"
            aria-activedescendant={items[sel] ? `pal-${items[sel].id}` : undefined}
          />
          <kbd>Esc</kbd>
        </label>
        <div className="pal-list" id="pal-list" role="listbox" ref={listRef}>
          {items.length === 0 && <p className="muted pal-empty">Nothing matches “{q}”.</p>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            const Icon = it.icon;
            return (
              <div key={it.id}>
                {head && <div className="pal-group">{head}</div>}
                <div
                  id={`pal-${it.id}`}
                  role="option"
                  aria-selected={i === sel}
                  aria-disabled={!!it.disabled}
                  className={`pal-item ${i === sel ? "sel" : ""} ${it.disabled ? "off" : ""}`}
                  onMouseMove={() => setSel(i)}
                  onClick={() => run(it)}
                >
                  {Icon ? <Icon size={15} /> : <i className="pal-dot" style={{ background: KIND_HEX[it.kind] }} />}
                  <span>{it.label}</span>
                  {it.hint && <kbd>{it.hint}</kbd>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="pal-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>↵</kbd> run</span>
          <span><kbd>Ctrl</kbd><kbd>K</kbd> toggle</span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ Live progress ------------------------------ */

function stagesFor(mode, memoryOn) {
  if (mode === "compare")
    return [
      { key: "recall", label: "Recalling similar incidents from Hindsight" },
      { key: "off", label: "Agent without memory is answering" },
      { key: "on", label: "Agent with memory is answering" },
    ];
  return [
    { key: "recall", label: memoryOn ? "Recalling similar incidents from Hindsight" : "Memory off · skipping recall" },
    { key: "think", label: "Reasoning about the most likely fix" },
    { key: "write", label: "Writing the answer" },
    { key: "verify", label: "Checking every citation against what was recalled" },
  ];
}

function LiveRun({ run }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 200);
    return () => clearInterval(id);
  }, []);
  const now = performance.now();
  const secs = (a, b) => `${((b ?? now) - a) / 1000 < 10 ? (((b ?? now) - a) / 1000).toFixed(1) : Math.round(((b ?? now) - a) / 1000)}s`;
  return (
    <section className="working" aria-live="polite" aria-label="Progress">
      <div className="w-head">
        <span className="eyebrow">
          <span className="blink" /> {run.mode === "compare" ? "Comparing two agents" : "Diagnosing"} · live
        </span>
        <span className="mono tiny muted">{secs(run.startedAt)}</span>
      </div>
      {run.stages.map((s) => (
        <div key={s.key} className={`w-step ${s.state}`}>
          <span className="w-icon">{s.state === "done" ? <Check size={12} /> : s.state === "now" ? <Loader2 size={12} className="spin" /> : null}</span>
          <span className="w-label">{s.label}</span>
          {s.detail && <span className="w-detail">{s.detail}</span>}
          <span className="w-time">{s.t0 ? secs(s.t0, s.t1) : ""}</span>
        </div>
      ))}
      {run.memories && run.memories.length > 0 && (
        <div className="w-recalled">
          {run.memories.map((m, i) => (
            <span key={m.memory_id} className="w-chip" style={{ "--kc": KIND_HEX[m.kind], animationDelay: `${i * 70}ms` }}>
              <i />
              {m.memory_id}
            </span>
          ))}
        </div>
      )}
      <div className="scanline" />
    </section>
  );
}

/* ------------------------------ Answer ------------------------------ */

function Grounding({ diag }) {
  const res = diag.result;
  if (!diag.memory_on)
    return (
      <div className="grounding g-off">
        <span className="g-tag">General knowledge</span>
        <p>Memory was off. This answer is <b>not</b> based on your team's past incidents.</p>
      </div>
    );
  if (!res.relevant_memory_found)
    return (
      <div className="grounding g-none">
        <span className="g-tag">No match in memory</span>
        <p>No relevant past incident found, so this is a general answer. Nothing was made up.</p>
      </div>
    );
  return (
    <div className="grounding g-memory">
      <div className="g-row">
        <span className="g-tag">
          <Sparkles size={13} /> Grounded in {res.used_memories.length} {res.used_memories.length === 1 ? "memory" : "memories"}
        </span>
        <div className="g-cites">
          {res.used_memories.map((m) => (
            <Cite key={m.memory_id} id={m.memory_id} />
          ))}
        </div>
      </div>
      <p>{res.memory_summary}</p>
      <span className="g-hint">Hover a citation to read what the agent recalled.</span>
    </div>
  );
}

function Step({ s, i, result, setResult, locked }) {
  const { lit, handlers } = useLink(s.memory_id);
  return (
    <li className={`${s.source === "memory" ? "from-memory" : "from-general"} ${lit ? "lit" : ""} ${result ? `r-${result}` : ""}`} style={{ animationDelay: `${150 + i * 80}ms` }} {...handlers}>
      <span className="num">{String(i + 1).padStart(2, "0")}</span>
      <div className="step">
        <p>{s.step}</p>
        <div className="step-tags">
          {s.source === "memory" ? <Cite id={s.memory_id} prefix="↳ from " /> : <span className="tag tag-gen">general advice</span>}
          {s.risky && (
            <span className="tag tag-risk">
              <ShieldAlert size={11} /> risky
            </span>
          )}
          <CopyBtn text={s.step} label="Copy step" />
        </div>
        {s.risky && (
          <div className="risk">
            <TriangleAlert size={14} />
            <span>{s.warning || "This can affect a running system. Check and back up first."}</span>
          </div>
        )}
      </div>
      <div className="rb-toggle" role="group" aria-label={`Result of step ${i + 1}`}>
        <button className={`rb rb-yes ${result === "worked" ? "on" : ""}`} aria-pressed={result === "worked"} disabled={locked} onClick={() => setResult(i, result === "worked" ? null : "worked")} title="This step worked">
          <Check size={14} />
        </button>
        <button className={`rb rb-no ${result === "failed" ? "on" : ""}`} aria-pressed={result === "failed"} disabled={locked} onClick={() => setResult(i, result === "failed" ? null : "failed")} title="This step did not work">
          <X size={14} />
        </button>
      </div>
    </li>
  );
}

function FailedItem({ f, i }) {
  const { lit, handlers } = useLink(f.memory_id);
  return (
    <li className={lit ? "lit" : ""} style={{ animationDelay: `${300 + i * 90}ms` }} {...handlers}>
      <s>{f.attempt}</s>
      <span className="dont-cite">
        failed · <Cite id={f.memory_id} />
      </span>
    </li>
  );
}

/* Runbook: mark each step as it goes. Results are written to memory once. */
function RunbookSave({ diag, results, setAll, saved, setSaved, onSaved }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const n = diag.result.fix_steps.length;
  const marked = Object.values(results).filter(Boolean);
  const w = marked.filter((r) => r === "worked").length;
  const f = marked.length - w;

  async function save(override) {
    setSaving(true);
    setError(null);
    try {
      const steps = override
        ? diag.result.fix_steps.map((_, i) => ({ index: i, result: override }))
        : Object.entries(results)
            .filter(([, r]) => r)
            .map(([i, r]) => ({ index: Number(i), result: r }));
      if (override) setAll(override);
      const r = await api.feedback(diag.id, n ? { steps } : { worked: override === "worked" });
      const ww = steps.filter((s) => s.result === "worked").length;
      const text = `${r.memory_id} · ${ww} worked, ${steps.length - ww} failed`;
      setSaved({ id: r.memory_id, text });
      if (!r.already_saved) onSaved({ kind: "feedback", text });
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  if (saved)
    return (
      <div className="feedback saved">
        <div className="fb-done">
          <span className="fb-check">
            <Check size={14} />
          </span>
          <div>
            <b>Written to memory as {saved.id}</b>
            <span>Watch it appear in the sphere. Next time the agent will prefer the steps that worked and avoid the ones that failed.</span>
          </div>
        </div>
      </div>
    );
  return (
    <div className="feedback">
      <div className="fb-q">
        <b>How did it go?</b>
        <span>
          {marked.length ? `${marked.length} of ${n} steps marked · ${w} worked, ${f} failed` : "Mark each step ✓ or ✗ as you run it, or answer for the whole plan."}
        </span>
        <div className="rb-meter" aria-hidden="true">
          <span className="m-yes" style={{ width: `${n ? (w / n) * 100 : 0}%` }} />
          <span className="m-no" style={{ width: `${n ? (f / n) * 100 : 0}%` }} />
        </div>
      </div>
      <div className="fb-actions">
        {marked.length > 0 ? (
          <button className="btn btn-primary" disabled={saving} onClick={() => save(null)}>
            {saving ? <Loader2 size={15} className="spin" /> : <BookMarked size={15} />} Save {marked.length} {marked.length === 1 ? "result" : "results"} to memory
          </button>
        ) : (
          <>
            <button className="btn btn-yes" disabled={saving} onClick={() => save("worked")}>
              {saving ? <Loader2 size={15} className="spin" /> : <CircleCheck size={15} />} All worked
            </button>
            <button className="btn btn-no" disabled={saving} onClick={() => save("failed")}>
              {saving ? <Loader2 size={15} className="spin" /> : <CircleX size={15} />} Didn't work
            </button>
          </>
        )}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  );
}

function Evidence({ diag }) {
  const [open, setOpen] = useState(false);
  const used = new Set(diag.result.used_memories.map((m) => m.memory_id));
  const n = diag.memories.length;
  return (
    <div className={`evidence ${open ? "open" : ""}`}>
      <button className="ev-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <BookMarked size={15} />
        <span>Recalled memories</span>
        <span className="ev-count">{diag.memory_on ? n : "off"}</span>
        <span className="ev-hint">exactly what the agent read</span>
        <ChevronDown size={17} className="chev" />
      </button>
      {open && (
        <div className="ev-body">
          {!diag.memory_on && <p className="muted">Memory was off, so nothing was recalled.</p>}
          {diag.memory_on && n === 0 && <p className="muted">Recall returned nothing. Load the sample incidents first.</p>}
          {diag.memories.map((m, i) => (
            <EvidenceItem key={m.memory_id} m={m} i={i} used={used.has(m.memory_id)} />
          ))}
        </div>
      )}
    </div>
  );
}

function EvidenceItem({ m, i, used }) {
  const { lit, handlers } = useLink(m.memory_id);
  return (
    <article className={`ev-item ${used ? "is-used" : ""} ${lit ? "lit" : ""}`} style={{ "--kc": KIND_HEX[m.kind], animationDelay: `${i * 50}ms` }} {...handlers} tabIndex={0}>
      <header>
        <i />
        <b>{m.memory_id}</b>
        <span>
          {KIND_LABEL[m.kind] || "Memory"} · {m.date}
        </span>
        <em>{used ? "used in answer" : "recalled, not used"}</em>
      </header>
      {m.title && <h4>{m.title}</h4>}
      <ul>
        {m.facts.slice(0, 4).map((f, j) => (
          <li key={j}>{f.split(" | ")[0]}</li>
        ))}
      </ul>
    </article>
  );
}

function Brief({ diag, onLearned }) {
  const res = diag.result;
  const conf = { low: 1, medium: 2, high: 3 }[res.confidence] || 1;
  const [results, setResults] = useState({});
  const [saved, setSaved] = useState(null);
  const setResult = (i, r) => setResults((x) => ({ ...x, [i]: r }));
  const setAll = (r) => setResults(Object.fromEntries(res.fix_steps.map((_, i) => [i, r])));
  return (
    <section className="brief" aria-label="Diagnosis">
      <div className="brief-toolbar">
        <span className="eyebrow">Diagnosis</span>
        <div className="brief-tools">
          <button className="btn btn-ghost sm" onClick={() => navigator.clipboard?.writeText(toMarkdown(diag))}>
            <Copy size={13} /> Copy report
          </button>
          <button className="btn btn-ghost sm" onClick={() => download(`incident-report-${diag.id.slice(0, 6)}.md`, toMarkdown(diag))}>
            <Download size={13} /> Export .md
          </button>
        </div>
      </div>

      <Grounding diag={diag} />

      <Tilt className="cause-block" max={3}>
        <div className="cause-meta">
          <span className="eyebrow">Likely cause</span>
          <span className={`confidence c${conf}`}>
            <i />
            <i />
            <i />
            {res.confidence} confidence
          </span>
        </div>
        <h2 className="cause">{res.likely_cause}</h2>
      </Tilt>

      <div className="brief-grid">
        <div className="card plan">
          <div className="card-head">
            <span className="eyebrow">Runbook</span>
            <span className="legend-inline">
              <span className="li-mem">from memory</span>
              <span className="li-gen">general</span>
            </span>
          </div>
          {res.fix_steps.length === 0 && <p className="muted">No specific steps suggested.</p>}
          <ol>
            {res.fix_steps.map((s, i) => (
              <Step key={i} s={s} i={i} result={results[i]} setResult={setResult} locked={!!saved} />
            ))}
          </ol>
        </div>

        <div className="side-col">
          <Tilt className="card dont" max={3}>
            <div className="card-head">
              <span className="eyebrow">Don't repeat these</span>
              <span className="dont-n">{res.failed_before.length}</span>
            </div>
            {res.failed_before.length > 0 ? (
              <ul>
                {res.failed_before.map((f, i) => (
                  <FailedItem key={i} f={f} i={i} />
                ))}
              </ul>
            ) : (
              <p className="muted">{diag.memory_on ? "No failed attempts recorded for this problem." : "Unknown while memory is off."}</p>
            )}
          </Tilt>

          {res.general_advice.length > 0 && (
            <Tilt className="card general" max={3}>
              <div className="card-head">
                <span className="eyebrow">General knowledge</span>
                <span className="muted tiny">not from memory</span>
              </div>
              <ul>
                {res.general_advice.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </Tilt>
          )}
        </div>
      </div>

      <p className="caveat">
        <CircleAlert size={13} /> {res.caveat}
      </p>

      <RunbookSave diag={diag} results={results} setAll={setAll} saved={saved} setSaved={setSaved} onSaved={onLearned} />
      <Evidence diag={diag} />
    </section>
  );
}

/* ------------------------------ Compare ------------------------------ */

const STOP = new Set(
  "this that with from into have been were they them then than your their there when what which while only also more most some such each every after before again same does dont didnt check ensure make sure using used use the and for are but not can".split(" ")
);
const ACTIONS = [
  [/^(increas|rais|bump|higher|boost|doubl|extend|grow)/, "ACT_raise"],
  [/^(restart|reboot|bounc|recycl|redeploy|rollout)/, "ACT_restart"],
  [/^(kill|terminat|pg_terminate)/, "ACT_kill"],
  [/^(disabl|turn_off|verify=false|skip)/, "ACT_disable"],
];
// Same thing, different spelling: map to one word before comparing.
const ALIASES = [
  [/\bpostgresql\b|\bpsql\b|\bpg\b/g, "postgres"],
  [/\bk8s\b/g, "kubernetes"],
  [/max[\s-]+connections/g, "max_connections"],
  [/max[\s-]+old[\s-]+space[\s-]+size/g, "max_old_space_size"],
  [/\bnode\.?js\b/g, "node"],
  [/\bcerts?\b/g, "certificate"],
];
const words = (t) => {
  let s = t.toLowerCase();
  for (const [re, to] of ALIASES) s = s.replace(re, to);
  const out = new Set();
  for (let w of s.match(/[a-z0-9_=]+/g) || []) {
    const act = ACTIONS.find(([re]) => re.test(w));
    if (act) out.add(act[1]);
    if (w.length > 5 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1); // connections → connection
    if (w.length >= 4 && !STOP.has(w)) out.add(w);
  }
  return out;
};

/* Does a step look like a fix that memory says already failed? */
function matchFailed(step, failed) {
  const sw = words(step);
  let best = null;
  for (const f of failed) {
    const fw = words(f.attempt);
    const shared = [...sw].filter((w) => fw.has(w));
    const action = shared.some((w) => w.startsWith("ACT_"));
    const subject = shared.some((w) => !w.startsWith("ACT_") && (w.includes("_") || w.length >= 7));
    if (((action && subject) || shared.length >= 4) && (!best || shared.length > best.n)) best = { f, n: shared.length };
  }
  return best ? best.f : null;
}

function CompareSide({ title, diag, accent, failed = [] }) {
  const r = diag.result;
  return (
    <div className={`cmp-side ${accent ? "accent" : ""}`}>
      <div className="cmp-title">
        <span className={`cmp-dot ${accent ? "on" : ""}`} />
        {title}
      </div>
      <div className="cmp-cause">{r.likely_cause}</div>
      <div className="cmp-label">First steps</div>
      <ol className="cmp-steps">
        {r.fix_steps.slice(0, 3).map((s, i) => {
          const hit = failed.length ? matchFailed(s.step, failed) : null;
          return (
            <li key={i} className={hit ? "repeat" : ""}>
              {s.step}
              {s.source === "memory" ? <Cite id={s.memory_id} prefix="↳ " /> : <span className="tag tag-gen">general</span>}
              {hit && <span className="tag tag-risk">already failed · {hit.memory_id}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Compare({ pair, onLearned }) {
  const [off, on] = pair;
  const failed = on.result.failed_before;
  const repeatsOff = off.result.fix_steps.filter((s) => matchFailed(s.step, failed)).length;
  const repeatsOn = on.result.fix_steps.filter((s) => matchFailed(s.step, failed)).length;
  const metrics = [
    { k: "Past incidents cited", a: off.result.used_memories.length, b: on.result.used_memories.length },
    { k: "Suggests a fix that already failed", a: repeatsOff, b: repeatsOn, lowerBetter: true },
    { k: "Failed fixes flagged", a: off.result.failed_before.length, b: on.result.failed_before.length },
  ];
  return (
    <section className="compare">
      <div className="section-title">
        <span className="eyebrow">Same error, two agents</span>
        <h3>
          Without memory <em>vs</em> with memory
        </h3>
      </div>
      <div className="cmp-metrics">
        {metrics.map((m) => (
          <div key={m.k} className={`cmp-metric ${m.lowerBetter ? "lower" : ""}`}>
            <span>{m.k}</span>
            <div>
              <b className="a">{m.a}</b>
              <ArrowRight size={14} />
              <b className="b">{m.b}</b>
            </div>
          </div>
        ))}
      </div>
      <div className="cmp-grid">
        <CompareSide title="Without memory" diag={off} failed={failed} />
        <CompareSide title="With memory" diag={on} accent />
      </div>
      <p className="tiny muted cmp-note">The full answer with memory is shown below. Mark its steps to teach the agent.</p>
      <Brief key={on.id} diag={on} onLearned={onLearned} />
    </section>
  );
}

function HowItWorks() {
  const items = [
    { n: "01", t: "Recall", d: "Finds how your team handled the same failure before." },
    { n: "02", t: "Reason", d: "Suggests a fix with sources, and skips fixes that already failed." },
    { n: "03", t: "Learn", d: "Each step you mark ✓ or ✗ becomes a new memory." },
  ];
  return (
    <div className="how">
      {items.map((i, k) => (
        <Tilt key={i.n} className="how-item" max={6}>
          <span className="how-n">{i.n}</span>
          <b>{i.t}</b>
          <p>{i.d}</p>
          {k < 2 && (
            <span className="how-arrow">
              <ArrowRight size={14} />
            </span>
          )}
        </Tilt>
      ))}
    </div>
  );
}

/* ------------------------------ Echo's narration ------------------------------ */

const TIPS = [
  (n) => `Hi, I'm Echo. I remember ${n} things about your incidents. Paste an error and I'll check if we've seen it before.`,
  () => "Try Compare: the same error answered by me without memory, then with memory.",
  () => "Click a star in the globe to pin a memory. Scroll over it to zoom, double-click to reset.",
  () => "Press Ctrl+K to search my memory or run any command.",
  () => "New here? Press Play demo and I'll walk you through everything.",
];
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function narrate({ demo, sphereBlock, run, event, diagError, pinned, memoriesCount, teachOpen, diag, pair, memoryOn, tip }) {
  if (demo) return { mood: "happy", text: demo.text };
  if (sphereBlock)
    return {
      mood: "alert",
      text: sphereBlock.title === "Keys missing" ? `I can't reach my memory or my brain yet. ${sphereBlock.text}` : "I can't reach the server. Start it (uvicorn backend.main:app --port 8000) and reload.",
    };
  if (run) {
    const now = run.stages.find((s) => s.state === "now")?.key || run.stages[0].key;
    const mems = run.memories || [];
    if (run.mode === "compare")
      return {
        recall: { mood: "scanning", text: `Searching ${plural(memoriesCount, "memory", "memories")} once, for both versions of me…` },
        off: { mood: "thinking", text: "First I answer as if I had amnesia: no memory at all. Watch what I suggest." },
        on: { mood: "thinking", text: `Now the same error with my memory: ${plural(mems.length, "memory", "memories")} recalled. Watch the difference.` },
      }[now];
    if (now === "recall") return { mood: "scanning", text: run.memoryOn ? `Searching ${plural(memoriesCount, "memory", "memories")} for anything like this…` : "Memory is off, so I'll skip recall and answer from general knowledge." };
    if (now === "think")
      return {
        mood: "thinking",
        text: !run.memoryOn
          ? "Thinking from general knowledge only…"
          : mems.length
            ? `Found ${mems.length}: ${mems.slice(0, 3).map((m) => m.memory_id).join(", ")}${mems.length > 3 ? " and more" : ""}. Reading them now.`
            : "Nothing similar in memory. Thinking from general knowledge.",
      };
    if (now === "write") return { mood: "thinking", text: "Writing up a fix plan…" };
    return { mood: "thinking", text: "Double-checking every citation against what I recalled, so nothing is made up." };
  }
  if (event) return event;
  if (diagError) return { mood: "alert", text: diagError.text };
  if (pinned) {
    if (pinned.kind === "incident") return { mood: "idle", text: `${pinned.memory_id}: ${pinned.title}. ${pinned.repeat > 1 ? `This problem happened ${pinned.repeat} times; the orange lines connect them.` : "It only happened once."}` };
    return { mood: "idle", text: pinned.kind === "teaching" ? `${pinned.memory_id} is a lesson you taught me: ${pinned.title}.` : `${pinned.memory_id} is feedback you gave me. ${pinned.title}.` };
  }
  if (teachOpen) return { mood: "listening", text: "I'm listening. Tell me the problem, what worked and what failed. I'll never suggest the failed part again." };
  if (pair) {
    const [off, on] = pair;
    const failed = on.result.failed_before;
    const rep = off.result.fix_steps.filter((s) => matchFailed(s.step, failed)).length;
    return {
      mood: "happy",
      text: `${rep ? `Without memory I'd have suggested ${plural(rep, "fix", "fixes")} that already failed. ` : ""}With memory I cited ${plural(on.result.used_memories.length, "past memory", "past memories")} and flagged ${plural(failed.length, "failed fix", "failed fixes")}. That's the difference memory makes.`,
    };
  }
  if (diag) {
    const r = diag.result;
    if (!diag.memory_on) return { mood: "idle", text: "That was general advice only: memory was off. Turn it on to see what your team learned before." };
    if (!r.relevant_memory_found) return { mood: "idle", text: "I've never seen this one, so that's general advice. If you fix it, teach me and I'll remember." };
    return {
      mood: "happy",
      text: `Grounded in ${plural(r.used_memories.length, "memory", "memories")}${r.failed_before.length ? `, and I steered around ${plural(r.failed_before.length, "fix", "fixes")} that failed before` : ""}. Mark each step ✓ or ✗ as you try it, so I learn.`,
    };
  }
  if (!memoryOn) return { mood: "idle", text: "Memory is off. I'll answer from general knowledge only, like any chatbot would." };
  if (!memoriesCount) return { mood: "idle", text: "My memory is empty. Click Load samples to give me a past." };
  return { mood: "idle", text: TIPS[tip % TIPS.length](memoriesCount) };
}

/* ------------------------------ App ------------------------------ */

export default function App() {
  const [memoryOn, setMemoryOn] = useState(true);
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState(null);
  const [memories, setMemories] = useState([]);
  const [fresh, setFresh] = useState(new Set());
  const known = useRef(null);
  const forgotten = useRef(new Set());
  const [errorText, setErrorText] = useState("");
  const [run, setRun] = useState(null); // live progress while the server works
  const [diag, setDiag] = useState(null);
  const [pair, setPair] = useState(null);
  const [diagError, setDiagError] = useState(null);
  const [learned, setLearned] = useState([]);
  const [explore, setExplore] = useState({ open: false, focus: null, reset: false });
  const [focus, setFocus] = useState(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [teach, setTeach] = useState({ open: false, form: { problem: "", worked: "", failed: "" }, saving: false, msg: null });
  const [sample, setSample] = useState({ busy: false, msg: null });
  const [demo, setDemo] = useState(null);
  const [echoEvent, setEchoEvent] = useState(null);
  const [tip, setTip] = useState(0);
  const say = useCallback((text, mood = "happy", ms = 7000) => {
    const id = Math.random();
    setEchoEvent({ text, mood, id });
    setTimeout(() => setEchoEvent((e) => (e && e.id === id ? null : e)), ms);
  }, []);
  useEffect(() => {
    const id = setInterval(() => setTip((t) => t + 1), 14000);
    return () => clearInterval(id);
  }, []);
  const demoToken = useRef(null);
  const inputRef = useRef(null);
  const resultRef = useRef(null);

  const refreshMemories = useCallback(() => {
    return api
      .memories()
      .then(({ memories: list }) => {
        const ids = list.map((m) => m.memory_id);
        if (known.current) {
          const added = ids.filter((id) => !known.current.has(id));
          if (added.length) {
            setFresh(new Set(added));
            setTimeout(() => setFresh(new Set()), 5000);
          }
        }
        known.current = new Set(ids);
        setMemories(list.filter((m) => !forgotten.current.has(m.memory_id)));
        return list;
      })
      .catch(() => null);
  }, []);

  const refreshStatus = useCallback(() => {
    api
      .status()
      .then((s) => {
        setStatus(s);
        setStatusError(null);
      })
      .catch((e) => setStatusError(e.message));
  }, []);

  useEffect(() => {
    refreshStatus();
    refreshMemories();
  }, [refreshStatus, refreshMemories]);

  // Hindsight can take a moment to list a new document, so look a few times.
  const afterWrite = useCallback(() => {
    refreshMemories();
    setTimeout(refreshMemories, 2500);
    setTimeout(refreshMemories, 6000);
  }, [refreshMemories]);

  const onLearned = useCallback(
    (item) => {
      setLearned((l) => (l.some((x) => x.text === item.text) ? l : [...l, item]));
      say(item.kind === "teaching" ? `New lesson saved as ${item.text.split(" ")[0]}. Watch the blue star appear. I'll use it from now on.` : `Saved ${item.text}. Next time I'll prefer what worked and avoid what failed.`);
      afterWrite();
    },
    [afterWrite, say]
  );

  const missing = status?.missing || [];
  const blocked = missing.length > 0 || !!statusError;
  const shown = pair ? pair[1] : diag;
  const busy = !!run;

  // What the sphere shows: live recall while running, the final answer afterwards.
  const sphereOn = run ? run.memoryOn : pair ? true : memoryOn;
  const recalled = run ? (run.memories || []).map((m) => m.memory_id) : shown?.memory_on ? shown.memories.map((m) => m.memory_id) : [];
  const used = !run && shown?.memory_on ? shown.result.used_memories.map((m) => m.memory_id) : [];
  const phase = run ? (run.memoryOn && !run.memories ? "recalling" : "thinking") : shown ? "done" : "idle";
  const sphereBlock = statusError
    ? { title: "Server offline", text: "Start the server, then reload this page." }
    : missing.length
      ? { title: "Keys missing", text: `Add ${missing.join(", ")} to .env and restart the server.` }
      : null;

  const fx = useMemo(() => {
    const sources = {};
    const mems = run?.memories || shown?.memories || [];
    mems.forEach((m) => (sources[m.memory_id] = m));
    const index = {};
    memories.forEach((m) => (index[m.memory_id] = m));
    return { focus, setFocus, sources, index };
  }, [focus, run, shown, memories]);

  useEffect(() => {
    if (shown && resultRef.current) resultRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [shown]);

  /* ---- live run bookkeeping ---- */
  const advance = (key, patch = {}) =>
    setRun((r) => {
      if (!r) return r;
      const t = performance.now();
      const idx = r.stages.findIndex((s) => s.key === key);
      const stages = r.stages.map((s, i) => {
        if (i < idx && s.state !== "done") return { ...s, state: "done", t0: s.t0 || t, t1: t };
        if (i === idx) return { ...s, state: patch.state || (s.state === "done" ? "done" : "now"), t0: s.t0 || t, detail: patch.detail ?? s.detail, t1: patch.state === "done" ? t : s.t1 };
        return s;
      });
      return { ...r, stages, ...(patch.run || {}) };
    });

  function startRun(mode, on) {
    setFocus(null);
    setDiag(null);
    setPair(null);
    setDiagError(null);
    setRun({ mode, memoryOn: on, startedAt: performance.now(), memories: null, stages: stagesFor(mode, on).map((s) => ({ ...s, state: "wait" })) });
  }

  function check(text) {
    setDiagError(null);
    if (!text.trim()) {
      setDiagError({ kind: "warning", text: "Paste an error message first." });
      return false;
    }
    return true;
  }

  async function runDiagnose(text = errorText, on = memoryOn) {
    if (!check(text) || busy || blocked) return null;
    startRun("single", on);
    let result = null;
    try {
      await api.diagnoseStream(text, on, (ev) => {
        if (ev.stage === "recalling") advance("recall");
        else if (ev.stage === "recalled")
          advance("recall", { state: "done", detail: `${ev.memories.length} ${ev.memories.length === 1 ? "memory" : "memories"} found`, run: { memories: ev.memories } }), advance("think");
        else if (ev.stage === "skipped_recall") advance("recall", { state: "done", detail: "skipped" }), advance("think");
        else if (ev.stage === "thinking") advance("think", { detail: `${ev.steps} reasoning steps` });
        else if (ev.stage === "writing") advance("write");
        else if (ev.stage === "verifying") advance("verify");
        else if (ev.stage === "answer") result = ev.diagnosis;
      });
      if (!result) throw new Error("The server finished without an answer. Please try again.");
      setDiag(result);
    } catch (e) {
      setDiagError({ kind: "error", text: e.message });
    } finally {
      setRun(null);
    }
    return result;
  }

  async function runCompare(text = errorText) {
    if (!check(text) || busy || blocked) return null;
    startRun("compare", true);
    const got = {};
    const label = { thinking: (n) => `thinking · ${n} steps`, writing: () => "writing", verifying: () => "checking citations" };
    try {
      await api.compareStream(text, (ev) => {
        if (ev.stage === "recalling") advance("recall");
        else if (ev.stage === "recalled")
          advance("recall", { state: "done", detail: `${ev.memories.length} found`, run: { memories: ev.memories } }), advance("off");
        else if (ev.side && label[ev.stage]) advance(ev.side, { detail: label[ev.stage](ev.steps) });
        else if (ev.stage === "answer") {
          got[ev.side] = ev.diagnosis;
          advance(ev.side, { state: "done", detail: `${ev.diagnosis.result.used_memories.length} cited` });
        }
      });
      if (!got.off || !got.on) throw new Error("The server finished without both answers. Please try again.");
      setPair([got.off, got.on]);
    } catch (e) {
      setDiagError({ kind: "error", text: e.message });
    } finally {
      setRun(null);
    }
    return got.on ? [got.off, got.on] : null;
  }

  async function loadSamples() {
    setSample({ busy: true, msg: null });
    try {
      const r = await api.loadSamples();
      say(r.saved ? `${r.saved} incidents written to my memory. Now I have a past!` : "I already remember all 15 sample incidents. Nothing new to add.");
      setSample({
        busy: false,
        msg: r.saved ? { kind: "success", text: `${r.saved} incidents written to memory.` } : { kind: "info", text: `All ${r.already} sample incidents are already in memory. Nothing added.` },
      });
      afterWrite();
      return r;
    } catch (e) {
      setSample({ busy: false, msg: { kind: "error", text: e.message } });
      return null;
    }
  }

  async function submitTeach(form = teach.form) {
    if (!form.problem.trim()) return setTeach((t) => ({ ...t, msg: { kind: "warning", text: "Describe the problem first." } }));
    if (!form.worked.trim() && !form.failed.trim()) return setTeach((t) => ({ ...t, msg: { kind: "warning", text: "Add what worked, what failed, or both." } }));
    setTeach((t) => ({ ...t, saving: true, msg: null }));
    try {
      const r = await api.teach(form.problem, form.worked, form.failed);
      setTeach((t) => ({ ...t, saving: false, form: { problem: "", worked: "", failed: "" }, msg: { kind: "success", text: `Committed to memory as ${r.memory_id}. Watch the new star appear in the sphere.` } }));
      onLearned({ kind: "teaching", text: `${r.memory_id} · new lesson` });
      return r;
    } catch (e) {
      setTeach((t) => ({ ...t, saving: false, msg: { kind: "error", text: e.message } }));
      return null;
    }
  }

  function clearAnswer() {
    setDiag(null);
    setPair(null);
    setDiagError(null);
    setFocus(null);
    setTimeout(() => inputRef.current?.focus(), 20);
  }

  /* ---- guided demo ---- */
  async function playDemo() {
    if (busy || blocked || demo) return;
    const token = { stop: false };
    demoToken.current = token;
    const N = 7;
    const say = (i, text) => {
      if (token.stop) throw new Error("stopped");
      setDemo({ i, n: N, text });
    };
    const wait = async (ms) => {
      await sleep(ms);
      if (token.stop) throw new Error("stopped");
    };
    const typeInto = async (setter, text) => {
      for (let k = 1; k <= text.length; k += Math.max(1, Math.round(text.length / 40))) {
        setter(text.slice(0, k));
        await wait(18);
      }
      setter(text);
    };
    try {
      setTeach((t) => ({ ...t, open: false }));
      setExplore({ open: false, focus: null, reset: false });
      say(0, "This agent fixes errors by remembering how your team fixed them before. Let's prove memory makes a difference.");
      await wait(4200);
      const list = await refreshMemories();
      if ((list || []).filter((m) => m.kind === "incident").length < 15) {
        say(1, "First, give it a past: writing 15 sample incidents into Hindsight memory.");
        await loadSamples();
        await wait(2500);
      } else {
        say(1, `Its memory already holds ${list.length} memories: incidents, feedback and lessons. Each star in the sphere is one.`);
        await wait(4200);
      }
      setMemoryOn(true);
      say(2, "Same Postgres error, two agents: one without memory, one with. Watch the sphere light up the incidents it recalls.");
      await typeInto(setErrorText, EXAMPLES[0].text);
      await wait(600);
      const p = await runCompare(EXAMPLES[0].text);
      if (!p) throw new Error("stopped");
      say(3, "Without memory it suggests fixes your team already tried and saw fail. With memory it cites real incidents and flags those failed fixes.");
      await wait(9000);
      say(4, "Now teach it something it doesn't know: a lesson about a Node build that ran out of memory.");
      setTeach((t) => ({ ...t, open: true, msg: null, form: { problem: "", worked: "", failed: "" } }));
      await wait(800);
      for (const k of ["problem", "worked", "failed"]) {
        await typeInto((v) => setTeach((t) => ({ ...t, form: { ...t.form, [k]: v } })), DEMO_LESSON[k]);
        await wait(250);
      }
      await wait(700);
      await submitTeach(DEMO_LESSON);
      await wait(2600);
      setTeach((t) => ({ ...t, open: false }));
      say(5, "Ask about that Node error. The new lesson is now part of memory, so the agent should use it and avoid the fix that failed.");
      await typeInto(setErrorText, EXAMPLES[1].text);
      await wait(500);
      await runDiagnose(EXAMPLES[1].text, true);
      say(6, "Hover any citation to read exactly what was recalled. Mark steps ✓ or ✗ and that becomes memory too. Press Ctrl+K any time.");
      await wait(9000);
    } catch {
      /* stopped */
    } finally {
      if (demoToken.current === token) setDemo(null);
    }
  }
  const stopDemo = () => {
    if (demoToken.current) demoToken.current.stop = true;
    setDemo(null);
  };

  /* ---- keyboard ---- */
  const latest = useRef({});
  latest.current = { runDiagnose, busy, blocked };
  useEffect(() => {
    const k = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  function onKey(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !busy && !blocked) runDiagnose();
  }

  const commands = [
    { id: "diag", group: "Actions", icon: Sparkles, label: "Diagnose the current error", hint: "Ctrl ↵", disabled: busy || blocked || !errorText.trim(), run: () => runDiagnose() },
    { id: "cmp", group: "Actions", icon: Columns2, label: "Compare: without memory vs with memory", disabled: busy || blocked || !errorText.trim(), run: () => runCompare() },
    { id: "mem", group: "Actions", icon: Power, label: memoryOn ? "Turn memory off" : "Turn memory on", keywords: "toggle switch", run: () => { setPair(null); setMemoryOn(!memoryOn); } },
    { id: "teach", group: "Actions", icon: GraduationCap, label: "Teach the agent a lesson", keywords: "lesson write", run: () => setTeach((t) => ({ ...t, open: true, msg: null })) },
    { id: "demo", group: "Actions", icon: Play, label: "Play the guided demo", disabled: busy || blocked, run: playDemo },
    { id: "explore", group: "Memory", icon: Telescope, label: "Explore memory", keywords: "browse list search", run: () => setExplore({ open: true, focus: null, reset: false }) },
    { id: "load", group: "Memory", icon: DatabaseZap, label: "Load the 15 sample incidents", disabled: blocked, run: loadSamples },
    { id: "reset", group: "Memory", icon: RotateCcw, label: "Reset demo memory…", keywords: "forget clear delete", disabled: blocked, run: () => setExplore({ open: true, focus: null, reset: true }) },
    ...EXAMPLES.map((ex, i) => ({ id: `ex${i}`, group: "Examples", icon: ArrowRight, label: `Use example: ${ex.label}`, run: () => { setErrorText(ex.text); inputRef.current?.focus(); } })),
    ...(shown
      ? [
          { id: "copy", group: "Answer", icon: Copy, label: "Copy report as Markdown", run: () => navigator.clipboard?.writeText(toMarkdown(shown)) },
          { id: "export", group: "Answer", icon: Download, label: "Export report (.md)", run: () => download(`incident-report-${shown.id.slice(0, 6)}.md`, toMarkdown(shown)) },
          { id: "clear", group: "Answer", icon: X, label: "Clear the answer and start over", run: clearAnswer },
        ]
      : []),
  ];

  const focused = !!(run || shown);
  const pinnedMem = focus?.src === "pin" || focus?.src === "keyboard" ? memories.find((m) => m.memory_id === focus.id) : null;
  const echo = narrate({
    demo,
    sphereBlock,
    run,
    event: echoEvent,
    diagError,
    pinned: pinnedMem && { ...pinnedMem, repeat: memories.filter((m) => m.kind === "incident" && m.topic === pinnedMem.topic).length },
    memoriesCount: memories.length,
    teachOpen: teach.open,
    diag,
    pair,
    memoryOn,
    tip,
  });

  return (
    <Fx.Provider value={fx}>
      <div className={`app ${focused ? "is-focused" : ""}`}>
        <div className="bg-grid" aria-hidden="true" />
        <div className="bg-orb o1" aria-hidden="true" />
        <div className="bg-orb o2" aria-hidden="true" />
        <div className="grain" aria-hidden="true" />
        <a href="#composer" className="skip">Skip to the error input</a>

        <header className="topbar">
          <button className="wordmark" onClick={clearAnswer} aria-label="recall: start over">
            <span className="wm-mark">
              <i />
              <i />
              <i />
            </span>
            <span className="wm-name">recall</span>
            <span className="wm-sep" />
            <span className="wm-sub">Incident Memory Agent</span>
          </button>
          <div className="top-actions">
            <button className="btn btn-ghost sm" onClick={playDemo} disabled={busy || blocked || !!demo}>
              <Play size={13} /> <span>Play demo</span>
            </button>
            <button className="btn btn-ghost sm" onClick={() => setTeach((t) => ({ ...t, open: true, msg: null }))}>
              <GraduationCap size={14} /> <span>Teach</span>
            </button>
            <button className="kbar" onClick={() => setPaletteOpen(true)} aria-label="Open command palette (Ctrl+K)">
              <Search size={13} />
              <span>Search or run…</span>
              <kbd>Ctrl K</kbd>
            </button>
          </div>
          <div className="top-status">
            <span className={`pill ${statusError || missing.length ? "bad" : "good"}`}>
              <i /> {statusError ? "Server offline" : missing.length ? "Keys missing" : "Hindsight connected"}
            </span>
            <span className="pill mono">{status?.model || "openai/gpt-oss-120b"}</span>
          </div>
        </header>

        <div className="shell">
          <main className="flow">
            <section className="hero" aria-hidden={focused}>
              <div className="hero-inner">
              <span className="eyebrow">
                <span className="blink" /> Incident response that remembers
              </span>
              <h1>
                Every outage,
                <br />
                <em>remembered.</em>
              </h1>
              <p>Paste an error. The agent recalls how your team handled it before, backs its fix with sources, and steers clear of fixes that already failed.</p>
              </div>
            </section>

            {statusError && <Notice kind="error">{statusError}</Notice>}
            {missing.length > 0 && (
              <Notice kind="error">
                Missing settings on the server: <b>{missing.join(", ")}</b>. Copy <code>.env.example</code> to <code>.env</code>, fill in the values, and restart the server.
              </Notice>
            )}

            <div className={`composer ${busy ? "busy" : ""}`} id="composer">
              <div className="composer-top">
                <span className="term-dots">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="mono tiny muted">~/incidents/new.log</span>
                <span className={`mode ${memoryOn ? "on" : ""}`}>{memoryOn ? "memory on" : "memory off"}</span>
                {shown && !busy && (
                  <button className="btn btn-ghost sm new-btn" onClick={clearAnswer}>
                    <X size={12} /> New
                  </button>
                )}
              </div>
              <div className="composer-input">
                <span className="prompt">›</span>
                <textarea
                  ref={inputRef}
                  aria-label="Error message or log"
                  rows={focused ? 2 : 3}
                  value={errorText}
                  onChange={(e) => setErrorText(e.target.value)}
                  onKeyDown={onKey}
                  placeholder="Paste an error or stack trace…"
                  spellCheck={false}
                />
              </div>
              <div className="composer-bottom">
                <div className="examples">
                  {EXAMPLES.map((ex) => (
                    <button key={ex.label} className="example" onClick={() => setErrorText(ex.text)} title={ex.text}>
                      {ex.label}
                    </button>
                  ))}
                </div>
                <div className="go">
                  <button className="btn btn-ghost" onClick={() => runCompare()} disabled={busy || blocked} title="Run the same error with and without memory">
                    {run?.mode === "compare" ? <Loader2 size={15} className="spin" /> : <Columns2 size={15} />}
                    Compare
                  </button>
                  <button className="btn btn-primary btn-go" onClick={() => runDiagnose()} disabled={busy || blocked}>
                    {run?.mode === "single" ? <Loader2 size={16} className="spin" /> : null}
                    {run?.mode === "single" ? "Diagnosing" : "Diagnose"}
                    {run?.mode !== "single" && <kbd>Ctrl ↵</kbd>}
                  </button>
                </div>
              </div>
            </div>
            {diagError && <Notice kind={diagError.kind}>{diagError.text}</Notice>}

            <div ref={resultRef} className="result-anchor" />
            {run && <LiveRun run={run} />}
            {!run && pair && <Compare pair={pair} onLearned={onLearned} />}
            {!run && !pair && diag && <Brief key={diag.id} diag={diag} onLearned={onLearned} />}
            {!run && !shown && <HowItWorks />}

            <Insights memories={memories} diag={shown} />

            <footer className="foot">
              <span>Suggestions, not guarantees. Always check before you run a command in production.</span>
              <span className="mono">Hindsight × Groq</span>
            </footer>
          </main>

          <MemoryPanel
            memoryOn={sphereOn}
            setMemoryOn={(v) => {
              setPair(null);
              setMemoryOn(v);
            }}
            status={status}
            memories={memories}
            recalled={recalled}
            used={used}
            phase={phase}
            fresh={fresh}
            learned={learned}
            loadSamples={loadSamples}
            sampleMsg={sample.msg}
            sampleBusy={sample.busy}
            onExplore={(m) => setExplore({ open: true, focus: m, reset: false })}
            blocked={blocked}
            sphereBlock={sphereBlock}
            focus={focus}
            setFocus={setFocus}
          />
        </div>

        <Explorer
          open={explore.open}
          focus={explore.focus}
          askReset={explore.reset}
          memories={memories}
          blocked={blocked}
          onClose={() => setExplore({ open: false, focus: null, reset: false })}
          onChanged={(c) => {
            if (c.forgot) say(`Forgotten. I won't bring up ${c.forgot} again.`, "idle");
            if (c.reset) say("Fresh start: I forgot all feedback and lessons, and kept the 15 incidents.", "idle");
            if (c.reset) {
              setLearned([]);
              forgotten.current.clear();
            }
            if (c.forgot) {
              // Hindsight can list a deleted document for a few seconds; hide it right away.
              forgotten.current.add(c.forgot);
              setMemories((ms) => ms.filter((m) => m.memory_id !== c.forgot));
            }
            refreshStatus();
            afterWrite();
          }}
        />
        <TeachDrawer
          open={teach.open}
          onClose={() => setTeach((t) => ({ ...t, open: false }))}
          form={teach.form}
          setForm={(form) => setTeach((t) => ({ ...t, form }))}
          saving={teach.saving}
          msg={teach.msg}
          onSubmit={() => submitTeach()}
          blocked={blocked}
        />
        <Palette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          commands={commands}
          memories={memories}
          onOpenMemory={(m) => setExplore({ open: true, focus: m, reset: false })}
        />
        <Robot {...echo} demo={demo} onStopDemo={stopDemo} />
      </div>
    </Fx.Provider>
  );
}
