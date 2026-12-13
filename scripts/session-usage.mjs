#!/usr/bin/env node
// Sums token usage and delegations from Claude Code session transcripts, for the replay eval
// (specs/_eval/replay.md) and the tokens column of specs/_metrics.md.
//
// Usage, from the project root:
//   node scripts/session-usage.mjs                  # latest session of this project
//   node scripts/session-usage.mjs --latest 3       # the 3 latest sessions, summed
//   node scripts/session-usage.mjs --since 2026-11-23  # every session of this project active since that date
//   node scripts/session-usage.mjs <file.jsonl>...  # specific transcripts
//   add --json for machine-readable output
//
// Transcripts live in ~/.claude/projects/<project path with non-alphanumerics as "-">/<session>.jsonl.
// Subagent transcripts are included when Claude Code stores them beside the session
// (<session>/subagents/*.jsonl) or inline as sidechain entries. Read-only: it never writes.
//
// Active time: the main transcripts' timestamps, summing only gaps up to 15 minutes, so a session left
// open overnight or a feature spread over weeks counts the time someone or something was working.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const json = args.includes("--json");
let latest = 0;
let since = null;
const files = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--json") continue;
  if (a === "--latest") { latest = Number(args[i + 1]) || 1; i++; continue; }
  if (a === "--since") {
    since = Date.parse(args[i + 1]);
    if (Number.isNaN(since)) { console.error("--since needs a date, e.g. 2026-11-23"); process.exit(1); }
    i++; continue;
  }
  if (a.startsWith("--")) { console.error(`Unknown option ${a}`); process.exit(1); }
  files.push(path.resolve(a));
}

if (!files.length) {
  const dir = path.join(os.homedir(), ".claude", "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-"));
  if (!fs.existsSync(dir)) { console.error(`No transcripts found in ${dir}`); process.exit(1); }
  const sessions = fs.readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => path.join(dir, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  const picked = since != null ? sessions.filter((f) => fs.statSync(f).mtimeMs >= since) : sessions.slice(0, latest || 1);
  if (!picked.length) { console.error("No sessions match."); process.exit(1); }
  files.push(...picked);
}

// Expand each session with its stored subagent transcripts, if any.
const sources = [];
for (const f of files) {
  sources.push({ file: f, label: "main" });
  const sub = path.join(f.replace(/\.jsonl$/, ""), "subagents");
  if (fs.existsSync(sub)) {
    for (const s of fs.readdirSync(sub).filter((x) => x.endsWith(".jsonl"))) {
      sources.push({ file: path.join(sub, s), label: "subagent" });
    }
  }
}

const zero = () => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, turns: 0 });
const add = (t, u) => {
  t.input += u.input_tokens || 0;
  t.cacheWrite += u.cache_creation_input_tokens || 0;
  t.cacheRead += u.cache_read_input_tokens || 0;
  t.output += u.output_tokens || 0;
  t.turns += 1;
};
const total = zero();
const byModel = {};
const byAgent = {};
const tools = {};
const delegations = {};
let first = null, last = null;
const IDLE_GAP_MS = 15 * 60 * 1000;
let activeMs = 0;

for (const src of sources) {
  // Streamed entries repeat a message id: usage is taken from the last one, content blocks from all of them.
  const messages = new Map();
  let agentType = null;
  const stamps = [];
  for (const line of fs.readFileSync(src.file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    agentType ||= d.agentType || d.subagent_type || null;
    if (d.timestamp && src.label === "main") { const ms = Date.parse(d.timestamp); if (!Number.isNaN(ms)) stamps.push(ms); }
    if (d.timestamp) {
      if (!first || d.timestamp < first) first = d.timestamp;
      if (!last || d.timestamp > last) last = d.timestamp;
    }
    const m = d.message;
    if (d.type !== "assistant" || !m?.usage) continue;
    const key = m.id || `${src.file}:${messages.size}`;
    const entry = messages.get(key) || { blocks: new Map(), sidechain: !!d.isSidechain };
    entry.usage = m.usage;
    entry.model = m.model;
    for (const c of m.content || []) if (c?.type === "tool_use") entry.blocks.set(c.id || `${key}:${entry.blocks.size}`, c);
    messages.set(key, entry);
  }
  stamps.sort((a, b) => a - b);
  for (let k = 1; k < stamps.length; k++) { const gap = stamps[k] - stamps[k - 1]; if (gap <= IDLE_GAP_MS) activeMs += gap; }
  const label = src.label === "main" ? "main" : agentType || path.basename(src.file, ".jsonl");
  for (const { usage, model, blocks, sidechain } of messages.values()) {
    const who = sidechain && label === "main" ? "subagent (inline)" : label;
    add(total, usage);
    add((byModel[model || "unknown"] ||= zero()), usage);
    add((byAgent[who] ||= zero()), usage);
    for (const c of blocks.values()) {
      tools[c.name] = (tools[c.name] || 0) + 1;
      if (c.name === "Agent" || c.name === "Task") {
        const t = c.input?.subagent_type || "general-purpose";
        delegations[t] = (delegations[t] || 0) + 1;
      }
    }
  }
}

const inputAll = (t) => t.input + t.cacheWrite + t.cacheRead;
const result = {
  sessions: files.map((f) => path.basename(f)),
  span: { first, last },
  activeHours: Math.round((activeMs / 3600000) * 10) / 10,
  total: { ...total, inputAll: inputAll(total) },
  byModel, byAgent, delegations, tools,
};

if (json) { console.log(JSON.stringify(result, null, 2)); process.exit(0); }

const n = (x) => x.toLocaleString("en-US");
const row = (name, t) => `  ${name.padEnd(26)} in ${n(inputAll(t)).padStart(12)} (cache read ${n(t.cacheRead)})   out ${n(t.output).padStart(9)}   turns ${t.turns}`;
console.log(`Sessions: ${result.sessions.join(", ")}`);
console.log(`Span: ${first ?? "?"} -> ${last ?? "?"}`);
console.log(`Active: ${result.activeHours} h (gaps over 15 min left out)`);
console.log(row("TOTAL", total));
console.log("By model:");
for (const [k, v] of Object.entries(byModel)) console.log(row(k, v));
console.log("By agent:");
for (const [k, v] of Object.entries(byAgent)) console.log(row(k, v));
const d = Object.entries(delegations);
console.log(`Delegations: ${d.length ? d.map(([k, v]) => `${k} ${v}`).join(", ") : "none"}`);
console.log(`Tool calls: ${Object.entries(tools).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`);
