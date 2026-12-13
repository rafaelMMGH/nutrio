#!/usr/bin/env node
// Mechanical checks and deterministic next steps for spec-driven development (v3). No dependencies.
//
// Checks:
//   node scripts/spec-check.mjs <feature>                  document checks
//   node scripts/spec-check.mjs <feature> --spec-only      requirements only (Full: spec.md)
//   node scripts/spec-check.mjs <feature> --tests [--story USn]
//                                                          also: each REQ cited by a test
//   node scripts/spec-check.mjs --all                      every feature folder in specs/
// Next step (computed from the files on disk, so no model has to infer the state):
//   node scripts/spec-check.mjs next                       open features and their next step
//   node scripts/spec-check.mjs next <feature> [--json]    one feature
//
// Layouts:
//   Lite (v3): specs/<feature>/feature.md holds Request log, Specs, Decisions, Approach, Approvals and Tasks.
//   Full:      specs/<feature>/spec.md + decisions.md + plan.md + tasks.md.
// Specs without a "**Lane:**" header are pre-v2 (legacy): findings are reported as warnings only.
// Tests cite requirements as "<feature>/REQ-n" (also accepted: "<feature> REQ-n", or a plain "REQ-n" in a test
// file whose name contains the feature name).
// Exit code 1 when there are errors (checks) or when the feature is not found (next).

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const SPECS = join(ROOT, "specs");
const LIMITS = { lite: { reqs: 15, lines: 160 }, full: { reqs: 30, lines: 180 } };
const STATUSES = ["draft", "approved", "planned", "partial", "implemented"];
const OPEN = new Set(["draft", "approved", "planned", "partial"]);
const NON_FEATURE_DIRS = new Set(["bugs", "refactors"]);
const TEST_DIRS = ["tests", "src", "e2e", "__tests__"];
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "generated", "dist", "build", "worktrees"]);
const TASK_TAG = /\[(US\d+|setup|found|foundational|housekeeping)\]/i;
const HOW_HINTS = [
  [/```/, "code block"],
  [/\b(src|app|lib|components)\/[\w./-]+/, "file path"],
  [/\b(algorithm|formula|schema|endpoint|SQL|Prisma|useState|useEffect|component|localStorage|regex|jsonb?)\b/i, "implementation term"],
];

let testFilesCache;
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const positional = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--story");

if (positional[0] === "next") {
  process.exit(runNext(positional[1]));
}

const features = flag("--all") ? featureDirs() : positional;
if (!features.length) {
  console.error("Usage: node scripts/spec-check.mjs <feature> [--spec-only] [--tests [--story USn]] | --all | next [<feature>] [--json]");
  process.exit(2);
}
let totalErrors = 0;
for (const feature of features) totalErrors += reportCheck(feature);
process.exit(totalErrors ? 1 : 0);

// ---------------------------------------------------------------------------------------------- loading

function featureDirs() {
  if (!existsSync(SPECS)) return [];
  return readdirSync(SPECS).filter((d) => !d.startsWith("_") && !d.startsWith(".") && !NON_FEATURE_DIRS.has(d) && statSync(join(SPECS, d)).isDirectory());
}

/** Reads a feature folder into one model, whatever its layout. */
function loadFeature(feature) {
  const dir = join(SPECS, feature);
  const featurePath = join(dir, "feature.md");
  const specPath = join(dir, "spec.md");
  const layout = existsSync(featurePath) ? "feature" : existsSync(specPath) ? "spec" : null;
  if (!layout) return { feature, dir, layout: null };

  const mainPath = layout === "feature" ? featurePath : specPath;
  const text = readFileSync(mainPath, "utf8");
  const lines = text.split("\n");
  const lane = (text.match(/\*\*Lane:\*\*\s*(lite|full)\b/i)?.[1] ?? "").toLowerCase();
  const status = (text.match(/\*\*Status:\*\*\s*([a-z]+)/i)?.[1] ?? "").toLowerCase();
  const version = text.match(/\*\*Version:\*\*\s*([\d.]+)/)?.[1];

  // Requirements: only definitions under a story heading or a Non-functional / Edge cases section count.
  // In feature.md the Specs section holds the stories; other sections never define requirements.
  const reqs = new Map();
  const stories = new Map(); // USn -> { line }
  const duplicates = [];
  let story = null;
  let inDefs = false;
  let section = "";
  lines.forEach((line, i) => {
    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      section = h2[1].toLowerCase();
      story = null;
      inDefs = /non-functional|edge cases/.test(section);
      return;
    }
    const s = line.match(/^#{3,4}\s+(US\d+)\b/);
    if (s && (layout === "spec" || section.startsWith("specs"))) {
      story = s[1];
      stories.set(story, { line: i + 1 });
      inDefs = true;
      return;
    }
    if (/^#{3,4}\s+edge cases/i.test(line)) {
      story = null;
      inDefs = true;
      return;
    }
    const r = line.match(/^\s*[-*]\s+\*\*(REQ-\d+)/);
    if (r && inDefs) {
      if (reqs.has(r[1])) duplicates.push(`${i + 1} ${r[1]}`);
      reqs.set(r[1], { story, removed: /REMOVED|Superseded/i.test(line), line: i + 1 });
    }
  });

  let tasksText = null;
  let tasksFile = null;
  if (layout === "feature") {
    tasksText = sectionText(text, "Tasks");
    tasksFile = "feature.md#tasks";
  } else if (existsSync(join(dir, "tasks.md"))) {
    tasksText = readFileSync(join(dir, "tasks.md"), "utf8");
    tasksFile = "tasks.md";
  }
  const tasks = tasksText === null ? null : parseTasks(tasksText);

  return {
    feature, dir, layout, mainPath, text, lines, lane, status, version, reqs, stories, duplicates,
    tasksText, tasksFile, tasks,
    hasApproach: layout === "feature" ? sectionText(text, "Approach") !== null : false,
    approvalsText: layout === "feature" ? sectionText(text, "Approvals") : tasksText && sectionText(tasksText, "Approvals"),
    hasPlan: existsSync(join(dir, "plan.md")),
    hasDecisions: layout === "feature" ? sectionText(text, "Decisions") !== null : existsSync(join(dir, "decisions.md")),
  };
}

/** Body of a "## <name>" section, or null if absent. */
function sectionText(text, name) {
  const re = new RegExp(`^##\\s+${name}\\b.*$`, "im");
  const m = re.exec(text);
  if (!m) return null;
  const rest = text.slice(m.index + m[0].length);
  const next = rest.search(/^##\s/m);
  return next === -1 ? rest : rest.slice(0, next);
}

function parseTasks(text) {
  const out = [];
  const outlines = [];
  let phase = "";
  text.split("\n").forEach((line, i) => {
    if (/^##\s/.test(line)) phase = line;
    const t = line.match(/^\s*-\s*\[([ xX])\]\s*(T\d+[a-z]?)\b(.*)$/);
    if (t) {
      out.push({ id: t[2], done: t[1] !== " ", rest: t[3], line: i + 1, phase, tag: t[3].match(TASK_TAG)?.[1], reqs: [...t[3].matchAll(/REQ-\d+/g)].map((m) => m[0]) });
      return;
    }
    const o = line.match(/^\s*-\s*(US\d+)\b.*\boutline\b(.*)$/i);
    if (o) outlines.push({ story: o[1], reqs: [...line.matchAll(/REQ-\d+/g)].map((m) => m[0]), line: i + 1 });
  });
  return { list: out, outlines, cited: new Set([...text.matchAll(/REQ-\d+/g)].map((m) => m[0])) };
}

// ---------------------------------------------------------------------------------------------- checks

function checkFeature(f, { specOnly = flag("--spec-only"), tests = flag("--tests") } = {}) {
  const errors = [];
  const warns = [];
  const legacy = !f.lane;
  const active = [...f.reqs].filter(([, r]) => !r.removed);

  if (!STATUSES.includes(f.status)) errors.push(`status '${f.status || "?"}' is not one of ${STATUSES.join(", ")}`);
  if (f.version && !/^\d+\.\d+$/.test(f.version)) errors.push(`version ${f.version} must be MAJOR.MINOR (no patch level)`);
  if (f.layout === "feature" && f.lane === "full") errors.push("feature.md is the Lite layout; a Full feature uses spec.md + plan.md + tasks.md");
  if (f.layout === "spec" && f.lane === "lite") warns.push("Lite feature in the v2 layout (spec.md); new Lite features use feature.md");
  for (const d of f.duplicates) errors.push(`line ${d.split(" ")[0]}: duplicate ${d.split(" ")[1]}`);
  if (!active.length) errors.push("no requirements found (expected '- **REQ-n:**' lines under '### USn' headings)");

  const limit = LIMITS[f.lane];
  if (limit) {
    if (active.length > limit.reqs) (f.status === "implemented" ? warns : errors).push(`${active.length} requirements, ${f.lane} limit is ${limit.reqs}; split the feature`);
    if (f.lines.length > limit.lines) warns.push(`${f.lines.length} lines, ${f.lane} budget is about ${limit.lines}`);
  }

  if (f.layout === "feature") {
    const log = sectionText(f.text, "Request log");
    if (log === null || !/^\s*-\s*L1\b/m.test(log)) errors.push("feature.md needs a '## Request log' with the verbatim request as L1");
    if (!f.hasDecisions) errors.push("feature.md needs a '## Decisions' section");
  }

  // "How" hints in the requirements (warnings: the checker judges).
  const reqText = f.layout === "feature" ? sectionText(f.text, "Specs") ?? "" : f.text.replace(/^##\s+Change log[\s\S]*$/im, "");
  reqText.split("\n").forEach((line) => {
    if (line.startsWith(">")) return;
    for (const [re, label] of HOW_HINTS) {
      if (re.test(line)) {
        warns.push(`possible implementation detail in requirements (${label}): ${line.trim().slice(0, 80)}`);
        break;
      }
    }
  });

  // Tasks
  const needsTasks = ["planned", "partial", "implemented"].includes(f.status);
  if (!specOnly) {
    if (!f.tasks || !f.tasks.list.length) {
      if (needsTasks) errors.push(`no tasks (${f.layout === "feature" ? "feature.md '## Tasks'" : "tasks.md"})`);
    } else {
      const ids = new Set();
      const parallel = new Map();
      for (const t of f.tasks.list) {
        if (ids.has(t.id)) errors.push(`${f.tasksFile}: duplicate task ${t.id}`);
        ids.add(t.id);
        if (!t.tag) errors.push(`${f.tasksFile}: ${t.id} has no [USn], [setup], [found], [foundational] or [housekeeping] tag`);
        else if (/^US/i.test(t.tag) && !f.stories.has(t.tag.toUpperCase())) errors.push(`${f.tasksFile}: ${t.id} references ${t.tag}, which is not in the requirements`);
        if (t.tag && /^US/i.test(t.tag) && !t.reqs.length) warns.push(`${f.tasksFile}: ${t.id} cites no REQ`);
        if (/\[P\]/.test(t.rest)) {
          const file = t.rest.match(/\(([^()]+)\)\s*$/)?.[1]?.trim();
          if (!file) warns.push(`${f.tasksFile}: ${t.id} is [P] but names no file in (path)`);
          else {
            const map = parallel.get(t.phase) ?? new Map();
            for (const p of file.split(/,\s*/)) {
              if (map.has(p)) errors.push(`${f.tasksFile}: ${t.id} [P] touches ${p}, also touched by ${map.get(p)} in the same phase`);
              map.set(p, t.id);
            }
            parallel.set(t.phase, map);
          }
        }
      }
      for (const r of f.tasks.cited) if (!f.reqs.has(r)) errors.push(`${f.tasksFile}: cites ${r}, which is not in the requirements`);
      for (const [id, r] of active) if (!f.tasks.cited.has(id)) errors.push(`${f.tasksFile}: ${id} (${r.story ?? "no story"}) is not covered by any task or outline line`);
      if (f.approvalsText === null || f.approvalsText === undefined) errors.push(`missing '## Approvals' section (write 'none' if none)`);
      if (f.layout === "feature" && !f.hasApproach) errors.push("feature.md needs an '## Approach' section");
      if (f.lane === "full" && !f.hasPlan) errors.push("Full lane needs plan.md");
    }
  }

  // Tests cite requirements
  if (tests) {
    const onlyStory = opt("--story");
    const files = testFiles();
    for (const [id, r] of active) {
      if (onlyStory && r.story !== onlyStory) continue;
      const qualified = new RegExp(`${escapeRe(f.feature)}[/ ]${id}(?!\\d)`);
      const plain = new RegExp(`\\b${id}(?!\\d)`);
      if (!files.some((t) => qualified.test(t.text) || (t.name.includes(f.feature) && plain.test(t.text)))) {
        errors.push(`tests: ${f.feature}/${id} is not cited by any test (${r.story ?? "no story"})`);
      }
    }
  }

  if (legacy) {
    warns.unshift("pre-v2 spec (no '**Lane:**' header): findings shown as warnings; add the Lane line to enforce the rules");
    warns.push(...errors.splice(0).map((e) => `legacy: ${e}`));
  }
  return { errors, warns, reqCount: active.length };
}

function reportCheck(feature) {
  const f = loadFeature(feature);
  if (!f.layout) {
    if (flag("--all")) {
      console.log(`\n${feature}: WARN no feature.md or spec.md, skipped (not a spec-driven feature folder?)`);
      return 0;
    }
    console.log(`\n${feature}: ERROR no feature.md or spec.md in ${relative(ROOT, f.dir)}`);
    return 1;
  }
  const { errors, warns, reqCount } = checkFeature(f);
  const limit = LIMITS[f.lane]?.reqs ?? "?";
  console.log(`\n${feature}  [${f.layout === "feature" ? "feature.md" : "spec.md"}, lane: ${f.lane || "?"}, status: ${f.status || "?"}, requirements: ${reqCount}/${limit}]`);
  for (const e of errors) console.log(`  ERROR ${e}`);
  for (const w of warns) console.log(`  WARN  ${w}`);
  console.log(`  => ${errors.length} errors, ${warns.length} warnings`);
  return errors.length;
}

// ---------------------------------------------------------------------------------------------- next step

/** The next valid step for a feature, from its files only. */
function nextStep(f) {
  const step = (next, reason, extra = {}) => ({ feature: f.feature, layout: f.layout, lane: f.lane || "legacy", status: f.status || "?", next, reason, ...extra });
  if (!f.layout) return step("write-document", "no feature.md or spec.md yet");
  if (!f.lane) {
    const open = OPEN.has(f.status) ? "open pre-v2 feature (counts toward the WIP limit)" : "pre-v2 spec";
    return step("legacy", `${open}: add a '**Lane:**' line to manage it with v3, or treat it as read-only history`);
  }
  const { errors } = checkFeature(f, { specOnly: false, tests: false });
  const specErrors = checkFeature(f, { specOnly: true, tests: false }).errors;
  const tasks = f.tasks?.list ?? [];
  const pending = tasks.filter((t) => !t.done);
  const outlines = f.tasks?.outlines ?? [];

  if (f.status === "implemented") return step("done", "status is implemented");

  if (f.lane === "lite") {
    if (f.status === "draft") {
      if (specErrors.length) return step("fix-documents", `${specErrors.length} spec-check error(s) in the requirements`, { errors: specErrors });
      if (!tasks.length) return step("plan", "Specs written; Approach and Tasks are missing (orchestrator with plan-work, or deep-worker for a real design choice)");
      if (errors.length) return step("fix-documents", `${errors.length} spec-check error(s)`, { errors });
      return step("gate", "documents complete: show specs, approach, tasks and approvals for one yes, then set status planned");
    }
  } else {
    if (f.status === "draft") {
      if (errors.length) return step("fix-spec", `${errors.length} spec-check error(s)`, { errors });
      return step("gate-1", "spec complete: Gate 1 (checker judges the documents first only if a risk domain warrants a second reader)");
    }
    if (f.status === "approved") {
      if (!f.hasPlan || !tasks.length) return step("plan", "spec approved; plan.md and the first story's tasks are missing");
      if (errors.length) return step("fix-plan", `${errors.length} spec-check error(s)`, { errors });
      return step("gate-2", "plan complete: Gate 2");
    }
  }

  if (f.status === "planned" || f.status === "partial") {
    if (errors.length) return step("fix-documents", `${errors.length} spec-check error(s)`, { errors });
    if (pending.length) {
      const t = pending[0];
      const story = t.tag && /^US/i.test(t.tag) ? t.tag.toUpperCase() : null;
      return step("implement", `${pending.length} task(s) open`, { task: t.id, story, unit: pending.filter((p) => p.tag === t.tag).map((p) => p.id) });
    }
    if (f.lane === "full" && outlines.length) return step("detail-story", `next story still an outline line`, { story: outlines[0].story });
    return step("final-check", "all tasks done: full e2e once, review if due, then Gate 3");
  }
  return step("unknown", `status '${f.status}' has no rule`);
}

function runNext(feature) {
  const json = flag("--json");
  if (feature) {
    const f = loadFeature(feature);
    if (!f.layout && !existsSync(f.dir)) {
      console.error(`No feature folder specs/${feature}`);
      return 1;
    }
    const s = nextStep(f);
    console.log(json ? JSON.stringify(s, null, 2) : formatStep(s));
    return 0;
  }
  const open = featureDirs()
    .map(loadFeature)
    .filter((f) => f.layout && OPEN.has(f.status))
    .map(nextStep);
  if (json) console.log(JSON.stringify(open, null, 2));
  else if (!open.length) console.log("No open features.");
  else for (const s of open) console.log(formatStep(s));
  return 0;
}

function formatStep(s) {
  const extra = s.task ? ` (${s.task}${s.story ? ` ${s.story}` : ""}; unit: ${s.unit.join(", ")})` : s.story ? ` (${s.story})` : "";
  const errs = s.errors ? "\n    " + s.errors.slice(0, 5).join("\n    ") : "";
  return `${s.feature} [${s.lane}, ${s.status}] -> ${s.next}${extra}: ${s.reason}${errs}`;
}

// ---------------------------------------------------------------------------------------------- helpers

function testFiles() {
  if (testFilesCache) return testFilesCache;
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (SKIP_DIRS.has(name) || name.startsWith(".next")) continue;
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (TEST_FILE.test(name)) out.push({ path: p, name, text: readFileSync(p, "utf8") });
    }
  };
  for (const d of TEST_DIRS) if (existsSync(join(ROOT, d))) walk(join(ROOT, d));
  return (testFilesCache = out);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
