// Built from plugin/scripts/src by tools/build.mjs. Do not edit: edit the source and run npm run build.

// plugin/scripts/src/main.ts
import { realpathSync as realpathSync2 } from "node:fs";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// plugin/scripts/src/core/io.ts
var Exit = class extends Error {
  code;
  constructor(code, message = "") {
    super(message);
    this.code = code;
  }
};
function die(message, code = 2) {
  throw new Exit(code, message);
}
function reason(e) {
  return e instanceof Error ? e.message : String(e);
}

// plugin/scripts/src/core/files.ts
import {
  closeSync,
  existsSync as existsSync2,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { isAbsolute as isAbsolute2, join, resolve } from "node:path";
import { StringDecoder } from "node:string_decoder";

// plugin/scripts/src/core/lines.ts
function splitLines(text) {
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}
function unended(line2) {
  return line2.endsWith("\r") ? line2.slice(0, -1) : line2;
}
function unmark(line2) {
  return line2.startsWith("\uFEFF") ? line2.slice(1) : line2;
}
function linesOf(text) {
  return splitLines(text).map(unended);
}
function clean(line2) {
  return unended(unmark(line2));
}
function cleanLines(text) {
  return linesOf(text).map(unmark);
}

// plugin/scripts/src/core/paths.ts
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
function slashed(s) {
  return s.replace(/\\/g, "/");
}
function nativePath(p) {
  const path = slashed(p);
  if (process.platform !== "win32" || !path.startsWith("/")) return path;
  const drive = /^\/([a-zA-Z])\//.exec(path)?.[1];
  if (drive) return `${drive.toUpperCase()}:/${path.slice(3)}`;
  try {
    return execFileSync("cygpath", ["-m", path], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return path;
  }
}
function nativeDir(dir) {
  return dir === "" ? "." : nativePath(dir);
}
function canonical(path) {
  const resolved2 = (p) => {
    try {
      return slashed(realpathSync.native(p));
    } catch {
      const parent = dirname(p);
      return parent === p ? slashed(p) : `${resolved2(parent).replace(/\/$/, "")}/${basename(p)}`;
    }
  };
  const real = resolved2(nativePath(path));
  return process.platform === "win32" ? real.toLowerCase() : real;
}
function under(dir, path) {
  return dir === "." || path === dir || path.startsWith(`${dir}/`);
}
function realPath(path) {
  try {
    return slashed(realpathSync.native(nativePath(path)));
  } catch {
    return path;
  }
}
function below(dir, path) {
  if (path === dir) return "";
  if (path.startsWith(`${dir}/`)) return path.slice(dir.length + 1);
  if (!isAbsolute(nativePath(dir)) || !isAbsolute(nativePath(path))) return null;
  const target = canonical(dir);
  for (let p = path; ; p = slashed(dirname(p))) {
    if (canonical(p) === target) return path.slice(p.length).replace(/^\//, "");
    if (slashed(dirname(p)) === p) return null;
  }
}
function asOnDisk(dir, rel) {
  const same = (a, b) => a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();
  const parts = rel.split("/");
  let at = nativePath(dir);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? "";
    if (part === "." || part === "") continue;
    if (!existsSync(`${at}/${part}`)) break;
    let listed;
    try {
      listed = readdirSync(at);
    } catch {
      break;
    }
    const found = listed.includes(part) ? part : listed.find((name) => same(name, part)) ?? part;
    parts[i] = process.platform === "darwin" ? found.normalize("NFC") : found;
    at = `${at}/${found}`;
  }
  return parts.join("/");
}
function dirOf(path) {
  const i = path.lastIndexOf("/");
  if (i < 0) return ".";
  if (i === 0) return "/";
  return path.slice(0, i);
}
function baseName(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}
function isFileAt(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
function isDirAt(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
function scriptsDir() {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (basename(dir) !== "scripts" && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}
function pluginRoot() {
  return slashed(dirname(scriptsDir()));
}

// plugin/scripts/src/core/files.ts
function resolvePath(io, path) {
  const native = nativePath(path);
  return isAbsolute2(native) ? native : join(io.cwd, native);
}
function absolutePath(io, path) {
  return slashed(resolve(io.cwd, nativePath(path)));
}
function isFile(io, path) {
  return isFileAt(resolvePath(io, path));
}
function isDir(io, path) {
  return isDirAt(resolvePath(io, path));
}
function exists(io, path) {
  return existsSync2(resolvePath(io, path));
}
function readRawLines(io, path) {
  return splitLines(readFileSync(resolvePath(io, path), "utf8"));
}
function* linesOfFile(path, chunkSize = 1 << 20) {
  const fd = openSync(path, "r");
  try {
    const buffer = Buffer.alloc(chunkSize);
    const decoder = new StringDecoder("utf8");
    let first = true;
    const finish = (line2) => {
      const ended = unended(line2);
      if (!first) return ended;
      first = false;
      return unmark(ended);
    };
    let pending = [];
    for (let n = readSync(fd, buffer, 0, chunkSize, null); n > 0; n = readSync(fd, buffer, 0, chunkSize, null)) {
      const text = decoder.write(buffer.subarray(0, n));
      let start2 = 0;
      for (let end = text.indexOf("\n"); end !== -1; end = text.indexOf("\n", start2)) {
        pending.push(text.slice(start2, end));
        yield finish(pending.join(""));
        pending = [];
        start2 = end + 1;
      }
      if (start2 < text.length) pending.push(text.slice(start2));
    }
    pending.push(decoder.end());
    const last = pending.join("");
    if (last !== "") yield finish(last);
  } finally {
    closeSync(fd);
  }
}
function readLines(io, path) {
  return cleanLines(readFileSync(resolvePath(io, path), "utf8"));
}
function writeAtomic(target, text) {
  const tmp = `${target}.sdlc-tmp.${process.pid}`;
  try {
    writeFileSync(tmp, text);
    renameSync(tmp, target);
  } catch (e) {
    try {
      unlinkSync(tmp);
    } catch {
    }
    throw new Error(reason(e), { cause: e });
  }
}
function writeLines(io, path, lines) {
  const crlf = lines[0]?.endsWith("\r") ?? false;
  const ended = (line2) => crlf && !line2.endsWith("\r") ? `${line2}\r
` : `${line2}
`;
  try {
    writeAtomic(resolvePath(io, path), lines.map(ended).join(""));
  } catch (e) {
    die(`could not write ${path}: ${reason(e)}`);
  }
}
function fromRoot(io, path) {
  return below(io.repoRoot, path) || path;
}
function repoRelative(io, path, top) {
  const rel = below(io.repoRoot, absolutePath(io, path));
  if (top && rel === "") return ".";
  if (!rel) die(`${path} is outside the repository`);
  return rel;
}
function recordedPath(io, path) {
  return asOnDisk(io.repoRoot, repoRelative(io, path, true));
}

// plugin/scripts/src/core/lookup.ts
function own(table2, key) {
  return Object.hasOwn(table2, key) ? table2[key] : void 0;
}

// plugin/scripts/src/core/args.ts
function usageAsked(io, command, usage) {
  if (command === "") {
    io.out(usage);
    return 2;
  }
  if (command === "--help" || command === "-h") {
    io.out(usage);
    return 0;
  }
  return null;
}
function takeFlags(argv, values, flag, word) {
  const words = [...argv];
  for (let a = words.shift(); a !== void 0; a = words.shift()) {
    const what = own(values, a);
    if (what !== void 0) {
      const value = words.shift();
      if (value === void 0) die(`${a} needs a ${what}`);
      flag(a, value);
    } else if (a === "--help" || a === "-h") {
      return false;
    } else {
      word(a);
    }
  }
  return true;
}
function logFile(io, path) {
  if (isDir(io, path)) die("--log takes one file");
  return slashed(path);
}

// plugin/scripts/src/core/text.ts
var SEP = "\xB7";
var DASH = "\u2014";
function trim(s) {
  return s.replace(/^[ \t]+/, "").replace(/[ \t]+$/, "");
}
function bare(path) {
  return trim(path.replace(/`/g, ""));
}
function withArticle(word) {
  return (/^[aeiou]/.test(word) ? "an " : "a ") + word;
}
var FILLERS = /* @__PURE__ */ new Set(["", "-", "--", "\u2014", "\u2013", "...", "\u2026", "TBD", "tbd", "TODO", "todo", "N/A", "n/a"]);
function isFiller(value) {
  return FILLERS.has(value);
}
function isPlaceholder(value) {
  return isFiller(value) || value.startsWith("<");
}
function pad2(n) {
  return String(n).padStart(2, "0");
}
function firstChars(s, n) {
  const chars2 = Array.from(s);
  return chars2.length <= n ? s : chars2.slice(0, n).join("");
}

// plugin/scripts/src/core/fences.ts
function fenceMarker(text) {
  const m = /^[ \t]*(`{3,}|~{3,})/.exec(text);
  const run2 = m?.[1];
  if (!m || run2 === void 0) return null;
  return { run: run2, rest: trim(text.slice(m[0].length)) };
}
var Fences = class {
  open = null;
  /** What the line is to the fences; null when it is outside every block. */
  read(text, n) {
    const marker = fenceMarker(text);
    if (!this.open) {
      if (!marker) return null;
      this.open = { char: marker.run.charAt(0), len: marker.run.length, line: n };
      return "open";
    }
    const { char, len } = this.open;
    if (marker && marker.run.charAt(0) === char && marker.run.length >= len && marker.rest === "") {
      this.open = null;
      return "close";
    }
    return "inside";
  }
  /** Advances past the line, as `read` does; true when it is inside a fence or is one of its two marker lines. */
  consume(text, n) {
    return this.read(text, n) !== null;
  }
  /** The line the block still open was opened on; null when none is. Everything below it went unread. */
  get unclosedAt() {
    return this.open?.line ?? null;
  }
};

// plugin/scripts/src/core/checklist-line.ts
var FIELD = /^[ \t]+-[ \t]+[A-Za-z-]+:/;
function labelled(text) {
  const line2 = trim(text).replace(/^-[ \t]+/, "");
  const colon = line2.indexOf(":");
  return { name: line2.slice(0, colon), value: trim(line2.slice(colon + 1)) };
}
function secondPart(line2) {
  const p1 = line2.indexOf(SEP);
  if (p1 < 0) return "";
  const rest = line2.slice(p1 + SEP.length);
  const p2 = rest.indexOf(SEP);
  return trim(p2 >= 0 ? rest.slice(0, p2) : rest);
}

// plugin/scripts/src/core/checklist-log.ts
function isRunLogHeading(text) {
  return /^## Run Log[ \t]*$/.test(text);
}
function entryOrderProblem(label, number, inRunLog, lastEntry) {
  if (!inRunLog) return `${label} sits outside '## Run Log'`;
  if (number <= lastEntry) return `${label} is not above the entry before it - append, never insert`;
  return null;
}
var ENTRY = /^-[ \t]+\*\*RL([0-9]+)/;
var ATTEMPT = /^[ \t]*-[ \t]+\*\*(AT[0-9]+)\*\*/;
var ENTRY_LABEL = /^[ \t]+-[ \t]+[A-Za-z][A-Za-z ]*:/;
var ATTEMPT_LABELS = ["why", "result", "evidence", "ruled-out"];
function isRecordHeader(text) {
  return ENTRY.test(text) || ATTEMPT.test(text);
}
var LogRecords = class {
  log;
  at;
  inRunLog = false;
  inAttempts = false;
  /** The entry or the attempt whose labelled lines follow. A heading or the next header ends it. */
  entry = null;
  attempt = null;
  /** An attempt whose "evidence:" waits for the fenced block right under it. */
  awaitingEvidence = null;
  constructor(log, at) {
    this.log = log;
    this.at = at;
  }
  /** "evidence:" is answered by the block right under it; anything else written first ends the wait. */
  line(text) {
    if (this.awaitingEvidence && /[^ \t]/.test(text)) this.awaitingEvidence = null;
  }
  fenceLine(kind, text) {
    if (kind === "close") this.awaitingEvidence = null;
    else if (kind === "inside" && this.awaitingEvidence && !fenceMarker(text) && trim(text) !== "") {
      this.awaitingEvidence.evidence = true;
    }
  }
  /** A heading ends the record and starts a section. The work file must not hold the log's two. */
  heading(text) {
    this.entry = this.attempt = null;
    this.inRunLog = isRunLogHeading(text);
    this.inAttempts = /^#+[ \t]+[Aa]ttempts?/.test(text);
    if (!this.at.inWork) return;
    const base = baseName(this.at.file);
    if (this.inRunLog) this.at.report(`'## Run Log' sits in the ${base} - the log beside it owns the run log`);
    if (this.inAttempts) this.at.report(`'## Attempts' sits in the ${base} - the log beside it owns the attempts`);
  }
  /** A line isRecordHeader accepts. It ends the record before it. */
  header(text) {
    this.entry = this.attempt = null;
    if (ENTRY.test(text)) this.runLogEntry(text);
    else this.attemptHeader(text);
  }
  /** True when the line is a labelled line of the entry or attempt being read, and was read as one. */
  label(text) {
    const labels = this.log.rules.entryLabels;
    if (this.entry && labels && ENTRY_LABEL.test(text)) this.entryLabel(this.entry, labels, text);
    else if (this.attempt && FIELD.test(text)) this.attemptLabel(this.attempt, text);
    else return false;
    return true;
  }
  /** "- **RL03 (WK02):** …" belongs to the log and is numbered once and ascending: appended, never inserted. */
  runLogEntry(text) {
    const { rules, out, workFile } = this.log;
    const at = this.at;
    const number = Number(ENTRY.exec(text)[1]);
    const label = `RL${pad2(number)}`;
    if (at.inWork) {
      at.report(`${label} sits in the ${baseName(at.file)} - the log beside it owns the run log`);
      return;
    }
    const order = entryOrderProblem(label, number, this.inRunLog, out.lastEntry);
    if (order) at.report(order);
    out.lastEntry = Math.max(out.lastEntry, number);
    const subject = (rules.entrySubject ?? /\(([A-Za-z]+[0-9]+)\)/).exec(text)?.[1] ?? null;
    if (subject === null) at.report(`${label} names no step - write it as **${label} (<step ID>):**`);
    const isStep = subject !== null && (rules.isStepSubject?.(subject, workFile) ?? true);
    const colon = text.indexOf(":**");
    this.entry = {
      number,
      step: isStep ? subject : null,
      where: `${at.file}:${at.lineNo}`,
      note: colon >= 0 ? trim(text.slice(colon + 3)) : "",
      labels: []
    };
    out.entries.push(this.entry);
  }
  /** "- **AT01** · UP03 · …" belongs to the log, under its "## Attempts", once per ID, and names a phase. */
  attemptHeader(text) {
    const at = this.at;
    const id = ATTEMPT.exec(text)?.[1];
    if (id === void 0) return;
    if (at.inWork) {
      at.report(`${id} sits in the ${baseName(at.file)} - the log beside it owns the attempts`);
      return;
    }
    const spec4 = this.log.rules.attempts;
    if (!spec4) return;
    if (!this.inAttempts) {
      at.report(`${id} is written outside an "Attempts" section, where nothing reads it`);
      return;
    }
    const first = this.log.out.attempts.find((a) => a.id === id);
    if (first) {
      at.report(`duplicate attempt ${id} (first at line ${first.line})`);
      return;
    }
    const phase = secondPart(text);
    if (phase === "") at.report(`${id} names no phase - ${spec4.noPhase}`);
    this.attempt = { id, phase, where: `${at.file}:${at.lineNo}`, line: at.lineNo, labels: [], evidence: false };
    this.log.out.attempts.push(this.attempt);
  }
  /** "  - Kept because: AT01" under an entry: a label the format lists, filled unless it may stay empty. */
  entryLabel(entry, labels, text) {
    const { name, value } = labelled(text);
    const label = `RL${pad2(entry.number)}`;
    if (!labels.includes(name)) {
      this.at.report(`${label} carries an unknown line "${name}:"`);
      return;
    }
    entry.labels.push(name);
    if (!(this.log.rules.entryMayBeEmpty ?? []).includes(name) && this.log.placeholder(value)) {
      this.at.report(`${label}'s "${name}:" is empty or still a placeholder`);
    }
  }
  /** "  - why: …" under an attempt: one of its four lines, filled. "evidence:" is filled by the block under it. */
  attemptLabel(attempt, text) {
    const { name, value } = labelled(text);
    if (!ATTEMPT_LABELS.includes(name)) {
      this.at.report(`${attempt.id} carries an unknown line "${name}:"`);
      return;
    }
    attempt.labels.push(name);
    if (name === "evidence") this.awaitingEvidence = attempt;
    else if (this.log.placeholder(value)) this.at.report(`${attempt.id}'s "${name}:" is empty or still a placeholder`);
  }
};
function checkAttempts(spec4, attempts2, steps, problems) {
  for (const a of attempts2) {
    for (const name of ATTEMPT_LABELS) {
      if (!a.labels.includes(name)) problems.push(`${a.where}: ${a.id} owes "${name}:"`);
    }
    if (a.labels.includes("evidence") && !a.evidence) {
      problems.push(`${a.where}: ${a.id}'s "evidence:" has no fenced output under it`);
    }
    if (a.phase !== "" && !spec4.freePhases.includes(a.phase) && !steps.has(a.phase)) {
      problems.push(`${a.where}: ${a.id} is filed under ${a.phase}, ${spec4.unknownPhase}`);
    }
  }
}

// plugin/scripts/src/core/checklist.ts
function itemHeaders(lines) {
  return lines.flatMap((l) => {
    const [, id, title] = /^[ \t]*- \[[ xX]\] ([A-Z]+[0-9]+) · (.*)$/.exec(l) ?? [];
    return id !== void 0 && title !== void 0 ? [{ id, title }] : [];
  });
}
var CHECKBOX = /^-[ \t]+\[[ xX]\][ \t]+/;
var BULLET = /^[ \t]+-[ \t]+[^ \t]/;
function parseChecklist(spec4, work, log) {
  const reader = new ChecklistReader(spec4, work.name);
  reader.read(work, true);
  if (log) reader.read(log, false);
  return reader.finish();
}
var LOG_PREFIXES = ["RL", "AT", "CV"];
var QUESTION = /^[ \t]*-[ \t]+\*\*OQ[0-9]+/;
var ANSWER = /^[ \t]*-[ \t]+(A:|\*\*A:\*\*)/;
var MD_THEN_SEP = `\\.md[^ ]* *${SEP}`;
var CROSS_FILE_STEP = new RegExp(`[^ ,;]*${MD_THEN_SEP} *[A-Za-z]+[0-9]+`, "g");
var CROSS_FILE_PATH = new RegExp(`[^ ,;\`]*\\.md\`? *${SEP} *[A-Za-z]+[0-9]+`, "g");
function localRefs(value, id) {
  return [...value.replace(CROSS_FILE_STEP, "").matchAll(id)].map((m) => m[0]);
}
function namesAnotherFile(value) {
  return new RegExp(MD_THEN_SEP).test(value);
}
function crossFilePaths(value) {
  return [...value.matchAll(CROSS_FILE_PATH)].map((m) => m[0].replace(new RegExp(`\`? *${SEP}.*`), ""));
}
var Cursor = class {
  file;
  inWork;
  lineNo = 0;
  step = null;
  /** A list label such as "files:" with no value: its bullets follow. One that never gets one lists nothing. */
  list = null;
  fences = new Fences();
  /** The open fence is indented under the step above it, so its lines are the step's. */
  fenceInStep = false;
  questions;
  records;
  problems;
  constructor(file, inWork, problems, log) {
    this.file = file;
    this.inWork = inWork;
    this.problems = problems;
    this.questions = new OpenQuestions((text, line2) => this.report(text, line2));
    this.records = new LogRecords(log, this);
  }
  report(text, line2 = this.lineNo) {
    this.problems.push(`${this.file}:${line2}: ${text}`);
  }
};
var OpenQuestions = class {
  report;
  inSection = false;
  /** Outlives a heading: an answer in a later Open Questions section still answers it. */
  open = null;
  constructor(report2) {
    this.report = report2;
  }
  heading(text) {
    this.inSection = /^#+[ \t]+[Oo]pen [Qq]uestions?/.test(text);
  }
  line(text, lineNo) {
    if (!this.inSection) return;
    if (QUESTION.test(text)) {
      this.unanswered();
      this.open = { id: /OQ[0-9]+/.exec(text)[0], line: lineNo };
    } else if (ANSWER.test(text)) {
      const answer = text.slice(text.indexOf(":") + 1).replace(/^\*\*/, "");
      if (trim(answer) !== "") this.open = null;
    }
  }
  /** Reports the question still open: at the next question and at the end of the file. */
  unanswered() {
    if (this.open) this.report(`${this.open.id} has no answer`, this.open.line);
    this.open = null;
  }
};
var ChecklistReader = class {
  parsed = {
    steps: [],
    byId: /* @__PURE__ */ new Map(),
    problems: [],
    unclosedFence: null,
    entries: [],
    lastEntry: 0,
    attempts: []
  };
  spec;
  workFile;
  placeholder;
  log;
  /** Step IDs a reference field names, checked once every step is known. */
  referenced = [];
  /** A step ID was written twice, so the second one is missing from the steps. */
  hadDuplicate = false;
  /** Set by read. */
  at;
  constructor(spec4, workFile) {
    this.spec = spec4;
    this.workFile = workFile;
    this.placeholder = spec4.placeholder ?? isPlaceholder;
    this.log = { rules: spec4, out: this.parsed, placeholder: this.placeholder, workFile };
  }
  read(source, inWork) {
    const at = new Cursor(source.name, inWork, this.parsed.problems, this.log);
    this.at = at;
    source.lines.forEach((text, i) => {
      at.lineNo = i + 1;
      this.line(text);
    });
    this.closeStep();
    const open = at.fences.unclosedAt;
    if (open !== null) {
      const where = `${at.file}:${open}`;
      this.parsed.problems.push(`${where}: a fenced block opened here never closes`);
      this.parsed.unclosedFence ??= where;
    }
    at.questions.unanswered();
  }
  /** The checks that need every step known: owed fields, references, attempts, entries, the file as a whole. */
  finish() {
    const { steps, byId, problems, entries: entries2, attempts: attempts2 } = this.parsed;
    const spec4 = this.spec;
    const atWork = (line2, text) => problems.push(`${this.workFile}:${line2}: ${text}`);
    for (const step of steps) {
      const owed = own(spec4.requires, step.kind);
      if (!owed) continue;
      for (const name of owed) {
        if (!field(step, name)) atWork(step.start, `${step.id} is ${withArticle(step.kind)} step and owes "${name}:"`);
      }
      spec4.checkStep?.(step, (text) => atWork(step.start, text));
    }
    spec4.checkSteps?.(steps, atWork, this.hadDuplicate);
    for (const r of this.referenced) {
      if (!byId.has(r.id)) atWork(r.line, `${r.from} names ${r.id}, which no step defines`);
    }
    if (spec4.attempts) checkAttempts(spec4.attempts, attempts2, byId, problems);
    for (const e of entries2) {
      if (e.step && !byId.has(e.step)) {
        problems.push(`${e.where}: RL${pad2(e.number)} names ${e.step}, which no step defines`);
      }
      spec4.checkEntry?.(e, (text) => problems.push(`${e.where}: ${text}`));
    }
    problems.push(...spec4.checkFile?.(steps, this.workFile) ?? []);
    return this.parsed;
  }
  /** One line, handed to the first reader whose kind of line it is. */
  line(text) {
    const at = this.at;
    if (this.fenced(text)) return;
    at.records.line(text);
    if (text.startsWith("#")) this.heading(text);
    else if (isRecordHeader(text)) {
      this.closeStep();
      at.records.header(text);
    } else if (CHECKBOX.test(text)) {
      if (at.inWork) this.step(text);
    } else if (at.records.label(text)) return;
    else if (at.step && FIELD.test(text)) this.field(at.step, text);
    else if (!this.stepBody(text)) at.questions.line(text, at.lineNo);
  }
  /**
   * True when the line opens, closes or sits in a fenced block. A block holds an example or pasted output: its
   * bullets are not steps. It belongs to the step above it only when indented under it.
   */
  fenced(text) {
    const at = this.at;
    const kind = at.fences.read(text, at.lineNo);
    if (kind === null) return false;
    if (kind === "open") at.fenceInStep = at.step !== null && /^[ \t]/.test(text);
    if (at.fenceInStep && at.step) at.step.end = at.lineNo;
    at.records.fenceLine(kind, text);
    return true;
  }
  /** A heading ends the step and starts a section. The work file must not hold a section the log owns. */
  heading(text) {
    const at = this.at;
    this.closeStep();
    at.questions.heading(text);
    at.records.heading(text);
    if (!at.inWork) return;
    const base = baseName(at.file);
    for (const h of this.spec.logHeadings ?? []) {
      if (h.pattern.test(text)) at.report(`${h.name} sits in the ${base} - the log beside it owns ${h.owns}`);
    }
  }
  /** "- [ ] <ID> · <kind> · …" starts a step. Its ID is new and its kind is one the format knows. */
  step(text) {
    const at = this.at;
    this.closeStep();
    const line2 = text.replace(CHECKBOX, "");
    const id = /^[A-Za-z]+[0-9]+/.exec(line2)?.[0];
    if (!id) {
      at.report("a step with no ID");
      return;
    }
    const first = this.parsed.byId.get(id);
    if (first) {
      at.report(`duplicate ID ${id} (first at line ${first.start})`);
      this.hadDuplicate = true;
      return;
    }
    const kind = secondPart(line2);
    if (!this.spec.kinds.includes(kind)) at.report(`${id} has no recognized kind (got "${kind}")`);
    const step = {
      id,
      kind,
      start: at.lineNo,
      end: at.lineNo,
      fields: [],
      ticked: /\[[xX]\]/.test(text),
      abandoned: line2.includes(`abandoned ${DASH}`),
      keptBack: line2.includes(`kept back ${DASH}`)
    };
    this.parsed.steps.push(step);
    this.parsed.byId.set(id, step);
    at.step = step;
  }
  /** "  - files: …" under a step: a field its kind takes, filled, or a list label whose bullets follow. */
  field(step, text) {
    const at = this.at;
    this.endList();
    step.end = at.lineNo;
    const { name, value } = labelled(text);
    const field3 = { name, value, line: at.lineNo, items: [] };
    const allowed = own(this.spec.takes, name);
    if (allowed === void 0) {
      at.report(`${step.id} carries an unknown line "${name}:"`);
      return;
    }
    step.fields.push(field3);
    if (allowed !== "*" && own(this.spec.requires, step.kind) && !allowed.includes(step.kind)) {
      at.report(`${step.id} is ${withArticle(step.kind)} step and cannot carry "${name}:"`);
    }
    if (value === "" && this.spec.listsBelow.includes(name)) at.list = { step, field: field3, gotBullet: false };
    else if (this.placeholder(value)) at.report(`${step.id}'s "${name}:" is empty or still a placeholder`);
    this.spec.checkField?.(step, field3, (problem) => at.report(problem));
    if (this.spec.referenceFields.includes(name)) this.noteReferences(step, field3);
  }
  /** The step IDs a reference field names. A step in another file is written with it, "shared/steps.md · WK01". */
  noteReferences(step, field3) {
    for (const id of localRefs(field3.value, new RegExp(`${this.spec.idPrefix}[0-9]+`, "g"))) {
      this.referenced.push({ from: step.id, id, line: this.at.lineNo });
    }
  }
  /**
   * A line under the step: a bullet of a list field, or any indented line, extends it. True when it did. An
   * unindented line ends the step: a note after the last step must not reach a step agent as part of it.
   */
  stepBody(text) {
    const at = this.at;
    if (at.list && BULLET.test(text)) {
      at.list.field.items.push(trim(text).replace(/^-[ \t]+/, ""));
      at.list.gotBullet = true;
    }
    if (at.step && /^[ \t]+[^ \t]/.test(text)) {
      at.step.end = at.lineNo;
      return true;
    }
    if (at.step && /^[^ \t]/.test(text)) this.closeStep();
    return false;
  }
  /** Ends the step. A list label still waiting for a bullet lists nothing. */
  closeStep() {
    this.endList();
    this.at.step = null;
  }
  endList() {
    const at = this.at;
    const list = at.list;
    if (list && !list.gotBullet) at.report(`${list.step.id}'s "${list.field.name}:" lists nothing`, list.field.line);
    at.list = null;
  }
};
function field(step, name) {
  return step.fields.find((f) => f.name === name);
}

// plugin/scripts/src/core/checklist-edit.ts
function printBlocks(io, lines, ids, range) {
  ids.forEach((id, i) => {
    const { start: start2, end } = range(id);
    if (i > 0) io.out("");
    for (const line2 of lines.slice(start2 - 1, end)) io.out(line2);
  });
}
function tickBoxes(io, file, lineNumbers) {
  const raw2 = readRawLines(io, file).map((line2, i) => lineNumbers.includes(i + 1) ? line2.replace(/^-[ \t]+\[ \]/, "- [x]") : line2);
  writeLines(io, file, raw2);
  return raw2;
}
function appendRunLogEntry(io, log, id, note, lastEntry) {
  const raw2 = readRawLines(io, log);
  let start2 = raw2.findIndex((l) => isRunLogHeading(clean(l)));
  if (start2 < 0) {
    raw2.push("", "## Run Log");
    start2 = raw2.length - 1;
  }
  let next3 = raw2.findIndex((l, i) => i > start2 && clean(l).startsWith("## "));
  if (next3 < 0) next3 = raw2.length;
  let insertAfter = start2;
  for (const [i, line2] of raw2.entries()) if (i > start2 && i < next3 && clean(line2).trim() !== "") insertAfter = i;
  const label = `RL${pad2(lastEntry + 1)}`;
  raw2.splice(insertAfter + 1, 0, "", `- **${label} (${id}):** ${note}`, "  - Resolved:");
  writeLines(io, log, raw2);
  return label;
}

// plugin/scripts/src/core/format-line.ts
var FORMAT = 2;
function formatLineProblem(name, lines) {
  const line2 = lines.find((l) => /^\*\*Format:\*\*[ \t]*[0-9]/.test(l));
  const found = line2 ? /^\*\*Format:\*\*[ \t]*([0-9]+)/.exec(line2)[1] : "";
  if (!found) {
    return `${name}: no **Format:** line - written before format ${FORMAT} (ids were one letter: D3, B7). Migrate the ids by hand and add "**Format:** ${FORMAT}" under the title, or archive it as it is`;
  }
  if (found !== String(FORMAT)) return `${name}: **Format:** ${found}, and this plugin reads format ${FORMAT}`;
  return null;
}

// plugin/scripts/src/core/search.ts
import { readFileSync as readFileSync2, readdirSync as readdirSync2 } from "node:fs";
function findInTree(root, wanted, skipDirs, skipFiles) {
  const found = /* @__PURE__ */ new Set();
  const walk = (dir) => {
    let entries2;
    try {
      entries2 = readdirSync2(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries2) {
      if (found.size === wanted.size) return;
      const path = `${dir}/${e.name}`;
      if (e.isDirectory() && !skipDirs.includes(e.name)) walk(path);
      else if (e.isFile() && !skipFiles.includes(e.name)) searchFile(path, wanted, found);
    }
  };
  walk(root);
  return found;
}
function searchFile(path, wanted, found) {
  let bytes;
  try {
    bytes = readFileSync2(path);
  } catch {
    return;
  }
  if (bytes.includes(0)) return;
  const text = bytes.toString("utf8");
  for (const w of wanted) if (!found.has(w) && text.includes(w)) found.add(w);
}
function findFiles(io, dir, names, depth) {
  const found = [];
  const walk = (rel, level) => {
    let entries2;
    try {
      entries2 = readdirSync2(resolvePath(io, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries2) {
      const p = `${rel}/${e.name}`;
      if (e.isFile() && names.includes(e.name)) found.push(p);
      else if (e.isDirectory() && level < depth) walk(p, level + 1);
    }
  };
  walk(dir.replace(/\/+$/, ""), 1);
  return found.sort();
}

// plugin/scripts/src/core/in-flight.ts
function inFlight(io, file, depth) {
  const docs = `${io.repoRoot}/docs`;
  return findFiles(io, docs, [baseName(file)], depth).filter((p) => {
    const below2 = p.slice(docs.length + 1);
    return below2.includes("/") && `/${below2}`.endsWith(`/${file}`) && !below2.startsWith("implemented/");
  });
}
function oneInFlight(io, search) {
  const owner2 = search.owner ?? ((p) => p);
  const found = [...new Set(inFlight(io, search.file, search.depth).map(owner2))];
  const [one, ...others] = found;
  if (one === void 0) die(search.none, search.noneCode ?? 2);
  if (others.length > 0) {
    io.err(search.several(found.length, search.noun));
    for (const f of found) io.err(search.item(f));
    throw new Exit(2);
  }
  return one;
}
function workDirOf(io, start2) {
  const root = canonical(io.repoRoot);
  const docs = `${root}/docs`;
  let dir = start2;
  while (dir !== "/" && canonical(dir) !== root) {
    const parent = dirOf(dir);
    if (parent === dir || !parent.includes("/")) break;
    const there = canonical(parent);
    if (there === docs || there === `${docs}/implemented`) return { dir, inDocs: true };
    dir = parent;
  }
  return { dir, inDocs: false };
}
function workDirFrom(io, target, what, ownerOf) {
  if (isDir(io, target)) return absolutePath(io, target);
  if (!isFile(io, target)) die(`no such ${what}: ${target}`);
  return ownerOf(target);
}
function filesOfWork(io, dir, names) {
  return findFiles(io, dir, names, 2);
}
function workFiles(io, dir, names) {
  const files = filesOfWork(io, dir, names);
  if (files.length === 0) die(`${fromRoot(io, dir)} holds no ${names.join(" or ")}`, 1);
  return files;
}
var NAME_WIDTH = 34;
var COUNT_WIDTH = 3;
function progressLine(name, done, total, state) {
  const counts = `${String(done).padStart(COUNT_WIDTH)}/${String(total).padEnd(COUNT_WIDTH)}`;
  return `  ${name.padEnd(NAME_WIDTH)} ${counts}  ${state}`;
}

// plugin/scripts/src/core/checklist-cli.ts
var COMMANDS = ["status", "show", "tick", "block", "validate"];
var Session = class {
  io;
  cli;
  file;
  log;
  constructor(io, cli, file, log) {
    this.io = io;
    this.cli = cli;
    this.file = file;
    this.log = log;
  }
  /** The log beside the file, named after its stem: steps.md → steps-log.md. --log overrides it. */
  logPath() {
    return this.log || `${dirOf(this.file)}/${baseName(this.file).replace(/\.md$/, "")}-log.md`;
  }
  cache = null;
  /** The file and its log, read once per command. */
  parsed() {
    this.cache ??= this.readFresh();
    return this.cache;
  }
  readFresh() {
    const log = this.logPath();
    return parseChecklist(
      this.cli.spec,
      { name: this.file, lines: readLines(this.io, this.file) },
      isFile(this.io, log) ? { name: log, lines: readLines(this.io, log) } : null
    );
  }
  /** A file read only as far as an unclosed fence must not answer as a whole one. */
  parseWhole() {
    const parsed = this.parsed();
    if (parsed.unclosedFence) {
      this.io.err(`${parsed.unclosedFence}: a fenced block opened here never closes; everything below it was not read`);
      die("read as far as an unclosed fenced block - nothing below it counted", 1);
    }
    return parsed;
  }
};
function runCli(io, cli, argv) {
  const asked = parseCommandLine(io, cli, argv);
  switch (asked.kind) {
    case "usage":
      io.out(cli.usage);
      return asked.code;
    case "standalone":
      return asked.run(io, asked.target);
    case "directory":
      return validateDir(io, cli, asked.dir, asked.log);
    case "file":
      return runCommand(new Session(io, cli, locate(io, cli, asked.file), asked.log), asked.command, asked.args);
  }
}
function parseCommandLine(io, cli, argv) {
  const command = argv[0] ?? "";
  if (command === "") return { kind: "usage", code: 2 };
  let file = "";
  let log = "";
  let args = [];
  const read = takeFlags(argv.slice(1), { "--file": "path", "--log": "path" }, (flag, path) => {
    if (flag === "--file") file = slashed(path);
    else log = logFile(io, path);
  }, (a) => {
    if (a.startsWith("--")) die(`unknown option '${a}' (try --help)`);
    args.push(a);
  });
  if (!read || command === "--help" || command === "-h") return { kind: "usage", code: 0 };
  const known = [...COMMANDS, ...Object.keys(cli.extra ?? {}), ...Object.keys(cli.standalone ?? {})];
  if (!known.includes(command)) die(`unknown command '${command}' (try --help)`);
  const standalone = cli.standalone?.[command];
  if (standalone) return { kind: "standalone", run: standalone, target: slashed(args[0] ?? file) };
  if (cli.needsArgs?.includes(command) && args.length === 0) die(`${command} needs at least one ID`);
  const [first] = args;
  if (command === "validate" && first !== void 0) {
    const target = slashed(first);
    if (isDir(io, target)) return { kind: "directory", dir: target, log };
    if (!isFile(io, target)) die(`no such file or directory: ${target}`);
    file = target;
    args = [];
  }
  const rest = [];
  for (const a of args) {
    if (command === "block" && rest.length < 2) rest.push(a);
    else if (isFile(io, a)) file = slashed(a);
    else rest.push(a);
  }
  return { kind: "file", command, file, log, args: rest };
}
function locate(io, cli, file) {
  if (file) {
    if (!isFile(io, file)) die(`no such file: ${file}`);
    return file;
  }
  return oneInFlight(io, {
    file: cli.mainFile,
    depth: cli.mainDepth ?? 2,
    noun: cli.noun,
    none: `no ${cli.mainFile} in flight under docs/ - name one with --file`,
    several: () => `several ${cli.plural ?? `${cli.noun}s`} are in flight; name one with --file:`,
    item: (path) => path
  });
}
var SHARED = {
  status: { refuse: hasSteps, act: status },
  show: { refuse: needsIds("show"), act: show },
  tick: { refuse: needsIds("tick"), act: tick },
  block: { refuse: oneIdOneNote, act: block },
  validate: { whole: false, act: (s) => validateOne(s) ? 0 : 1 }
};
function isCommand(command) {
  return COMMANDS.includes(command);
}
function runCommand(s, command, args) {
  const shared = isCommand(command) ? SHARED[command] : void 0;
  const act = shared?.act ?? own(s.cli.extra ?? {}, command) ?? die(`unknown command '${command}' (try --help)`);
  shared?.refuse?.(s, args);
  if (shared?.whole !== false) s.parseWhole();
  s.cli.guard?.(s, command);
  return act(s, args);
}
function hasSteps(s) {
  if (s.parseWhole().steps.length === 0) die(`${s.file} defines no steps`, 1);
}
function needsIds(command) {
  return (_s, ids) => {
    if (ids.length === 0) die(`${command} needs at least one ID`);
  };
}
function oneIdOneNote(_s, args) {
  const [id, note] = args;
  if (!id || !note) die("block needs a step ID and a note");
  if (args.length > 2) die("block takes one ID and one note - quote the note");
}
function status(s) {
  const { steps } = s.parsed();
  const open = steps.filter((st) => !st.ticked && !st.abandoned).map((st) => st.id);
  const abandoned = steps.filter((st) => !st.ticked && st.abandoned).map((st) => st.id);
  const done = steps.filter((st) => st.ticked).length;
  s.io.out(s.file);
  s.io.out(`  ${done}/${steps.length}`);
  if (open.length) s.io.out(`  open: ${open.join(" ")}`);
  if (abandoned.length) s.io.out(`  abandoned: ${abandoned.join(" ")}`);
  if (!open.length && !abandoned.length) s.io.out("  every step is ticked");
  return 0;
}
function show(s, ids) {
  const { byId } = s.parsed();
  printBlocks(s.io, readLines(s.io, s.file), ids, (id) => byId.get(id) ?? die(`no such step: ${id}`, 1));
  return 0;
}
function tick(s, ids) {
  const { byId } = s.parsed();
  const targets = [];
  const ticked = [];
  for (const id of ids) {
    const step = byId.get(id);
    if (!step) die(`no such step: ${id}`, 1);
    if (step.ticked) {
      s.io.out(`already ticked: ${id}`);
      continue;
    }
    targets.push(step.start);
    ticked.push(id);
  }
  if (targets.length === 0) return 0;
  tickBoxes(s.io, s.file, targets);
  s.cli.afterTick?.(s);
  s.io.out(`ticked: ${ticked.join(" ")}`);
  return 0;
}
function block(s, args) {
  const [id = "", note = ""] = args;
  const log = s.logPath();
  const parsed = s.parsed();
  if (!parsed.byId.has(id)) die(`no such step: ${id}`, 1);
  if (!isFile(s.io, log)) {
    die(`no ${s.cli.noun} log at ${fromRoot(s.io, log)} - ${s.cli.writer ?? s.cli.noun} writes it beside the file`);
  }
  const label = appendRunLogEntry(s.io, log, id, note, parsed.lastEntry);
  s.io.out(`${id} left open; recorded as ${label} in ${fromRoot(s.io, log)}`);
  return 0;
}
function checkFormat(s) {
  const problem = formatLineProblem(fromRoot(s.io, s.file), readLines(s.io, s.file));
  if (problem) s.io.out(problem);
  return problem === null;
}
function count(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}
function validateOne(s) {
  const parsed = s.readFresh();
  const log = s.logPath();
  const hasLog = isFile(s.io, log);
  for (const p of parsed.problems) s.io.out(p);
  if (parsed.problems.length === 0 && hasLog) {
    const parts = [count(parsed.steps.length, "step", "steps")];
    if (s.cli.spec.attempts) parts.push(count(parsed.attempts.length, "attempt", "attempts"));
    parts.push(count(parsed.entries.length, "run-log entry", "run-log entries"), "no problems");
    s.io.out(`${s.file}: ${parts.join(", ")}`);
  }
  let ok = parsed.problems.length === 0;
  if (!checkFormat(s)) ok = false;
  if (!hasLog) {
    const noun = s.cli.logNoun?.(s.file) ?? `${s.cli.noun} log`;
    s.io.out(`no ${noun} at ${fromRoot(s.io, log)} - ${s.cli.logHolds ?? "the run log lives there"}`);
    ok = false;
  }
  return ok;
}
function validateDir(io, cli, dir, log) {
  if (log) die("--log names one log; a directory validates each file with its own");
  const files = findFiles(io, dir, cli.dirFiles, 2);
  if (files.length === 0) die(`${dir} holds no ${cli.dirFiles.join(" or ")}`, 1);
  let ok = true;
  for (const f of files) if (!validateOne(new Session(io, cli, f, ""))) ok = false;
  return ok ? 0 : 1;
}

// plugin/scripts/src/core/git.ts
import { execFileSync as execFileSync2 } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync as existsSync3, unlinkSync as unlinkSync2 } from "node:fs";
import { isAbsolute as isAbsolute3, join as join2 } from "node:path";
function git(cwd, args, options2 = {}) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  if (options2.index !== void 0) env.GIT_INDEX_FILE = options2.index;
  try {
    return execFileSync2("git", args, {
      cwd: nativeDir(cwd),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      maxBuffer: options2.maxBuffer
    });
  } catch {
    return null;
  }
}
function line(out) {
  return out === null ? null : out.replace(/\r?\n$/, "");
}
function findRepoRoot(cwd) {
  return git(cwd, ["rev-parse", "--show-toplevel"])?.trim() ?? slashed(cwd);
}
function topLevel(cwd) {
  return line(git(cwd, ["rev-parse", "--show-toplevel"]));
}
function gitDir(cwd) {
  const dir = line(git(cwd, ["rev-parse", "--git-dir"]));
  if (dir === null || dir === "") return null;
  return isAbsolute3(dir) || /^[A-Za-z]:/.test(dir) ? dir : slashed(join2(nativeDir(cwd), dir));
}
function gitShow(root, commit2, path) {
  return git(root, ["show", `${commit2}:${path}`], { maxBuffer: 64 * 1024 * 1024 });
}
function projectFiles(root) {
  const listing = git(root, ["ls-files", "-co", "--exclude-standard", "-z"], { maxBuffer: 256 * 1024 * 1024 });
  if (listing === null) return null;
  const listed = listing.split("\0").filter((f) => f !== "");
  const untracked = listed.filter((f) => f.endsWith("/")).map((f) => f.slice(0, -1));
  const nested = [.../* @__PURE__ */ new Set([...untracked, ...gitlinks(root), ...ignoredRepos(root)])];
  const files = listed.filter((f) => !f.endsWith("/") && !f.startsWith("docs/") && !nested.includes(f));
  const own2 = commonDir(root);
  for (const dir of nested) {
    const at = `${root}/${dir}`;
    const inside2 = isRepoTop(at) && commonDir(at) !== own2 ? projectFiles(at) : null;
    for (const f of inside2 ?? []) files.push(`${dir}/${f}`);
  }
  return files.sort();
}
function gitlinks(root) {
  const staged = git(root, ["ls-files", "-s", "-z"], { maxBuffer: 256 * 1024 * 1024 }) ?? "";
  return staged.split("\0").filter((l) => l.startsWith("160000 ")).map((l) => l.slice(l.indexOf("	") + 1));
}
function ignoredRepos(root) {
  const ignored = git(
    root,
    ["ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z"],
    { maxBuffer: 256 * 1024 * 1024 }
  ) ?? "";
  return ignored.split("\0").filter((f) => f.endsWith("/")).map((f) => f.slice(0, -1)).filter((dir) => existsSync3(join2(nativeDir(root), dir, ".git")));
}
function commonDir(cwd) {
  const dir = line(git(cwd, ["rev-parse", "--git-common-dir"]));
  if (dir === null || dir === "") return null;
  return canonical(isAbsolute3(dir) || /^[A-Za-z]:/.test(dir) ? dir : join2(nativeDir(cwd), dir));
}
function isRepoTop(dir) {
  return isDirAt(nativePath(dir)) && git(dir, ["rev-parse", "--show-prefix"])?.trim() === "";
}
function isIgnored(root, path) {
  return git(root, ["check-ignore", "-q", "--no-index", "--", path]) !== null;
}
function treeHash(root, paths2, without = []) {
  const dir = gitDir(root);
  if (dir === null) return null;
  const index = `${dir}/index.plan-tmp.${process.pid}.${randomUUID()}`;
  const removeIndex = () => {
    try {
      unlinkSync2(index);
    } catch {
    }
  };
  removeIndex();
  try {
    const staged = paths2.filter((p) => existsSync3(join2(nativeDir(root), p)) && !isIgnored(root, p));
    const add2 = ["-c", "core.safecrlf=false", "add", "-A", "--", ...staged, ...without.map((p) => `:(exclude)${p}`)];
    if (staged.length > 0 && git(root, add2, { index }) === null) return null;
    return git(root, ["write-tree"], { index })?.trim() ?? null;
  } finally {
    removeIndex();
  }
}
function repoAt(path) {
  let dir = path;
  while (!isDirAt(nativePath(dir))) {
    const up = dirOf(dir);
    if (up === dir || up === ".") return null;
    dir = up;
  }
  const found = topLevel(dir);
  if (found === null) return null;
  const top = slashed(found);
  const rel = below(top, path) ?? below(top, realPath(path));
  return rel === null ? null : { top, rel: rel === "" ? "." : rel };
}
var KEPT = "refs/tdd-sdlc";
function keepTree(top, owner2, hash) {
  return git(top, ["update-ref", `${KEPT}/${owner2}/${hash}`, hash]) !== null;
}
function hasTree(top, hash) {
  return git(top, ["cat-file", "-e", `${hash}^{tree}`]) !== null;
}
function dropTree(top, owner2, hash) {
  git(top, ["update-ref", "-d", `${KEPT}/${owner2}/${hash}`]);
}
function treeChanges(top, from, to, paths2) {
  const out = git(top, ["diff-tree", "-r", "-M", "--name-status", "-z", from, to], { maxBuffer: 256 * 1024 * 1024 });
  if (out === null) return null;
  const inPaths = (file) => paths2.some((p) => under(p, file));
  return allChanges(out).filter((c) => inPaths(c.path) || c.from !== void 0 && inPaths(c.from));
}
function allChanges(out) {
  const words = out.split("\0");
  const changes = [];
  for (let i = 0; i + 1 < words.length; i += 2) {
    const status4 = (words[i] ?? "")[0];
    const path = words[i + 1] ?? "";
    if (status4 === "R" || status4 === "C") {
      const now = words[i + 2] ?? "";
      changes.push(status4 === "R" ? { kind: "renamed", path: now, from: path } : { kind: "added", path: now });
      i += 1;
    } else {
      changes.push({ kind: status4 === "A" ? "added" : status4 === "D" ? "deleted" : "modified", path });
    }
  }
  return changes;
}
function treePatch(top, from, to, paths2, prefix = "") {
  const changes = treeChanges(top, from, to, paths2);
  if (changes === null) return null;
  const below2 = prefix === "" ? "" : `${prefix}/`;
  const shape = ["-r", "-M", "-p", "--no-color", `--src-prefix=a/${below2}`, `--dst-prefix=b/${below2}`];
  let text = "";
  for (const files of batches(changes.map((c) => c.from === void 0 ? [c.path] : [c.from, c.path]))) {
    const diff = ["-c", "core.quotepath=false", "--literal-pathspecs", "diff-tree", ...shape, from, to, "--", ...files];
    const out = git(top, diff, { maxBuffer: 256 * 1024 * 1024 });
    if (out === null) return null;
    text += out;
  }
  return text;
}
var ARGUMENTS = 16e3;
function batches(groups) {
  const all = [];
  let size = 0;
  for (const group of groups) {
    const length = group.reduce((n, file) => n + file.length + 3, 0);
    const last = all[all.length - 1];
    if (last === void 0 || size + length > ARGUMENTS) {
      all.push([...group]);
      size = length;
    } else {
      last.push(...group);
      size += length;
    }
  }
  return all;
}

// plugin/scripts/src/core/node-floor.ts
var NODE_FLOOR = 20;
function nodeTooOld(version) {
  return parseInt(version, 10) < NODE_FLOOR;
}
function refuseOldNode(argv, version) {
  if (!nodeTooOld(version)) return null;
  const need2 = `needs Node.js ${NODE_FLOOR} or later, found ${version}`;
  if (argv[0] === "hook") return { line: `tdd-sdlc: the ${argv[1] ?? ""} hook ${need2}, and decided nothing`, code: 0 };
  return { line: `${argv[0] ?? "sdlc"}.sh ${need2}`, code: 127 };
}

// plugin/scripts/src/cost/cost.ts
import { existsSync as existsSync5, readFileSync as readFileSync6 } from "node:fs";
import { homedir } from "node:os";
import { basename as basename2, dirname as dirname3, join as join3, resolve as resolve2 } from "node:path";

// plugin/scripts/src/core/json.ts
var RawNumber = class {
  text;
  constructor(text) {
    this.text = text;
  }
};
function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof RawNumber);
}
function jsonObject(record) {
  return record;
}
function or(v, fallback) {
  return v === void 0 || v === null || v === false ? fallback : v;
}
function str(v) {
  return asText(or(v, ""));
}
function payloadText(v) {
  return str(v).replace(/\r/g, "").replace(/\n+$/, "");
}
function onlyString(v) {
  return typeof v === "string" ? v : "";
}
function num(v) {
  const n = numberIn(v);
  return Number.isFinite(n) ? n : 0;
}
var PLAIN_DECIMAL = /^-?[0-9]+(\.[0-9]+)?$/;
function numberIn(v) {
  if (typeof v === "number") return v;
  if (typeof v === "string" && PLAIN_DECIMAL.test(v)) return Number(v);
  return 0;
}
function field2(v, key) {
  return isObject(v) ? v[key] : void 0;
}
function rank(v) {
  if (v === void 0 || v === null) return 0;
  if (v === false) return 1;
  if (v === true) return 2;
  if (typeof v === "number" || v instanceof RawNumber) return 3;
  if (typeof v === "string") return 4;
  if (Array.isArray(v)) return 5;
  return 6;
}
function numberOf(v) {
  return v instanceof RawNumber ? Number(v.text) : v;
}
function textOrder(x, y) {
  if (x < y) return -1;
  return x > y ? 1 : 0;
}
function compare(a, b) {
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 3) return numberOf(a) - numberOf(b);
  if (ra === 4) return textOrder(String(a), String(b));
  if (ra === 5) {
    const x = a;
    const y = b;
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const c = compare(x[i], y[i]);
      if (c !== 0) return c;
    }
    return x.length - y.length;
  }
  if (ra === 6) {
    const x = a;
    const y = b;
    const kx = Object.keys(x).sort();
    const ky = Object.keys(y).sort();
    const c = compare(kx, ky);
    if (c !== 0) return c;
    for (const k of kx) {
      const d = compare(x[k], y[k]);
      if (d !== 0) return d;
    }
  }
  return 0;
}
function keyed(list, key) {
  return list.map((item) => ({ item, k: key(item).map((v) => v ?? null) }));
}
function sortBy(list, key) {
  return keyed(list, key).sort((a, b) => compare(a.k, b.k)).map((x) => x.item);
}
function uniqueBy(list, key) {
  const sorted = keyed(list, key).sort((a, b) => compare(a.k, b.k));
  return sorted.filter((x, i) => {
    const before = sorted[i - 1];
    return before === void 0 || compare(before.k, x.k) !== 0;
  }).map((x) => x.item);
}
function quote(s) {
  return JSON.stringify(s).replace(/\x7f/g, "\\u007f");
}
function toJson(v) {
  if (v === void 0 || v === null) return "null";
  if (v instanceof RawNumber) return v.text;
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "null";
  if (typeof v === "boolean") return String(v);
  if (typeof v === "string") return quote(v);
  if (Array.isArray(v)) return "[" + v.map(toJson).join(",") + "]";
  return "{" + Object.keys(v).map((k) => quote(k) + ":" + toJson(v[k])).join(",") + "}";
}
function deepMerge(a, b) {
  if (!isObject(a) || !isObject(b)) return b;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const mine = own(out, k);
    out[k] = mine !== void 0 ? deepMerge(mine, v) : v;
  }
  return out;
}
function jsonLines(lines) {
  const out = [];
  for (const line2 of lines) {
    if (line2 === "") continue;
    const v = parseJson(line2);
    if (isObject(v)) out.push(v);
  }
  return out;
}
function parseJson(text) {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return void 0;
  }
}
function asText(v) {
  return typeof v === "string" ? v : toJson(v);
}

// plugin/scripts/src/cost/activity.ts
import { readFileSync as readFileSync3 } from "node:fs";

// plugin/scripts/src/core/cost-line.ts
function totalUsd(d) {
  return d.read + d.write + d.out;
}

// plugin/scripts/src/cost/format.ts
function fixed(x, digits) {
  if (!Number.isFinite(x)) return String(x);
  if (x < 0) {
    const s2 = fixed(-x, digits);
    return /[1-9]/.test(s2) ? "-" + s2 : s2;
  }
  const [mantissa, exponent] = exactParts(x);
  let num2 = mantissa * 10n ** BigInt(digits);
  let den = 1n;
  if (exponent >= 0) num2 <<= BigInt(exponent);
  else den <<= BigInt(-exponent);
  let q = num2 / den;
  const twice = num2 % den * 2n;
  if (twice > den || twice === den && q % 2n === 1n) q += 1n;
  const s = q.toString().padStart(digits + 1, "0");
  return digits === 0 ? s : s.slice(0, -digits) + "." + s.slice(-digits);
}
function exactParts(x) {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const biased = Number(bits >> 52n & 0x7ffn);
  const fraction = bits & (1n << 52n) - 1n;
  if (biased === 0) return [fraction, -1074];
  return [fraction | 1n << 52n, biased - 1075];
}
function round6(x) {
  return Number(fixed(x, 6));
}
function short(x) {
  return String(Number(x.toPrecision(6)));
}
function daysSince(s, today2) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return 1e5;
  const then = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = Date.UTC(today2.getUTCFullYear(), today2.getUTCMonth(), today2.getUTCDate());
  return Math.round((now - then) / 864e5);
}
function clockStamp(seconds, offset) {
  return new Date((seconds + offset) * 1e3).toISOString().slice(0, 19).replace("T", " ");
}
function hhmm(seconds, offset) {
  return clockStamp(seconds, offset).slice(11, 16);
}

// plugin/scripts/src/cost/activity.ts
var PLACEHOLDER = "__TDD_SDLC_ACTIVITY_DATA_BASE64__";
function agentLane(a) {
  const line2 = a.line;
  const cost2 = a.usd ? new RawNumber(fixed(totalUsd(a.usd), 6)) : null;
  return {
    lane: {
      id: line2.id ?? null,
      label: `${str(or(line2.agent, "agent"))} #${firstChars(str(line2.id), 8)}`,
      kind: "agent",
      agent_type: or(line2.agent, ""),
      model: or(line2.model, ""),
      parent: or(line2.parent, ""),
      plan: or(line2.plan, ""),
      started: or(line2.started, ""),
      ended: or(line2.ended, ""),
      assignment: or(line2.assignment, null),
      metrics: {
        turns: or(line2.turns, 0),
        peak_ctx: or(line2.peak_ctx, 0),
        active: or(line2.active, 0),
        cost_usd: cost2
      }
    },
    events: Array.isArray(line2.activity) ? line2.activity : []
  };
}
function sessionLane(session, window, events, why = "") {
  const label = `session ${session.slice(0, 8)}`;
  return {
    lane: {
      id: `session:${session}`,
      label: why === "" ? label : `${label} (activity not read: ${why})`,
      kind: "session",
      agent_type: "session",
      parent: "",
      started: window.from,
      ended: window.to
    },
    events: events.map(jsonObject)
  };
}
function itemTitles(agents, repoRoot, taskDir, taskName) {
  const named = agents.map((a) => field2(a.line.assignment, "work_file")).filter((f) => typeof f === "string" && f !== "");
  const files = [...new Set(named)].sort(textOrder);
  const titles = {};
  for (const wf of files) {
    let text = readText(`${repoRoot}/${wf}`);
    const marker = `/${taskName}/`;
    if (text === null && wf.includes(marker)) text = readText(`${taskDir}/${wf.slice(wf.indexOf(marker) + marker.length)}`);
    if (text === null) continue;
    for (const { id, title } of itemHeaders(text.split("\n").map((l) => l.replace(/\r/g, "")))) {
      const known = own(titles, wf);
      const items = isObject(known) ? known : titles[wf] = {};
      items[id] = firstChars(title, 120);
    }
  }
  return titles;
}
function readText(path) {
  try {
    return readFileSync3(path, "utf8");
  } catch {
    return null;
  }
}
function pageData(task3, offset, titles, lanes) {
  return {
    schema: 3,
    task: task3,
    offset,
    item_titles: titles,
    lanes: sortBy(lanes.map((l) => l.lane), (l) => [l.started, l.id]),
    events: sortBy(lanes.flatMap((l) => l.events), (e) => {
      const o = isObject(e) ? e : {};
      return [o.started, o.ended, o.lane, o.state, o.tool, o.call];
    })
  };
}
function pageOffset(agents) {
  const last = sortBy(agents.filter((a) => str(a.line.offset) !== ""), (a) => [a.line.ended]).at(-1);
  return last ? str(last.line.offset) : "+0000";
}
function fillTemplate(template, data) {
  const lines = template.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  const at = lines.indexOf(PLACEHOLDER);
  if (at < 0) return null;
  lines[at] = Buffer.from(toJson(data), "utf8").toString("base64");
  return lines.map((l) => l + "\n").join("");
}

// plugin/scripts/src/core/time.ts
var STAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/;
function utcStamp(d) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}
function epoch(s) {
  const [y, mo, d, h, mi, se] = STAMP.exec(s)?.slice(1).map(Number) ?? [];
  if (y === void 0 || mo === void 0) return -1;
  return Date.UTC(y, mo - 1, d, h, mi, se) / 1e3;
}
function offsetOf(d) {
  const minutes = -d.getTimezoneOffset();
  const a = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${pad2(Math.floor(a / 60))}${pad2(a % 60)}`;
}
function span(from, to) {
  const a = epoch(from);
  const b = epoch(to);
  return a < 0 || b < 0 ? 0 : Math.max(b - a, 0);
}
function active(seconds, idle) {
  let gap = 0;
  for (const [from, to] of idle) {
    const a = epoch(from);
    const b = epoch(to);
    if (a >= 0 && b > a) gap += b - a;
  }
  return Math.max(seconds - gap, 0);
}

// plugin/scripts/src/cost/pricing-pages.ts
import { spawnSync } from "node:child_process";
var PRICING_PAGE = "https://platform.claude.com/docs/en/about-claude/pricing.md";
var MODELS_PAGE = "https://platform.claude.com/docs/en/models/overview.md";
function curlFetcher(url) {
  return curlResult(spawnSync("curl", ["-fsSL", "--max-time", "10", url], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
}
function curlResult(r) {
  if (r.error?.code === "ENOENT" || r.status === 127) return { error: "curl is not installed" };
  if (r.error) return { error: r.error.message };
  if (r.status !== 0) return { error: (r.stderr ?? "").replace(/\n.*/s, "").replace(/\r$/, "") };
  return { text: r.stdout };
}
function fetchRows(fetcher) {
  const pricing2 = fetcher(PRICING_PAGE);
  if ("error" in pricing2) return { error: pricing2.error || "curl failed on the pricing page" };
  const models = fetcher(MODELS_PAGE);
  if ("error" in models) return { error: models.error || "curl failed on the models page" };
  const rows = parsePages(pricing2.text, models.text);
  return rows.length ? { rows } : { error: "no model table on the pricing page" };
}
var DEFAULT_MULTIPLIERS = { cacheRead: 0.1, write5m: 1.25, write1h: 2 };
function cells(line2) {
  return line2.replace(/^[ \t]*\|/, "").replace(/\|[ \t]*$/, "").split("|").map((c) => c.trim());
}
function modelName(cell2) {
  return cell2.replace(/ *\(.*$/, "").replace(/[*`]/g, "").trim();
}
function derivedId(name) {
  return name.toLowerCase().replace(/[. ]+/g, "-");
}
function dollars(cell2) {
  const m = /\$([0-9]+(\.[0-9]+)?)/.exec(cell2 ?? "");
  return m ? Number(m[1]) : null;
}
function windowOf(cell2) {
  const m = /([0-9]+(\.[0-9]+)?)[ ]*([MK])/.exec(cell2);
  if (!m) return null;
  return Math.trunc(Number(m[1]) * (m[3] === "M" ? 1e6 : 1e3));
}
function backticked(cell2) {
  return /`([^`]+)`/.exec(cell2)?.[1] ?? "";
}
var isRow = (line2) => /^[ \t]*\|/.test(line2);
function parsePages(pricingPage, modelsPage) {
  const lines = [...pricingPage.split("\n"), ...modelsPage.split("\n")].map((l) => l.replace(/\r$/, ""));
  const priced = [];
  const ids = /* @__PURE__ */ new Map();
  const aliases = /* @__PURE__ */ new Map();
  const windows = /* @__PURE__ */ new Map();
  let col = { input: 0, output: 0, c5: 0, c1: 0, hit: 0 };
  let inPricing = false;
  let skipRule = false;
  let inModels = false;
  let names = [];
  for (const line2 of lines) {
    if (isRow(line2) && /base input/.test(line2.toLowerCase())) {
      col = { input: 0, output: 0, c5: 0, c1: 0, hit: 0 };
      cells(line2).forEach((h, i) => {
        const l = h.toLowerCase();
        if (/base input/.test(l)) col.input = i + 1;
        else if (/5m cache write/.test(l)) col.c5 = i + 1;
        else if (/1h cache write/.test(l)) col.c1 = i + 1;
        else if (/cache hit/.test(l)) col.hit = i + 1;
        else if (/^output/.test(l)) col.output = i + 1;
      });
      inPricing = col.input > 0 && col.output > 0;
      skipRule = true;
      continue;
    }
    if (inPricing && isRow(line2)) {
      if (skipRule) {
        skipRule = false;
        continue;
      }
      const c = cells(line2);
      const at = (i) => i ? c[i - 1] : void 0;
      const [first] = c;
      if (first === void 0) continue;
      const name = modelName(first);
      const input = dollars(at(col.input));
      const output = dollars(at(col.output));
      if (name === "" || input === null || output === null || input === 0) continue;
      const ratio = (i) => {
        const d = dollars(at(i));
        return d === null ? null : Number(short(d / input));
      };
      priced.push({ name, input, output, cr: ratio(col.hit), c5: ratio(col.c5), c1: ratio(col.c1) });
      continue;
    }
    if (inPricing) inPricing = false;
    if (isRow(line2) && /Claude/.test(line2) && /feature/.test(line2.toLowerCase())) {
      names = cells(line2).map(modelName);
      inModels = true;
      continue;
    }
    if (inModels && isRow(line2)) {
      const [label, ...values] = cells(line2);
      if (label === void 0) continue;
      const l = label.toLowerCase();
      for (const [i, cell2] of values.entries()) {
        const name = names[i + 1] ?? "";
        if (/claude api id/.test(l)) ids.set(name, backticked(cell2));
        else if (/claude api alias/.test(l)) aliases.set(name, backticked(cell2));
        else if (/context window/.test(l)) windows.set(name, windowOf(cell2));
      }
      continue;
    }
    if (inModels) inModels = false;
  }
  const rows = [];
  for (const p of priced) {
    const id = ids.get(p.name) || derivedId(p.name);
    const row = { input: p.input, output: p.output, cacheRead: p.cr, write5m: p.c5, write1h: p.c1, window: windows.get(p.name) ?? null };
    rows.push({ id, ...row });
    const alias = aliases.get(p.name) ?? "";
    if (alias && alias !== id) rows.push({ id: alias, ...row });
  }
  return rows;
}
function rowsToModels(rows, bundled) {
  const fetched = {};
  for (const r of rows) {
    const m = { input: r.input, output: r.output };
    if (r.cacheRead !== null && r.cacheRead !== DEFAULT_MULTIPLIERS.cacheRead) m.cache_read = r.cacheRead;
    if (r.write5m !== null && r.write5m !== DEFAULT_MULTIPLIERS.write5m) m.cache_write_5m = r.write5m;
    if (r.write1h !== null && r.write1h !== DEFAULT_MULTIPLIERS.write1h) m.cache_write_1h = r.write1h;
    if (r.window !== null) m.window = r.window;
    fetched[r.id] = m;
  }
  return deepMerge(or(bundled.models, {}), fetched);
}

// plugin/scripts/src/cost/rates-cache.ts
import { existsSync as existsSync4, mkdirSync, readFileSync as readFileSync4 } from "node:fs";
import { dirname as dirname2 } from "node:path";

// plugin/scripts/src/cost/rates.ts
function bareId(id) {
  return id.replace(/-[0-9]{8}$/, "");
}
function price(table2, model, t) {
  const r = table2.get(model) ?? table2.get(bareId(model));
  if (!r) return null;
  return {
    read: round6((t.input + t.cacheRead * r.cacheRead) * r.input / 1e6),
    write: round6((t.cache5m * r.write5m + t.cache1h * r.write1h) * r.input / 1e6),
    out: round6(t.output * r.output / 1e6),
    window: r.window
  };
}
function rateTable(rates) {
  const table2 = /* @__PURE__ */ new Map();
  const models = isObject(rates.models) ? rates.models : {};
  for (const [id, m] of Object.entries(models)) {
    if (!isObject(m) || m.missing !== void 0 && m.missing !== null) continue;
    table2.set(id, {
      input: Number(or(m.input, 0)),
      output: Number(or(m.output, 0)),
      cacheRead: Number(or(m.cache_read, DEFAULT_MULTIPLIERS.cacheRead)),
      write5m: Number(or(m.cache_write_5m, DEFAULT_MULTIPLIERS.write5m)),
      write1h: Number(or(m.cache_write_1h, DEFAULT_MULTIPLIERS.write1h)),
      window: m.window === void 0 || m.window === null ? "" : String(m.window)
    });
  }
  return table2;
}

// plugin/scripts/src/cost/rates-cache.ts
function readObject(path) {
  try {
    const v = parseJson(readFileSync4(path, "utf8"));
    return isObject(v) ? v : null;
  } catch {
    return null;
  }
}
function currentRates(files) {
  const bundled = readObject(files.bundled) ?? {};
  const cache = existsSync4(files.cache) ? readObject(files.cache) : null;
  if (!cache) return bundled;
  return { ...cache, models: deepMerge(or(bundled.models, {}), or(cache.models, {})) };
}
function writeJson(path, value) {
  try {
    mkdirSync(dirname2(path), { recursive: true });
    writeAtomic(path, JSON.stringify(value, null, 2) + "\n");
    return "";
  } catch (e) {
    return reason(e) || "unknown error";
  }
}
function hasRate(rates, id) {
  const models = isObject(rates.models) ? rates.models : {};
  const priced = (m) => isObject(m) && (m.missing === void 0 || m.missing === null);
  return priced(own(models, id)) || priced(own(models, bareId(id)));
}
function missingSince(rates, id) {
  const models = isObject(rates.models) ? rates.models : {};
  const m = own(models, id);
  return isObject(m) ? onlyString(m.missing) : "";
}
function shouldFetch(rates, needed, today2) {
  const fetched = onlyString(rates.fetched);
  const failed = onlyString(rates.fetch_failed);
  if (failed && daysSince(failed, today2) <= 1) return false;
  for (const id of needed) {
    if (hasRate(rates, id)) continue;
    const since = missingSince(rates, id);
    if (!since || daysSince(since, today2) > 1) return true;
  }
  const stamp2 = fetched || failed;
  return !stamp2 || daysSince(stamp2, today2) > 7;
}
function ensureRates(files, needed, fetcher, now) {
  let rates = currentRates(files);
  let failed = onlyString(rates.fetch_failed);
  if (shouldFetch(rates, needed, now)) {
    const result = fetchIntoCache(files, needed, fetcher, now);
    if ("error" in result) {
      failed = `${utcStamp(now)} ${result.error}`;
      writeJson(files.cache, { ...currentRates(files), fetch_failed: failed });
    } else {
      failed = "";
    }
    rates = currentRates(files);
  }
  const fetched = onlyString(rates.fetched);
  const dated = onlyString((readObject(files.bundled) ?? {}).dated);
  const why = failed && daysSince(failed, now) <= 1 ? ` (fetching current rates failed: ${failed.slice(failed.indexOf(" ") + 1)})` : "";
  let line2;
  if (fetched && !failed) line2 = `Rates: fetched ${fetched.split("T")[0]}.`;
  else if (fetched) line2 = `Rates: cached copy from ${fetched.split("T")[0]}${why}.`;
  else line2 = `Rates: the plugin's table, dated ${dated || "unknown"}${why}.`;
  return { line: line2, table: rateTable(rates) };
}
function fetchIntoCache(files, needed, fetcher, now) {
  const rows = fetchRows(fetcher);
  if ("error" in rows) return rows;
  const today2 = utcStamp(now).replace(/T.*/s, "");
  const models = rowsToModels(rows.rows, readObject(files.bundled) ?? {});
  for (const id of needed) {
    const known = or(own(models, id), null) !== null || or(own(models, bareId(id)), null) !== null;
    if (!known) models[id] = { missing: today2 };
  }
  const cache = { dated: today2, fetched: utcStamp(now), fetch_failed: null, models };
  const why = writeJson(files.cache, cache);
  return why === "" ? { ok: true } : { error: `could not write the cache: ${why}` };
}

// plugin/scripts/src/cost/refresh-pricing.ts
function modelLine(id, m) {
  return `    ${toJson(id)}:${toJson(m)}`.replace(/:/g, ": ").replace(/,/g, ", ");
}
function refreshPricing(io, files, fetcher, now) {
  const rows = fetchRows(fetcher);
  if ("error" in rows) die(`fetching current rates failed: ${rows.error}`, 1);
  const bundled = readObject(files.bundled);
  if (!bundled) die(`could not parse ${files.bundled}`, 1);
  const before = isObject(bundled.models) ? bundled.models : {};
  const after = rowsToModels(rows.rows, bundled);
  const entries2 = Object.entries(after).map(([id, m]) => modelLine(id, m)).join(",\n");
  const source = toJson(bundled.source).replace('","', '",\n             "');
  const content = `{
  "dated": "${utcStamp(now).split("T")[0]}",
  "source": ${source},
  "models": {
${entries2}
  }
}
`;
  try {
    writeAtomic(files.bundled, content);
  } catch (e) {
    die(`could not write ${files.bundled}: ${reason(e)}`);
  }
  io.out(fromRoot(io, files.bundled));
  for (const id of Object.keys(after)) if (!(id in before)) io.out(`  added    ${id}`);
  for (const id of Object.keys(after)) {
    if (id in before && compare(before[id], after[id]) !== 0) io.out(`  changed  ${id}`);
  }
  return 0;
}

// plugin/scripts/src/cost/agents.ts
function latestPerAgent(lines) {
  const byId = /* @__PURE__ */ new Map();
  for (const line2 of lines) {
    if (or(line2.id, null) === null) continue;
    byId.set(asText(line2.id), line2);
  }
  return [...byId.values()].map((line2) => ({ line: line2, started: line2.started })).sort((a, b) => compare(a.started, b.started)).map((x) => x.line);
}
function isCurrent(line2) {
  const tokens2 = line2.tokens;
  return [line2.turns, tokenField(tokens2, "cache_create_5m"), tokenField(tokens2, "cache_create_1h"), line2.peak_ctx, line2.offset].every((v) => v !== void 0 && v !== null);
}
function tokenField(tokens2, key) {
  return field2(tokens2, key);
}
function dollarField(usd, key) {
  return field2(usd, key);
}
function tokensOf(line2) {
  const t = line2.tokens;
  return {
    input: num(tokenField(t, "input")),
    output: num(tokenField(t, "output")),
    cache5m: num(tokenField(t, "cache_create_5m")),
    cache1h: num(tokenField(t, "cache_create_1h")),
    cacheRead: num(tokenField(t, "cache_read"))
  };
}
function agentOf(line2, table2) {
  const tokens2 = tokensOf(line2);
  const model = str(line2.model);
  const lineWindow = str(line2.window);
  let usd = null;
  let window;
  const host = line2.usd;
  if (host !== void 0 && host !== null) {
    const read = dollarField(host, "read");
    if (read !== void 0 && read !== null) usd = { read: num(read), write: num(dollarField(host, "write")), out: num(dollarField(host, "out")) };
    window = lineWindow;
  } else {
    const priced = price(table2, model, tokens2);
    if (priced) usd = { read: priced.read, write: priced.write, out: priced.out };
    window = priced?.window || lineWindow;
  }
  const idle = Array.isArray(line2.idle) ? line2.idle : [];
  return {
    line: line2,
    id: str(line2.id),
    started: str(line2.started),
    ended: str(line2.ended),
    agent: str(line2.agent),
    model,
    tokens: tokens2,
    turns: num(line2.turns),
    peak: num(line2.peak_ctx),
    offset: str(line2.offset),
    usd,
    window,
    seconds: num(line2.seconds),
    plan: str(line2.plan),
    active: num(or(line2.active, or(line2.seconds, 0))),
    idle: idle.filter((w) => Array.isArray(w) && w.length === 2 && w.every((x) => typeof x === "string"))
  };
}

// plugin/scripts/src/core/session-map-file.ts
import { mkdirSync as mkdirSync2, readFileSync as readFileSync5, writeFileSync as writeFileSync2 } from "node:fs";
function sessionsDir(gitDir2) {
  return `${gitDir2}/tdd-sdlc/sessions`;
}
function readMapping(gitDir2, session) {
  let lines;
  try {
    lines = linesOf(readFileSync5(nativePath(`${sessionsDir(gitDir2)}/${session}`), "utf8"));
  } catch {
    return null;
  }
  const [task3 = "", transcript = "", first = "", latest = "", offset = ""] = lines;
  return { task: task3, transcript, first, latest, offset };
}
function writeMapping(gitDir2, session, m) {
  const dir = nativePath(sessionsDir(gitDir2));
  try {
    mkdirSync2(dir, { recursive: true });
  } catch {
    return false;
  }
  try {
    writeFileSync2(`${dir}/${session}`, [m.task, m.transcript, m.first, m.latest, m.offset].map((l) => `${l}
`).join(""));
  } catch {
  }
  return true;
}

// plugin/scripts/src/core/transcript.ts
import { closeSync as closeSync2, openSync as openSync2, readSync as readSync2, statSync as statSync2 } from "node:fs";

// plugin/scripts/src/core/transcript-events.ts
function resumes(timed) {
  const first = timed.findIndex((r) => r.type === "user");
  if (first < 0) return [];
  const out = [];
  timed.forEach((r, i) => {
    const before = timed[i - 1];
    if (i > first && before !== void 0 && r.type === "user" && typeof field2(r.message, "content") === "string") {
      out.push([before, r]);
    }
  });
  return out;
}
var NotUtc = class extends Error {
};
function epochStrict(v) {
  const s = asText(v).replace(/\.[0-9]+Z$/, "Z");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s)) throw new NotUtc(`not a UTC timestamp: ${s}`);
  return epoch(s);
}
function isoOf(seconds) {
  return utcStamp(new Date(seconds * 1e3));
}
var SUMMARY_CHARS = 500;
function cleanSummary(v) {
  return firstChars(asText(v).replace(/[\r\n\t ]+/g, " "), SUMMARY_CHARS);
}
function contentBlocks(row) {
  const content = field2(row.message, "content");
  return Array.isArray(content) ? content.filter(isObject) : [];
}
function toolSummary(input) {
  const i = or(input, {});
  if (!isObject(i)) return null;
  for (const key of ["command", "file_path", "path", "description", "prompt"]) {
    if (typeof i[key] === "string") return cleanSummary(i[key]);
  }
  return cleanSummary(Object.keys(i).length > 0 ? toJson(i) : "");
}
function clipped(e, from, to) {
  const started = e.started < from ? from : e.started;
  const ended = e.ended > to ? to : e.ended;
  const a = epochStrict(started);
  const b = epochStrict(ended);
  if (a >= b) return null;
  return { ...e, started, ended, seconds: b - a };
}
function transcriptEvents(rows, lane, from, to) {
  const timed = rows.filter((r) => typeof r.timestamp === "string");
  const all = [
    ...modelTurns(timed, lane, from, to),
    ...toolCalls(timed, lane, from, to),
    ...resumeGaps(timed, lane, from, to)
  ];
  const unique = uniqueBy(all, (e) => [e.lane, e.state, e.tool, e.started, e.ended, e.summary]);
  return sortBy(unique, (e) => [e.started, e.ended, e.state, e.tool]);
}
function eventsOrNone(read) {
  try {
    return { events: read(), why: null };
  } catch (e) {
    return { events: [], why: e instanceof NotUtc ? null : reason(e) };
  }
}
var PAUSE_AFTER_SECONDS = 10 * 60;
function modelTurns(rows, lane, from, to) {
  const out = [];
  let input = null;
  let answered = true;
  for (const row of rows) {
    if (row.type === "user") {
      input = row;
      answered = false;
      continue;
    }
    if (row.type !== "assistant") continue;
    const turn = answered ? null : input;
    answered = true;
    if (turn === null) continue;
    const e = clipped({
      lane,
      state: "model",
      tool: "",
      summary: cleanSummary(or(field2(row.message, "model"), "model turn")),
      started: turn.timestamp,
      ended: row.timestamp,
      incomplete: false
    }, from, to);
    if (!e) continue;
    if (e.seconds > PAUSE_AFTER_SECONDS) {
      e.state = "paused";
      e.summary = "Long gap between input and response; model activity was not observed";
    }
    out.push(e);
  }
  return out;
}
function toolCalls(rows, lane, from, to) {
  const answers = /* @__PURE__ */ new Map();
  rows.forEach((row, i) => {
    const ids = new Set(contentBlocks(row).filter((b) => b.type === "tool_result" && typeof b.tool_use_id === "string").map((b) => b.tool_use_id));
    for (const id of ids) answers.set(id, [...answers.get(id) ?? [], i]);
  });
  const out = [];
  rows.forEach((row, i) => {
    for (const tool of contentBlocks(row)) {
      if (tool.type !== "tool_use" || typeof tool.id !== "string") continue;
      const summary = toolSummary(tool.input ?? null);
      if (summary === null) continue;
      const at = (answers.get(tool.id) ?? []).find((k) => k > i);
      const answer = at === void 0 ? void 0 : rows[at];
      const complete = answer !== void 0 && epochStrict(answer.timestamp) > epochStrict(row.timestamp);
      const name = str(tool.name);
      const e = clipped({
        lane,
        state: toolState(complete, name),
        tool: cleanSummary(or(tool.name, "Unknown tool")),
        summary,
        call: tool.id,
        started: row.timestamp,
        ended: complete ? answer.timestamp : isoOf(epochStrict(row.timestamp) + 1),
        incomplete: !complete
      }, from, to);
      if (e) out.push(e);
    }
  });
  return uniqueBy(out, (e) => [e.call]);
}
var DELEGATING_TOOL = /^(Agent|Task|TaskOutput)$/;
function toolState(complete, name) {
  if (!complete) return "unknown";
  return DELEGATING_TOOL.test(name) ? "waiting" : "tool";
}
function resumeGaps(rows, lane, from, to) {
  const out = [];
  for (const [before, resume] of resumes(rows)) {
    if (before.timestamp === "") continue;
    const e = clipped({
      lane,
      state: "paused",
      tool: "",
      summary: "waiting for resume",
      started: before.timestamp,
      ended: resume.timestamp,
      incomplete: false
    }, from, to);
    if (e) out.push(e);
  }
  return out;
}

// plugin/scripts/src/core/transcript.ts
var NANO_AIU_PER_DOLLAR = 1e11;
function isCopilotLog(firstLine) {
  return firstLine.includes('"producer":"copilot-agent"');
}
function isCopilotFile(path) {
  const buffer = Buffer.alloc(65536);
  let fd = -1;
  try {
    fd = openSync2(path, "r");
    return isCopilotLog(buffer.toString("utf8", 0, readSync2(fd, buffer, 0, buffer.length, 0)).replace(/\n.*/s, ""));
  } catch {
    return false;
  } finally {
    if (fd >= 0) closeSync2(fd);
  }
}
function readTranscript(io, session, path) {
  io.err(`reading session ${session.slice(0, 8)}: ${Math.floor(statSync2(path).size / 1048576)} MB`);
  let copilot2 = null;
  const rows = [];
  for (const line2 of linesOfFile(path)) {
    copilot2 ??= isCopilotLog(line2);
    const v = parseJson(line2);
    if (!isObject(v)) continue;
    const row = copilot2 ? copilotCall(v) : slimLine(v);
    if (row) rows.push(row);
  }
  return { rows, copilot: copilot2 ?? false };
}
function slimLine(v) {
  if (typeof v.timestamp !== "string") return null;
  const m = v.message;
  let message = m ?? null;
  if (isObject(m)) {
    let content = m.content ?? null;
    if (typeof content === "string") content = "";
    else if (Array.isArray(content)) content = content.flatMap(slimBlock);
    message = { id: m.id ?? null, model: m.model ?? null, usage: m.usage ?? null, content };
  }
  return { type: v.type ?? null, timestamp: v.timestamp, message };
}
function slimBlock(b) {
  if (!isObject(b)) return [b];
  if (b.type === "tool_use") return [{ type: b.type, id: b.id ?? null, name: b.name ?? null, input: b.input ?? null }];
  if (b.type === "tool_result") return [{ type: b.type, tool_use_id: b.tool_use_id ?? null }];
  return [];
}
function copilotCall(v) {
  if (v.type !== "session.usage_record" || v.agentId !== void 0 && v.agentId !== null) return null;
  const u = copilotUsageOf(v);
  const details = field2(u.copilotUsage, "tokenDetails");
  return {
    type: "assistant",
    timestamp: v.timestamp ?? null,
    window: u.maxPromptTokens ?? null,
    usd: details === void 0 || details === null ? null : jsonObject(copilotDollars(u)),
    message: { id: v.id ?? null, model: u.model ?? null, usage: claudeUsage(copilotTokens(u)) }
  };
}
function usageOf(row) {
  const u = field2(field2(row, "message"), "usage");
  return isObject(u) ? u : {};
}
function cacheWrites(u) {
  const cc = u.cache_creation;
  return { cache5m: cacheWrite5m(u, cc), cache1h: num(field2(cc, "ephemeral_1h_input_tokens")) };
}
function cacheWrite5m(u, cc) {
  const split = field2(cc, "ephemeral_5m_input_tokens");
  if (or(split, null) !== null) return num(split);
  return isObject(cc) ? 0 : num(u.cache_creation_input_tokens);
}
function contextOf(u) {
  const w = cacheWrites(u);
  return num(u.input_tokens) + w.cache5m + w.cache1h + num(u.cache_read_input_tokens);
}
function groupByMessage(rows) {
  const byMessage = /* @__PURE__ */ new Map();
  rows.forEach((row, i) => {
    const id = or(field2(field2(row, "message"), "id"), null);
    byMessage.set(id === null ? `line-${i}` : `id-${toJson(id)}`, { key: id ?? `line-${i}`, row });
  });
  return [...byMessage.values()];
}
function tokenTotals(usages) {
  const sum2 = (f) => usages.reduce((s, u) => s + f(u), 0);
  return {
    input: sum2((u) => num(u.input_tokens)),
    output: sum2((u) => num(u.output_tokens)),
    cache5m: sum2((u) => cacheWrites(u).cache5m),
    cache1h: sum2((u) => cacheWrites(u).cache1h),
    cacheRead: sum2((u) => num(u.cache_read_input_tokens))
  };
}
function copilotUsageOf(row) {
  const u = field2(row.data, "usage");
  return isObject(u) ? u : {};
}
function copilotTokens(u) {
  const cacheRead = num(u.cacheReadTokens);
  const cacheWrite = num(u.cacheWriteTokens);
  return {
    input: Math.max(num(u.inputTokens) - cacheRead - cacheWrite, 0),
    output: num(u.outputTokens),
    cacheRead,
    cacheWrite,
    long: num(or(u.cacheTtlSeconds, 300)) >= 3600
  };
}
function claudeUsage(t) {
  const ttl = t.long ? "ephemeral_1h_input_tokens" : "ephemeral_5m_input_tokens";
  return {
    input_tokens: t.input,
    output_tokens: t.output,
    cache_read_input_tokens: t.cacheRead,
    cache_creation: { [ttl]: t.cacheWrite }
  };
}
function copilotNano(u) {
  const details = field2(u.copilotUsage, "tokenDetails");
  const of = (types) => {
    let sum2 = 0;
    for (const d of Array.isArray(details) ? details : []) {
      if (!types.includes(onlyString(field2(d, "tokenType")))) continue;
      const size = num(field2(d, "batchSize"));
      const nano = size > 0 ? num(field2(d, "tokenCount")) * num(field2(d, "costPerBatch")) / size : 0;
      if (Number.isFinite(nano)) sum2 += nano;
    }
    return sum2;
  };
  return { read: of(["input", "cache_read"]), write: of(["cache_write"]), out: of(["output"]) };
}
function copilotDollars(u) {
  const n = copilotNano(u);
  return { read: n.read / NANO_AIU_PER_DOLLAR, write: n.write / NANO_AIU_PER_DOLLAR, out: n.out / NANO_AIU_PER_DOLLAR };
}
var sum = (xs) => xs.reduce((a, b) => a + b, 0);
var peak = (xs) => xs.reduce((a, b) => Math.max(a, b), 0);
var timestamps = (rows) => rows.filter((r) => or(r.timestamp, null) !== null);
var stamp = (r) => payloadText(r?.timestamp);
function agentUsage(rows) {
  const assistant = rows.filter((r) => r.type === "assistant");
  const messages = groupByMessage(assistant).map((m) => usageOf(m.row));
  const tokens2 = tokenTotals(messages);
  const timed = timestamps(rows);
  return {
    input: tokens2.input,
    output: tokens2.output,
    cacheRead: tokens2.cacheRead,
    cacheCreate5m: tokens2.cache5m,
    cacheCreate1h: tokens2.cache1h,
    turns: messages.length,
    peakCtx: peak(messages.map(contextOf)),
    model: payloadText(field2(assistant[assistant.length - 1]?.message, "model")),
    started: stamp(timed[0]),
    ended: stamp(timed[timed.length - 1]),
    // The pairs are kept as found, an empty or reversed one too; `active` counts only a forward one.
    idle: resumes(timed).map(([before, resume]) => [stamp(before), stamp(resume)]),
    usd: null,
    window: null
  };
}
function copilotUsage(rows, id) {
  const own2 = rows.filter((r) => r.agentId === id);
  const calls = own2.filter((r) => r.type === "session.usage_record").map(copilotUsageOf);
  const tokens2 = tokenTotals(calls.map((u) => claudeUsage(copilotTokens(u))));
  const nano = calls.map(copilotNano);
  const priced = calls.length > 0 && calls.every((u) => or(field2(u.copilotUsage, "tokenDetails"), null) !== null);
  const timed = timestamps(own2);
  const last = calls[calls.length - 1];
  return {
    input: tokens2.input,
    output: tokens2.output,
    cacheRead: tokens2.cacheRead,
    cacheCreate5m: tokens2.cache5m,
    cacheCreate1h: tokens2.cache1h,
    turns: calls.length,
    // inputTokens holds the cache read and write; the report's contextOf counts them apart.
    peakCtx: peak(calls.map((u) => num(u.inputTokens))),
    model: payloadText(last?.model),
    started: stamp(timed[0]),
    ended: stamp(timed[timed.length - 1]),
    idle: [],
    // Summed in nano-AIU and divided once; the report divides each call.
    usd: priced ? {
      read: sum(nano.map((d) => d.read)) / NANO_AIU_PER_DOLLAR,
      write: sum(nano.map((d) => d.write)) / NANO_AIU_PER_DOLLAR,
      out: sum(nano.map((d) => d.out)) / NANO_AIU_PER_DOLLAR
    } : null,
    window: last ? or(last.maxPromptTokens, null) : null
  };
}

// plugin/scripts/src/cost/sessions.ts
function sessionIds(lines) {
  const ids = /* @__PURE__ */ new Set();
  for (const line2 of lines) if (typeof line2.session === "string" && line2.session !== "") ids.add(line2.session);
  return [...ids].sort((a, b) => compare(a, b));
}
function lastEnded(lines, session) {
  const ends = lines.filter((l) => l.session === session && typeof l.ended === "string").map((l) => l.ended);
  return ends.sort((a, b) => compare(a, b)).pop() ?? "";
}
function sessionWindow(gitDir2, session, lines) {
  const map = gitDir2 === null ? null : readMapping(gitDir2, session);
  if (map === null) return null;
  const transcript = nativePath(map.transcript);
  const from = map.first;
  const to = map.latest || lastEnded(lines, session);
  if (!isFileAt(transcript) || from === "" || to === "") return null;
  return { transcript, from, to, offset: map.offset };
}
function sumOrNull(values) {
  const present = values.filter((v) => v !== void 0 && v !== null);
  return present.length ? present.reduce((s, v) => s + num(v), 0) : null;
}
function sessionUsage(rows, from, to) {
  const lo = from.slice(0, 19);
  const hi = to.slice(0, 19);
  const inWindow = rows.filter((r) => {
    if (r.type !== "assistant") return false;
    const t = str(r.timestamp).slice(0, 19);
    return t >= lo && t <= hi;
  });
  const messages = groupByMessage(inWindow).sort((a, b) => compare(a.key, b.key)).map((x) => x.row).filter((row) => contextOf(usageOf(row)) + num(usageOf(row).output_tokens) > 0);
  const byModel = /* @__PURE__ */ new Map();
  for (const row of messages) {
    const model = str(field2(field2(row, "message"), "model"));
    byModel.set(model, [...byModel.get(model) ?? [], row]);
  }
  return [...byModel.keys()].sort((a, b) => compare(a, b)).map((model) => {
    const group = byModel.get(model);
    const usages = group.map(usageOf);
    const allPriced = group.every((r) => r.usd !== void 0 && r.usd !== null);
    const windows = group.map((r) => r.window).filter((w) => w !== void 0 && w !== null && w !== false);
    return {
      model,
      tokens: tokenTotals(usages),
      turns: group.length,
      peak: Math.max(0, ...usages.map(contextOf)),
      usd: allPriced ? {
        read: sumOrNull(group.map((r) => field2(r.usd, "read"))),
        write: sumOrNull(group.map((r) => field2(r.usd, "write"))),
        out: sumOrNull(group.map((r) => field2(r.usd, "out")))
      } : null,
      window: windows.length ? str(windows[windows.length - 1]) : ""
    };
  });
}
function sessionCost(id, window, usage, table2) {
  const total = { input: 0, output: 0, cache5m: 0, cache1h: 0, cacheRead: 0 };
  const usd = { read: 0, write: 0, out: 0 };
  let pricedAny = false;
  let turns = 0;
  let peak2 = -1;
  let peakWindow = "";
  const models = [];
  const unpriced = [];
  for (const u of usage) {
    for (const k of Object.keys(total)) total[k] += u.tokens[k];
    turns += u.turns;
    if (u.model && !models.includes(u.model)) models.push(u.model);
    const priced = u.usd ? { ...u.usd, window: u.window } : price(table2, u.model, u.tokens);
    if (!priced || priced.read === null) {
      if (u.model && !unpriced.includes(u.model)) unpriced.push(u.model);
    } else {
      pricedAny = true;
      usd.read = round6(usd.read + priced.read);
      usd.write = round6(usd.write + num(priced.write));
      usd.out = round6(usd.out + num(priced.out));
    }
    if (u.peak > peak2) {
      peak2 = u.peak;
      peakWindow = priced?.window || u.window;
    }
  }
  return {
    id,
    available: true,
    from: window.from,
    to: window.to,
    tokens: total,
    turns,
    peak: Math.max(peak2, 0),
    offset: window.offset,
    usd: pricedAny ? usd : null,
    window: peakWindow,
    models,
    unpriced
  };
}
function unavailableSession(id) {
  return {
    id,
    available: false,
    from: "",
    to: "",
    tokens: { input: 0, output: 0, cache5m: 0, cache1h: 0, cacheRead: 0 },
    turns: 0,
    peak: 0,
    offset: "",
    usd: null,
    window: "",
    models: [],
    unpriced: []
  };
}

// plugin/scripts/src/cost/intervals.ts
function merge(windows) {
  const sorted = [...windows].sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}
function idleOf(a) {
  const windows = [];
  for (const [from, to] of a.idle) {
    const x = epoch(from);
    const y = epoch(to);
    if (x >= 0 && y >= 0 && y > x) windows.push([x, y]);
  }
  return merge(windows);
}
function activeWindows(r) {
  const out = [];
  let cur = r.start;
  for (const [a, b] of r.idle) {
    if (a > cur) out.push([cur, a]);
    if (b > cur) cur = b;
  }
  if (r.end > cur) out.push([cur, r.end]);
  return out;
}
function runningTime(runs) {
  return merge(runs.flatMap(activeWindows)).reduce((s, [a, b]) => s + (b - a), 0);
}

// plugin/scripts/src/cost/summary.ts
function addModel(list, model) {
  if (model !== "" && !list.includes(model)) list.push(model);
}
function addToList(list, models) {
  if (models === "" || `,${list},`.includes(`,${models},`)) return list;
  return list === "" ? models : `${list},${models}`;
}
function sessionUsd(s) {
  return s.usd ? totalUsd(s.usd) : null;
}
function typeRows(runs) {
  const rows = /* @__PURE__ */ new Map();
  for (const r of runs) {
    let t = rows.get(r.a.agent);
    if (!t) {
      t = {
        type: r.a.agent,
        runs: [],
        readUsd: 0,
        writeUsd: 0,
        outUsd: 0,
        priced: false,
        unpriced: false,
        tokens: { input: 0, output: 0, write: 0, read: 0 },
        turns: 0,
        peak: 0,
        window: "",
        first: r.start,
        models: []
      };
      rows.set(r.a.agent, t);
    }
    t.runs.push(r);
    if (r.a.usd) {
      t.readUsd += r.a.usd.read;
      t.writeUsd += r.a.usd.write;
      t.outUsd += r.a.usd.out;
      t.priced = true;
    } else {
      t.unpriced = true;
    }
    t.tokens.input += r.a.tokens.input;
    t.tokens.output += r.a.tokens.output;
    t.tokens.write += r.a.tokens.cache5m + r.a.tokens.cache1h;
    t.tokens.read += r.a.tokens.cacheRead;
    t.turns += r.a.turns;
    if (r.a.peak >= t.peak) {
      t.peak = r.a.peak;
      t.window = r.a.window;
    }
    if (r.start < t.first) t.first = r.start;
    addModel(t.models, r.a.model);
  }
  return [...rows.values()].sort((x, y) => x.first - y.first);
}
function taskTotal(runs, ok) {
  let total = 0;
  let unpricedRows = 0;
  let unpricedModels = "";
  for (const r of runs) {
    if (r.usd !== null) total += r.usd;
    else {
      unpricedRows++;
      unpricedModels = addToList(unpricedModels, r.a.model);
    }
  }
  for (const s of ok) {
    const u = sessionUsd(s);
    if (u !== null) total += u;
    if (s.unpriced.length) {
      unpricedRows++;
      unpricedModels = addToList(unpricedModels, s.unpriced.join(","));
    }
  }
  let first = -1;
  for (const r of runs) if (first < 0 || r.start < first) first = r.start;
  for (const s of ok) if (first < 0 || epoch(s.from) < first) first = epoch(s.from);
  return { usd: total, unpricedRows, unpricedModels, first };
}
function planSums(runs) {
  const plans = /* @__PURE__ */ new Map();
  for (const r of runs) {
    if (r.a.plan === "") continue;
    let p = plans.get(r.a.plan);
    if (!p) {
      p = { n: 0, usd: 0, priced: false, unpriced: false, first: r.start, last: r.end };
      plans.set(r.a.plan, p);
    }
    p.n++;
    if (r.usd !== null) {
      p.usd += r.usd;
      p.priced = true;
    } else p.unpriced = true;
    if (r.start < p.first) p.first = r.start;
    if (r.end > p.last) p.last = r.end;
  }
  return [...plans.entries()].sort((x, y) => x[1].first - y[1].first);
}

// plugin/scripts/src/cost/render.ts
var ROUNDS_TO_MILLION = 999500;
function tokens(t) {
  if (t >= ROUNDS_TO_MILLION) return `${fixed(t / 1e6, 1)}M`;
  if (t >= 1e3) return `${Math.trunc(t / 1e3 + 0.5)}k`;
  return `${Math.trunc(t)}`;
}
function dollars2(u, starred = false) {
  return u === null ? DASH : `$${fixed(u, 2)}${starred ? "*" : ""}`;
}
function percent(u, total) {
  if (u === null || total <= 0) return DASH;
  return `${Math.trunc(u / total * 100 + 0.5)}%`;
}
function ofWindow(peak2, window) {
  const w = Number(window);
  if (window === "" || !(w > 0)) return DASH;
  return `${Math.trunc(peak2 / w * 100 + 0.5)}%`;
}
function duration(seconds) {
  const d = Math.max(seconds, 0);
  if (d < 60) return `${Math.trunc(d)}s`;
  return `${Math.trunc(d / 60 + 0.5)}m`;
}
function spanText(from, to) {
  return from < 0 || to < 0 ? "0s" : duration(to - from);
}
function planName(plan2) {
  return plan2.replace(/^docs\/[0-9]+-[^/]+\//, "");
}
function offsetSeconds(o) {
  const m = /^([+-])(\d\d)(\d\d)$/.exec(o);
  if (!m) return null;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60);
}
function sessionLabel(s, count2) {
  return count2 === 1 ? "session (own turns)" : `session ${s.id.slice(0, 8)} (own turns)`;
}
function renderReport(input) {
  const runs = input.agents.map((a) => ({
    a,
    start: epoch(a.started),
    end: epoch(a.ended),
    usd: a.usd ? totalUsd(a.usd) : null,
    idle: idleOf(a)
  }));
  const sessions = input.sessions;
  const ok = sessions.filter((s) => s.available);
  const offset = pickOffset(runs, ok);
  const types = typeRows(runs);
  const total = taskTotal(runs, ok);
  const out = [];
  const now = epoch(input.now);
  out.push(`# Cost \xB7 ${input.task}`, "");
  const zone = offset ? `${offset.name}, the latest record's offset` : "UTC, no offset recorded";
  out.push(`Written by \`scripts/cost/cost.sh report\` at ${clockStamp(now, offset?.seconds ?? 0)} (${zone}).`);
  out.push("Re-run the script rather than edit this file.");
  if (input.rates) out.push(input.rates);
  if (input.skipped > 0) {
    const one = input.skipped === 1;
    out.push(`${input.skipped} line${one ? "" : "s"} recorded before the format change ${one ? "is" : "are"} skipped.`);
  }
  costTable(out, input, sessions, types, total.usd);
  volumeTable(out, sessions, types);
  planTable(out, runs);
  totalTable(out, total, now, offset?.seconds ?? 0);
  return out;
}
function pickOffset(runs, ok) {
  let best = -1;
  let pick = "";
  for (const s of ok) {
    if (offsetSeconds(s.offset) === null) continue;
    if (epoch(s.to) > best) {
      best = epoch(s.to);
      pick = s.offset;
    }
  }
  if (pick === "") {
    best = -1;
    for (const r of runs) {
      if (offsetSeconds(r.a.offset) === null) continue;
      if (r.end > best) {
        best = r.end;
        pick = r.a.offset;
      }
    }
  }
  if (pick === "") return null;
  return { seconds: offsetSeconds(pick), name: `UTC${pick.slice(0, 3)}:${pick.slice(3, 5)}` };
}
function costTable(out, input, sessions, types, total) {
  out.push("", "## Cost", "");
  out.push("| agent | n | $ | % | read $ | write $ | out $ | time | model |");
  out.push("|-------|---|---|---|--------|---------|-------|------|-------|");
  for (const s of sessions) {
    const label = sessionLabel(s, sessions.length);
    if (!s.available) {
      out.push(`| ${label} | 1 | unavailable | | | | | unavailable | |`);
      continue;
    }
    const star = s.unpriced.length > 0;
    const u = sessionUsd(s);
    out.push(`| ${label} | 1 | ${dollars2(u, star)} | ${percent(u, total)} | ${dollars2(s.usd?.read ?? null, star)} | ${dollars2(s.usd?.write ?? null, star)} | ${dollars2(s.usd?.out ?? null, star)} | ${spanText(epoch(s.from), epoch(s.to))} | ${s.models.join(", ")} |`);
  }
  for (const t of types) {
    const p = (x) => t.priced ? x : null;
    const star = t.unpriced && t.priced;
    const u = p(t.readUsd + t.writeUsd + t.outUsd);
    out.push(`| ${t.type} | ${t.runs.length} | ${dollars2(u, star)} | ${percent(u, total)} | ${dollars2(p(t.readUsd), star)} | ${dollars2(p(t.writeUsd), star)} | ${dollars2(p(t.outUsd), star)} | ${duration(runningTime(t.runs))} | ${t.models.join(", ")} |`);
  }
  out.push("");
  if (input.pricedBy === "copilot") {
    out.push("- `$`: what Copilot CLI priced the calls at. It is not the bill: Copilot charges premium requests.");
    out.push("- `read $`, `write $`, `out $`: input and cache reads, cache writes, and output, at Copilot's");
    out.push("  per-token prices.");
  } else {
    out.push("- `$`: what the run would cost at API rates. On a subscription plan it is not a bill.");
    out.push("- `read $`: cache reads at the read multiplier (a tenth of the input rate, or less on some models),");
    out.push("  plus input at the input rate.");
    out.push("- `write $`: cache writes at 1.25\xD7 the input rate for the 5-minute TTL and 2\xD7 for the 1-hour one.");
    out.push("- `out $`: output at the output rate.");
    if (input.pricedBy === "mixed") out.push("- A row run on Copilot CLI carries the price Copilot recorded for its calls, not API rates.");
  }
  out.push("- `%`: the share of the task's total.");
  out.push("- `\u2014`: a row priced nowhere. `*`: a sum that leaves out an unpriced agent.");
}
function volumeTable(out, sessions, types) {
  out.push("", "## Volume", "");
  out.push("| agent | turns | input | output | cache write | cache read | peak ctx | of window |");
  out.push("|-------|-------|-------|--------|-------------|------------|----------|-----------|");
  for (const s of sessions) {
    const label = sessionLabel(s, sessions.length);
    if (!s.available) {
      out.push(`| ${label} | unavailable | | | | | | |`);
      continue;
    }
    const t = s.tokens;
    out.push(`| ${label} | ${s.turns} | ${tokens(t.input)} | ${tokens(t.output)} | ${tokens(t.cache5m + t.cache1h)} | ${tokens(t.cacheRead)} | ${tokens(s.peak)} | ${ofWindow(s.peak, s.window)} |`);
  }
  for (const t of types) {
    out.push(`| ${t.type} | ${t.turns} | ${tokens(t.tokens.input)} | ${tokens(t.tokens.output)} | ${tokens(t.tokens.write)} | ${tokens(t.tokens.read)} | ${tokens(t.peak)} | ${ofWindow(t.peak, t.window)} |`);
  }
  out.push("");
  out.push("- `cache read`: the conversation prefix, re-read from cache on each turn, not new tokens. It grows");
  out.push("  with roughly the square of the turn count.");
  out.push("- `peak ctx`: the largest one message's input + cache write + cache read, the most context the");
  out.push("  agent carried at once. A type's is its largest agent's.");
  out.push("- `of window`: `peak ctx` against the model's context window.");
}
function planTable(out, runs) {
  const sorted = planSums(runs);
  if (sorted.length === 0) return;
  out.push("", "| plan | agents | $ | time |", "|------|--------|---|------|");
  for (const [plan2, p] of sorted) {
    out.push(`| \`${planName(plan2)}\` | ${p.n} | ${dollars2(p.priced ? p.usd : null, p.unpriced && p.priced)} | ${spanText(p.first, p.last)} |`);
  }
}
function totalTable(out, total, now, offset) {
  const first = total.first < 0 ? now : total.first;
  const { unpricedRows, unpricedModels } = total;
  out.push("", "## Task total", "", "| $ | span |", "|---|------|");
  out.push(`| ${dollars2(total.usd, unpricedRows > 0)} | ${spanText(first, now)} (${hhmm(first, offset)} \u2192 ${hhmm(now, offset)}) |`);
  if (unpricedRows > 0) {
    out.push("", `* excludes ${unpricedRows} unpriced agent${unpricedRows === 1 ? "" : "s"} (${unpricedModels.replace(/,/g, ", ")})`);
  }
}

// plugin/scripts/src/cost/cost.ts
var USAGE = `Usage:
  <plugin>/scripts/cost/cost.sh report [--no-activity] [--activity-timeout <seconds>]
                                       [<task directory> | <cost.jsonl>]
  <plugin>/scripts/cost/cost.sh refresh-pricing

Commands:
  report           Read the task's review/cost.jsonl and write review/cost.md and activity.html beside it.
  refresh-pricing  Fetch the published rates and rewrite the plugin's own pricing.json, beside the
                   script, dated today. Run before a release.

Options of report:
  --no-activity                 Write cost.md only.
  --activity-timeout <seconds>  Give up on activity.html after this long; 300 by default. cost.md is
                                written first either way.

The task is named as a directory, as its review/cost.jsonl, or not at all when one task under docs/
carries a cost.jsonl. An archived task under docs/implemented/ is named explicitly.

Exit codes: 0 done, with or without activity.html - 1 no cost lines to report on, or the fetch failed -
2 bad usage - 70 an internal error.`;
function processEnv() {
  const cacheHome = nativePath(process.env.XDG_CACHE_HOME || join3(process.env.HOME || homedir(), ".cache"));
  return {
    costDir: slashed(join3(scriptsDir(), "cost")),
    cacheFile: join3(cacheHome, "tdd-sdlc", "pricing.json"),
    fetcher: curlFetcher,
    now: () => /* @__PURE__ */ new Date(),
    events: transcriptEvents
  };
}
function pricingFiles(env) {
  return { bundled: `${env.costDir}/pricing.json`, cache: env.cacheFile };
}
var cost = {
  run(io, argv) {
    return runCost(io, argv, processEnv());
  }
};
function runCost(io, argv, env) {
  const command = argv[0] ?? "";
  if (command === "") {
    io.out(USAGE);
    return 2;
  }
  if (command === "--help" || command === "-h") {
    io.out(USAGE);
    return 0;
  }
  const options2 = { target: "", activity: true, activityLimit: 300 };
  const args = argv.slice(1);
  for (let a = args.shift(); a !== void 0; a = args.shift()) {
    if (a === "-h" || a === "--help") {
      io.out(USAGE);
      return 0;
    }
    if (a === "--no-activity") {
      options2.activity = false;
    } else if (a === "--activity-timeout") {
      const n = args.shift() ?? "";
      if (!/^[0-9]+$/.test(n)) die("--activity-timeout takes a whole number of seconds");
      options2.activityLimit = Number(n);
    } else {
      if (options2.target !== "") die(`the task is named once: ${options2.target} and ${a}`);
      options2.target = a;
    }
  }
  const files = pricingFiles(env);
  if (command === "report") {
    const template = `${env.costDir}/activity-template.html`;
    if (!existsSync5(template)) die(`no activity template beside the script: ${template}`);
    if (!existsSync5(files.bundled)) die(`no pricing table beside the script: ${files.bundled}`);
    return report(io, options2, env);
  }
  if (command === "refresh-pricing") {
    if (!existsSync5(files.bundled)) die(`no pricing table beside the script: ${files.bundled}`);
    if (options2.target !== "") die("refresh-pricing takes no task");
    return refreshPricing(io, files, env.fetcher, env.now());
  }
  die(`unknown command '${command}' (try --help)`);
}
function absolute(io, path) {
  return slashed(resolve2(resolvePath(io, path)));
}
function findJsonl(io, given) {
  if (given !== "") {
    let jsonl;
    if (given.endsWith(".jsonl")) jsonl = given;
    else if (isDir(io, given)) jsonl = `${absolute(io, given)}/review/cost.jsonl`;
    else jsonl = `${given}/review/cost.jsonl`;
    if (!isFile(io, jsonl)) die(`no cost lines yet: ${fromRoot(io, jsonl)} does not exist`, 1);
    return absolute(io, jsonl);
  }
  return oneInFlight(io, {
    file: "review/cost.jsonl",
    depth: 3,
    noun: "task",
    none: `no <n>-<task>/review/cost.jsonl under ${io.repoRoot}/docs - name the task directory`,
    noneCode: 1,
    several: (count2, noun) => `docs/ holds ${count2} ${noun}s with cost lines - name one:`,
    item: (path) => `  ${fromRoot(io, path)}`
  });
}
function loadSessions(io, lines) {
  const dir = gitDir(io.repoRoot);
  return sessionIds(lines).map((id) => {
    const window = sessionWindow(dir, id, lines);
    if (!window) return { id, window, transcript: null, usage: [] };
    let transcript;
    try {
      transcript = readTranscript(io, id, window.transcript);
    } catch (e) {
      io.err(`session ${id.slice(0, 8)}: transcript not read: ${reason(e)}`);
      return { id, window: null, transcript: null, usage: [] };
    }
    return { id, window, transcript, usage: sessionUsage(transcript.rows, window.from, window.to) };
  });
}
function pricing(env, current, sessions, now) {
  const needed = /* @__PURE__ */ new Set();
  for (const line2 of current) {
    if ((line2.usd === void 0 || line2.usd === null) && typeof line2.model === "string" && line2.model !== "") needed.add(line2.model);
  }
  for (const s of sessions) for (const u of s.usage) if (!u.usd && u.model !== "") needed.add(u.model);
  const hostAny = current.some((l) => l.usd !== void 0 && l.usd !== null) || sessions.some((s) => s.transcript?.copilot);
  const hostAll = current.every((l) => l.usd !== void 0 && l.usd !== null);
  if (hostAny && needed.size === 0 && hostAll) {
    return { pricedBy: "copilot", line: "Rates: as Copilot CLI priced each call.", table: /* @__PURE__ */ new Map() };
  }
  const rates = ensureRates(pricingFiles(env), [...needed].sort(), env.fetcher, now);
  if (!hostAny) return { pricedBy: "rates", ...rates };
  return { pricedBy: "mixed", line: `${rates.line} Copilot CLI rows: as Copilot priced each call.`, table: rates.table };
}
function writeText(path, content) {
  try {
    writeAtomic(path, content);
  } catch (e) {
    die(`could not write ${path}: ${reason(e)}`);
  }
}
function report(io, options2, env) {
  const jsonl = findJsonl(io, options2.target);
  const reviewDir = dirname3(jsonl);
  const taskDir = dirname3(reviewDir);
  const taskName = basename2(taskDir);
  const now = env.now();
  const lines = jsonLines(readFileSync6(jsonl, "utf8").split("\n"));
  const latest = latestPerAgent(lines);
  const current = latest.filter(isCurrent);
  if (current.length === 0) die(`${fromRoot(io, jsonl)} holds no agent lines`, 1);
  const sessions = loadSessions(io, lines);
  const rates = pricing(env, current, sessions, now);
  const agents = current.map((line2) => agentOf(line2, rates.table));
  const costs = sessions.map((s) => s.window ? sessionCost(s.id, s.window, s.usage, rates.table) : unavailableSession(s.id));
  const md = renderReport({
    task: taskName,
    now: utcStamp(now),
    agents,
    sessions: costs,
    skipped: latest.length - current.length,
    rates: rates.line,
    pricedBy: rates.pricedBy
  });
  writeText(`${reviewDir}/cost.md`, md.map((l) => l + "\n").join(""));
  io.out(`${fromRoot(io, reviewDir)}/cost.md`);
  io.out(activityPage(io, options2, env, { jsonl, taskDir, taskName, agents, sessions }));
  io.out(rates.line);
  return 0;
}
function activityPage(io, options2, env, run2) {
  if (!options2.activity) return "activity.html not written: --no-activity";
  const deadline = Date.now() + options2.activityLimit * 1e3;
  io.err(`activity: agent lanes from ${fromRoot(io, run2.jsonl)}`);
  const lanes = run2.agents.map(agentLane);
  for (const s of run2.sessions) {
    if (!s.window || !s.transcript) continue;
    io.err(`activity: session ${s.id.slice(0, 8)}`);
    const { transcript, window } = s;
    const read = eventsOrNone(() => env.events(transcript.rows, `session:${s.id}`, window.from, window.to));
    if (read.why !== null) io.err(`session ${s.id.slice(0, 8)}: activity not read: ${read.why}`);
    lanes.push(sessionLane(s.id, s.window, read.events, read.why ?? ""));
    if (Date.now() >= deadline) {
      return `activity.html not written: session ${s.id.slice(0, 8)} ran past the ${options2.activityLimit}-second limit`;
    }
  }
  const titles = itemTitles(run2.agents, io.repoRoot, run2.taskDir, run2.taskName);
  const data = pageData(run2.taskName, pageOffset(run2.agents), titles, lanes);
  const page = fillTemplate(readFileSync6(`${env.costDir}/activity-template.html`, "utf8"), data);
  if (page === null) return "activity.html not written: the page could not be rendered";
  const target = `${dirname3(run2.jsonl)}/activity.html`;
  writeText(target, page);
  return fromRoot(io, target);
}

// plugin/scripts/src/formats/design-approval.ts
import { createHash } from "node:crypto";
function specHash(rawLines) {
  const first = rawLines.findIndex((l) => l.startsWith("## "));
  const body = first < 0 ? [] : rawLines.slice(first);
  const content = Buffer.from(body.map((l) => clean(l) + "\n").join(""), "utf8");
  const blob = Buffer.concat([Buffer.from(`blob ${content.length}\0`), content]);
  return createHash("sha1").update(blob).digest("hex").slice(0, 12);
}
function approvedLine(lines) {
  for (const line2 of lines) {
    const approved = /^\*\*Approved:\*\*[ \t\v\f\r]*(.*[^ \t\v\f\r])[ \t\v\f\r]*$/.exec(line2)?.[1];
    if (approved !== void 0) return approved;
  }
  return "";
}
function splitLast(s) {
  const i = s.lastIndexOf(", ");
  return i < 0 ? [s, s] : [s.slice(0, i), s.slice(i + 2)];
}
function today() {
  const d = /* @__PURE__ */ new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function checkApproved(io, spec4) {
  const raw2 = readRawLines(io, spec4);
  const line2 = approvedLine(raw2.map(clean));
  if (!line2) {
    die("not approved - the spec carries no **Approved:** line; plan-task writes it when started on the spec", 1);
  }
  const [who, recorded] = splitLast(line2);
  if (recorded !== specHash(raw2)) {
    die("approval predates an edit - the spec changed since **Approved:** was written; run plan-task on it again", 1);
  }
  io.out(`approved by ${who}`);
  return 0;
}
function approveSpec(io, spec4, who) {
  const raw2 = readRawLines(io, spec4);
  const line2 = `**Approved:** ${who}, ${today()}, ${specHash(raw2)}`;
  const isApproved = (l) => l.startsWith("**Approved:**");
  const isFormat = (l) => l.startsWith("**Format:**");
  let out;
  if (raw2.some(isApproved)) out = raw2.map((l) => isApproved(l) ? line2 : l);
  else if (raw2.some(isFormat)) out = raw2.flatMap((l) => isFormat(l) ? [l, line2] : [l]);
  else die("the spec has no **Format:** line to write the approval under");
  writeLines(io, spec4, out);
  io.out(line2);
  return 0;
}

// plugin/scripts/src/formats/design-parse.ts
var ID_PREFIXES = ["RQ", "AC", "DN", "DF"];
var REQUIREMENT_ENTRY = /^- \*\*(RQ[0-9]+):\*\*[ \t]*(.*)$/;
var SCENARIO_ENTRY = /^- \*\*(AC[0-9]+):\*\*/;
var DECISION_ENTRY = /^- \*\*(DN[0-9]+):\*\*[ \t]*(.*)$/;
var FINDING_ROW = /^\|[ \t]*DF[0-9]+[ \t]*\|/;
var BASES = ["assumed", "decided", "deferred", "must-decide"];
var SOURCE_EXTENSIONS = /* @__PURE__ */ new Set([
  "c",
  "cc",
  "cpp",
  "cxx",
  "h",
  "hh",
  "hpp",
  "hxx",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "java",
  "kt",
  "py",
  "go",
  "rs",
  "cs",
  "rb",
  "php",
  "swift",
  "scala",
  "dart",
  "lua",
  "ex",
  "exs",
  "erl",
  "hrl",
  "fs",
  "fsx",
  "vb",
  "vue",
  "svelte",
  "astro",
  "css",
  "scss",
  "html",
  "xml",
  "gradle",
  "toml",
  "sql",
  "sh",
  "bash",
  "zsh",
  "ps1"
]);
var hasText = (line2) => /[^ \t]/.test(line2);
function parseDesign(spec4, artifacts, log) {
  return addArtifactsAndLog(parseSpec(spec4), artifacts, log);
}
function parseSpec(spec4) {
  const reader = new SpecReader();
  const fences = new Fences();
  spec4.lines.forEach((line2, i) => {
    if (!fences.consume(line2, i + 1)) reader.read(line2, i + 1);
  });
  return reader.end();
}
function addArtifactsAndLog(design2, artifacts, log) {
  const seen = /* @__PURE__ */ new Set();
  for (const a of artifacts) readArtifact(a.lines, design2, seen);
  if (log) design2.log = readLog(log.lines);
  return design2;
}
var SpecReader = class {
  d = {
    specSections: [],
    requirements: [],
    scenarios: [],
    decisions: [],
    artifacts: [],
    artifactsNone: false,
    affectedModules: false,
    strayFinding: false,
    sourceFiles: [],
    log: null
  };
  section = "";
  heading = "";
  entry = null;
  scenario = null;
  /** The last line that belongs to what is being read; an entry ends there. */
  lastContent = 0;
  read(line2, n) {
    if (line2.startsWith("## ")) {
      this.startSection(line2);
      this.lastContent = n;
      return;
    }
    if (line2.startsWith("**Affected Modules:**")) this.d.affectedModules = true;
    if (this.section === "## Design Artifacts" && this.artifactLine(line2)) return;
    if (this.requirement(line2) || this.scenarioEntry(line2) || this.provesLine(line2) || this.decision(line2, n) || this.entry && readAnswerOrBasis(this.entry, line2)) {
      this.lastContent = n;
      return;
    }
    if (FINDING_ROW.test(line2)) this.d.strayFinding = true;
    this.otherLine(line2, n);
  }
  end() {
    this.closeEntry();
    return this.d;
  }
  closeEntry() {
    if (this.entry) this.entry.end = this.lastContent;
    this.entry = null;
  }
  startSection(line2) {
    this.closeEntry();
    this.section = trim(line2);
    this.heading = line2;
    this.d.specSections.push(this.section);
  }
  /** "None." or a link. Neither ends an entry or counts as its content. */
  artifactLine(line2) {
    if (/^None\.[ \t]*$/.test(line2)) {
      this.d.artifactsNone = true;
      return true;
    }
    const link = /^- \[[^\]]+\]\(([^)]+)\)/.exec(line2)?.[1];
    if (link === void 0) return false;
    this.d.artifacts.push(link);
    return true;
  }
  requirement(line2) {
    const [, id, text] = REQUIREMENT_ENTRY.exec(line2) ?? [];
    if (this.section !== "## Requirements" || id === void 0 || text === void 0) return false;
    this.d.requirements.push({ id, text: trim(text) });
    return true;
  }
  scenarioEntry(line2) {
    const id = SCENARIO_ENTRY.exec(line2)?.[1];
    if (this.section !== "## Acceptance Scenarios" || id === void 0) return false;
    this.scenario = { id, proves: "", heading: this.heading };
    this.d.scenarios.push(this.scenario);
    return true;
  }
  /** The Proves: line under the last scenario read, in whatever section it sits. */
  provesLine(line2) {
    const proves = /^[ \t]*- Proves:[ \t]*(.*)$/.exec(line2)?.[1];
    if (!this.scenario || proves === void 0) return false;
    this.scenario.proves = trim(proves);
    return true;
  }
  /** A DN<nn> line, in any section: it closes the entry before it. */
  decision(line2, n) {
    const [, id, text] = DECISION_ENTRY.exec(line2) ?? [];
    if (id === void 0 || text === void 0) return false;
    this.closeEntry();
    this.entry = {
      id,
      question: trim(text),
      section: this.section,
      start: n,
      end: n,
      answers: 0,
      bases: 0,
      answer: "",
      basis: "",
      why: ""
    };
    this.d.decisions.push(this.entry);
    return true;
  }
  /**
   * An entry extends over its own indented lines only. A top-level line ends it, so `show` never prints the prose
   * that follows the last entry.
   */
  otherLine(line2, n) {
    if (this.entry && /^[ \t]+[^ \t]/.test(line2)) {
      this.lastContent = n;
      return;
    }
    if (this.entry && hasText(line2)) this.closeEntry();
    if (hasText(line2)) this.lastContent = n;
  }
};
function readAnswerOrBasis(entry, line2) {
  const answer = /^[ \t]*- Answer:[ \t]*(.*)$/.exec(line2)?.[1];
  if (answer !== void 0) {
    entry.answers++;
    entry.answer = trim(answer);
    return true;
  }
  const basis = /^[ \t]*- Basis:[ \t]*(.*)$/.exec(line2)?.[1];
  if (basis === void 0) return false;
  const raw2 = trim(basis);
  entry.bases++;
  entry.basis = BASES.find((b) => raw2.startsWith(b)) ?? "";
  entry.why = entry.basis ? stripDash(raw2.slice(entry.basis.length)) : raw2;
  return true;
}
function stripDash(s) {
  s = trim(s);
  if (s.startsWith("\u2014") || s.startsWith("-")) s = s.slice(1);
  return trim(s);
}
function readArtifact(lines, d, seen) {
  const fences = new Fences();
  for (const [i, line2] of lines.entries()) {
    if (fences.consume(line2, i + 1) || line2.startsWith("## ")) continue;
    if (FINDING_ROW.test(line2)) d.strayFinding = true;
    for (const [, token] of [...line2.matchAll(/\]\(([^)]*)\)/g), ...line2.matchAll(/`([^`]+)`/g)]) {
      if (token === void 0) continue;
      const file = sourceFile(token);
      if (file && !seen.has(file)) {
        seen.add(file);
        d.sourceFiles.push(file);
      }
    }
  }
}
function sourceFile(token) {
  if (/[ \t]/.test(token)) return null;
  const file = token.replace(/#.*$/, "");
  const ext = /\.([A-Za-z]+)$/.exec(file)?.[1];
  return ext !== void 0 && SOURCE_EXTENSIONS.has(ext.toLowerCase()) ? file : null;
}
function readLog(lines) {
  const log = {
    sections: [],
    grilled: false,
    grillDesign: false,
    grillFrontend: false,
    concerns: [],
    findings: [],
    bases: []
  };
  let section = "";
  const fences = new Fences();
  for (const [i, line2] of lines.entries()) {
    if (fences.consume(line2, i + 1)) continue;
    if (line2.startsWith("## ")) {
      section = trim(line2);
      log.sections.push(section);
      continue;
    }
    if (section === "## Concerns") {
      if (line2.includes("Grilled (")) {
        log.grilled = true;
        if (line2.includes("grill-design")) log.grillDesign = true;
        if (line2.includes("grill-frontend")) log.grillFrontend = true;
      }
      if (line2.startsWith("|")) {
        const name = cell(line2, 1).toLowerCase();
        if (name !== "" && name !== "concern" && !/^:?-+:?$/.test(name)) {
          log.concerns.push({ name, verdict: cell(line2, 2), why: cell(line2, 3) });
        }
        continue;
      }
    }
    if (section === "## Findings" && FINDING_ROW.test(line2)) {
      log.findings.push({ id: cell(line2, 1), question: cell(line2, 2), answer: cell(line2, 3), evidence: cell(line2, 4) });
      continue;
    }
    const [, id, text] = DECISION_ENTRY.exec(line2) ?? [];
    if (section === "## Decision Bases" && id !== void 0 && text !== void 0) {
      log.bases.push({ id, text: trim(text) });
    }
  }
  return log;
}
function cell(line2, n) {
  const s = line2.replace(/^[ \t]*\|/, "").replace(/\|[ \t]*$/, "");
  const part = s.split("|")[n - 1];
  return part === void 0 ? "" : trim(part.replace(/\*/g, ""));
}
function unfilled(value) {
  const v = trim(value);
  return v === "" || v === "-" || v === "\u2014" || v.toUpperCase() === "TBD" || v.toUpperCase() === "N/A";
}
function openDecisions(spec4) {
  return parseDesign(spec4, [], null).decisions.filter((e) => e.basis === "must-decide");
}

// plugin/scripts/src/formats/design-checks.ts
var DESIGN_CONCERNS = [
  "failure modes",
  "idempotency & retry",
  "concurrency",
  "recovery",
  "data",
  "contract compat",
  "lifecycle",
  "authorization",
  "security",
  "observability",
  "limits",
  "business invariants",
  "stack-neutral"
];
var FRONTEND_CONCERNS = [
  "empty & extreme",
  "default state",
  "layout stability",
  "consistency",
  "colour system",
  "motion",
  "third-party ui",
  "library reach",
  "input & locale",
  "person's state",
  "reachability",
  "stack-neutral"
];
var idNumber = (id) => parseInt(id.replace(/^[A-Za-z]+/, ""), 10) || 0;
var SPEC_SECTIONS = ["## Objective", "## Requirements", "## Acceptance Scenarios", "## Decisions", "## Design Artifacts"];
var LOG_SECTIONS = ["## Concerns", "## Findings", "## Decision Bases"];
function checkDesign(d) {
  const problems = [];
  const problem = (msg) => {
    problems.push(msg);
  };
  checkSpec(d, problem);
  if (!d.log) {
    problem("no design-log.md beside the spec - the grill has not run");
    return { problems, summary: "" };
  }
  checkLog(d, d.log, problem);
  const l = d.log;
  const summary = `${d.requirements.length} requirements, ${d.scenarios.length} scenarios, ${d.decisions.length} decisions, ${d.artifacts.length} design artifacts, ${l.concerns.length} concerns, ${l.findings.length} findings, no problems`;
  return { problems, summary: problems.length ? "" : summary };
}
function checkSections(label, have, want, problem) {
  let prev = 0;
  let last = "";
  for (const w of want) {
    const p = have.lastIndexOf(w) + 1;
    if (p === 0) {
      problem(`${label}section '${w}' is missing`);
      continue;
    }
    if (p < prev) problem(`${label}section '${w}' comes before '${last}'`);
    else {
      prev = p;
      last = w;
    }
  }
}
function checkDefinedOnce(label, id, seen, problem) {
  if (seen.has(id)) problem(`${label}${id} is defined twice`);
  seen.add(id);
}
function checkSpec(d, problem) {
  checkSections("spec: ", d.specSections, SPEC_SECTIONS, problem);
  if (d.specSections.includes("## Design Findings")) {
    problem("spec: section '## Design Findings' belongs to the design log now, as '## Findings'");
  }
  if (d.strayFinding) problem("a DF<nn> table row sits in the spec or the design - findings rows live in the design log");
  checkRequirements(d, problem);
  checkDecisions(d, problem);
  if (!d.affectedModules) problem("spec: no '**Affected Modules:**' line - it belongs at the top, under the approval");
  if (d.artifactsNone && d.artifacts.length > 0) problem("spec: Design Artifacts cannot contain both 'None.' and links");
  if (!d.artifactsNone && d.artifacts.length === 0) {
    problem("spec: Design Artifacts must contain 'None.' or at least one linked artifact");
  }
  const linked = /* @__PURE__ */ new Set();
  for (const a of d.artifacts) {
    if (linked.has(a)) problem(`spec: design artifact '${a}' is linked twice`);
    linked.add(a);
  }
  for (const f of d.sourceFiles) {
    problem(`design artifact: names a source file, \`${f}\` - move evidence to the design log and locations to the plan`);
  }
}
function checkRequirements(d, problem) {
  if (d.requirements.length === 0) {
    problem("spec: the Requirements section lists no RQ<nn> line - every change promises at least one thing");
  }
  const defined = /* @__PURE__ */ new Set();
  for (const r of d.requirements) {
    checkDefinedOnce("spec: ", r.id, defined, problem);
    if (unfilled(r.text)) problem(`spec: ${r.id} states nothing`);
  }
  const scenarios = /* @__PURE__ */ new Set();
  const proven = /* @__PURE__ */ new Set();
  for (const s of d.scenarios) {
    checkDefinedOnce("spec: ", s.id, scenarios, problem);
    if (unfilled(s.proves)) {
      problem(`spec: ${s.id} has no 'Proves:' line naming the R it proves`);
      continue;
    }
    for (const id of s.proves.replace(/,/g, " ").split(/[ \t]+/).filter(Boolean)) {
      if (!/^RQ[0-9]+$/.test(id)) {
        problem(`spec: ${s.id} proves '${id}', which is not an RQ<nn>`);
        continue;
      }
      if (!defined.has(id)) problem(`spec: ${s.id} proves ${id}, which the Requirements section does not define`);
      proven.add(id);
    }
  }
  for (const r of d.requirements) if (!proven.has(r.id)) problem(`spec: ${r.id} is proved by no scenario`);
}
function checkDecisions(d, problem) {
  if (d.decisions.length === 0) {
    problem("spec: the Decisions section records no DN<nn> entry - every change makes at least one call");
  }
  const defined = /* @__PURE__ */ new Set();
  for (const e of d.decisions) {
    checkDefinedOnce("spec: ", e.id, defined, problem);
    if (e.section !== "## Decisions") {
      problem(`spec: ${e.id} sits under '${e.section}' - entries belong in the Decisions section`);
    }
    if (unfilled(e.question)) problem(`spec: ${e.id} states no question`);
    if (e.bases === 0) {
      problem(`spec: ${e.id} has no 'Basis:' line`);
      continue;
    }
    if (e.bases > 1) problem(`spec: ${e.id} has ${e.bases} 'Basis:' lines`);
    if (e.answers === 0) {
      problem(`spec: ${e.id} has no 'Answer:' line`);
      continue;
    }
    if (e.answers > 1) problem(`spec: ${e.id} has ${e.answers} 'Answer:' lines`);
    if (e.basis === "") {
      problem(`spec: ${e.id} has an unrecognized Basis - one of decided, must-decide`);
      continue;
    }
    if (unfilled(e.why)) {
      problem(`spec: ${e.id} is '${e.basis}' with nothing after it - who chose and when, or what is missing`);
    }
    if (e.basis === "must-decide" && !unfilled(e.answer)) {
      problem(`spec: ${e.id} is must-decide but carries an Answer - settle the Basis or clear the Answer`);
    }
    if (e.basis !== "must-decide" && unfilled(e.answer)) problem(`spec: ${e.id} is '${e.basis}' with no Answer`);
    if (e.basis === "assumed" || e.basis === "deferred") {
      problem(`spec: ${e.id} is '${e.basis}' - only decided and must-decide are entries, the rest are Findings rows in the design log`);
    }
  }
}
function checkLog(d, log, problem) {
  checkSections("design log: ", log.sections, LOG_SECTIONS, problem);
  checkGrilled(log, problem);
  checkConcerns(log, problem);
  checkFindingRows(log, problem);
  checkDecisionBases(d, log, problem);
}
function checkGrilled(log, problem) {
  if (!log.grilled) problem("design log: Concerns carries no 'Grilled (<date>): <grill>' line - the grill has not run");
  else if (!log.grillDesign && !log.grillFrontend) {
    problem("design log: the Grilled line names neither grill-design nor grill-frontend");
  }
}
function checkConcerns(log, problem) {
  const concerns = /* @__PURE__ */ new Set();
  for (const c of log.concerns) {
    if (concerns.has(c.name)) problem(`design log: concern '${c.name}' has two rows`);
    concerns.add(c.name);
    if (unfilled(c.verdict)) problem(`design log: concern '${c.name}' has no verdict`);
    if (unfilled(c.why)) problem(`design log: concern '${c.name}' has a verdict with no why`);
  }
  const owed = (grill, names) => {
    for (const name of names) {
      if (!concerns.has(name)) problem(`design log: ${grill} ran but Concerns has no '${name}' row`);
    }
  };
  if (log.grillDesign) owed("grill-design", DESIGN_CONCERNS);
  if (log.grillFrontend) owed("grill-frontend", FRONTEND_CONCERNS);
}
function checkFindingRows(log, problem) {
  const rows = /* @__PURE__ */ new Set();
  for (const r of log.findings) {
    checkDefinedOnce("design log: ", r.id, rows, problem);
    if (unfilled(r.question) || unfilled(r.answer) || unfilled(r.evidence)) {
      problem(`design log: ${r.id} leaves a cell empty - question, answer and evidence are all owed`);
    }
  }
  let prev = null;
  for (const { id: row } of log.findings) {
    if (prev !== null && idNumber(row) < idNumber(prev)) {
      problem(`design log: ${row} comes after ${prev} - findings rows keep ascending order`);
    }
    prev = row;
  }
}
function checkDecisionBases(d, log, problem) {
  const decisions = new Set(d.decisions.map((e) => e.id));
  const bases = /* @__PURE__ */ new Set();
  for (const b of log.bases) {
    if (bases.has(b.id)) problem(`design log: ${b.id} has two Decision Bases entries`);
    bases.add(b.id);
    if (!decisions.has(b.id)) problem(`design log: Decision Bases names ${b.id}, which the spec does not define`);
    if (unfilled(b.text)) problem(`design log: ${b.id} has a Decision Bases entry with nothing in it`);
  }
  for (const e of d.decisions) {
    if (e.basis === "decided" && !bases.has(e.id)) {
      problem(`design log: ${e.id} is decided but Decision Bases has no entry for it - say what it rested on`);
    }
  }
}

// plugin/scripts/src/formats/design.ts
var USAGE2 = `Usage:
  <plugin>/scripts/design/design.sh settled  [<task>]
  <plugin>/scripts/design/design.sh approved [<task>]
  <plugin>/scripts/design/design.sh approve  <who> [<task>]
  <plugin>/scripts/design/design.sh status   [<task>]
  <plugin>/scripts/design/design.sh show     <ID>... [<task>]
  <plugin>/scripts/design/design.sh validate [<task>] [--spec <f>] [--log <f>]

Commands:
  settled   Exit 0 when no decision is still must-decide; exit 1 and list the open ones when any is.
  approved  Exit 0 when the spec's **Approved:** line carries the hash of the spec as it stands; exit 1
            and say whether the line is missing or predates an edit. plan-task and implement-plan
            check both settled and approved before they run.
  approve   Write or rewrite "**Approved:** <who>, <date>, <hash>" under the spec's **Format:** line.
            The hash is of the spec from its first "## " heading to the end, so a later edit to
            the spec makes the approval stale.
  status    How many decisions rest on each basis.
  show      One decision: its question, Answer and Basis. Several IDs print in order, separated by
            a blank line.
  validate  The spec: missing or out-of-order sections, duplicate IDs, an RQ no scenario proves, a
            scenario proving no R, an entry outside Decisions, a missing or repeated Answer:/Basis:,
            an unrecognized basis, a basis with nothing after it, an answered must-decide, an
            unanswered decided, a basis that belongs in the log, the Affected Modules line and the
            Design Artifacts index. Each linked artifact must exist beside the spec. The log: its sections, no
            Grilled (...) line, a concern the named grill owns with no row, a row with no verdict or
            why, a DF row out of order or with an empty cell, a decided entry with no Decision Bases
            line. A must-decide is not itself a problem here - a spec in flight is expected to have
            them; that is what \`settled\` is for.

<task> is the task directory, or any Markdown file directly inside it. The spec and log are found
beside it. --file is accepted for either. Without one, the single docs/<n>-<task>/ in flight is
used. An archived task under docs/implemented/ is addressed explicitly. --spec and --log override
one file each.

Exit codes: 0 done - 1 no such entry, not settled, or validate found problems - 2 bad usage -
70 an internal error.`;
var design = {
  /** Runs one command line. Returns the exit code; a usage error or a refusal is thrown as Exit. */
  run(io, argv) {
    const command = argv[0] ?? "";
    const asked = usageAsked(io, command, USAGE2);
    if (asked !== null) return asked;
    const task3 = { dir: "", spec: "", log: "" };
    const args = [];
    const read = takeFlags(argv.slice(1), { "--file": "path", "--spec": "path", "--log": "path" }, (flag, value) => {
      if (flag === "--file") takeTask(io, task3, value);
      else if (flag === "--spec") task3.spec = slashed(value);
      else task3.log = slashed(value);
    }, (a) => {
      if (a.endsWith(".md") || a.includes("/") || isDir(io, a) || isFile(io, a)) takeTask(io, task3, a);
      else args.push(a);
    });
    if (!read) {
      io.out(USAGE2);
      return 0;
    }
    switch (command) {
      case "validate":
        return validate(io, resolveTask(io, task3));
      case "status":
        return status2(io, resolveTask(io, task3));
      case "settled":
        return settled(io, resolveTask(io, task3));
      case "approved":
        return checkApproved(io, resolveTask(io, task3).spec);
      case "approve":
        return approve(io, task3, args[0] ?? "");
      case "show":
        return show2(io, task3, args);
      default:
        die(`unknown command '${command}' (try --help)`);
    }
  }
};
function takeTask(io, task3, given) {
  const path = slashed(given);
  if (task3.dir) die(`task given twice: ${task3.dir} and ${path}`);
  if (isDir(io, path)) {
    task3.dir = path;
    return;
  }
  if (!isFile(io, path)) die(`no such task or file: ${path}`);
  task3.dir = dirOf(path);
  if (baseName(path) === "spec.md" && !task3.spec) task3.spec = path;
  if (baseName(path) === "design-log.md" && !task3.log) task3.log = path;
}
function resolveTask(io, task3) {
  task3.dir ||= oneInFlight(io, {
    file: "spec.md",
    depth: 2,
    noun: "task",
    owner: dirOf,
    none: `no <n>-<task>/spec.md in ${io.repoRoot}/docs - pass the task directory`,
    several: (count2, noun) => `docs/ holds ${count2} ${noun}s in flight - pass one:`,
    item: (dir) => `  ${dir}`
  });
  if (!isDir(io, task3.dir)) die(`no such task directory: ${task3.dir}`);
  task3.spec ||= `${task3.dir}/spec.md`;
  task3.log ||= `${task3.dir}/design-log.md`;
  if (!isFile(io, task3.spec)) die(`no spec file: ${task3.spec}`);
  return task3;
}
function readSpecOnly(io, task3) {
  return parseDesign({ name: task3.spec, lines: readLines(io, task3.spec) }, [], null);
}
function validate(io, task3) {
  const specLines = readLines(io, task3.spec);
  const spec4 = parseSpec({ name: task3.spec, lines: specLines });
  let ok = true;
  const artifacts = [];
  for (const a of spec4.artifacts) {
    const problem = artifactNameProblem(a);
    if (problem) {
      io.out(`spec: design artifact '${a}' ${problem}`);
      ok = false;
    } else if (isFile(io, `${task3.dir}/${a}`)) {
      if (!artifacts.some((d) => d.name === a)) artifacts.push({ name: a, lines: readLines(io, `${task3.dir}/${a}`) });
    } else {
      io.out(`spec: design artifact '${a}' does not exist beside the spec`);
      ok = false;
    }
  }
  const log = isFile(io, task3.log) ? { name: task3.log, lines: readLines(io, task3.log) } : null;
  const { problems, summary } = checkDesign(addArtifactsAndLog(spec4, artifacts, log));
  for (const p of problems) io.out(p);
  if (summary) io.out(summary);
  if (problems.length) ok = false;
  const format = formatLineProblem(fromRoot(io, task3.spec), specLines);
  if (format) {
    io.out(format);
    ok = false;
  }
  return ok ? 0 : 1;
}
function artifactNameProblem(name) {
  if (name.includes("/") || name.includes("\\") || name === "spec.md" || name === "design-log.md" || name.endsWith(".md.md") || name.startsWith(".") || /[^a-z0-9.-]/.test(name)) {
    return "must be a lowercase Markdown filename beside the spec";
  }
  return name.endsWith(".md") ? null : "must be a Markdown file";
}
function status2(io, task3) {
  const { decisions } = readSpecOnly(io, task3);
  const counts = /* @__PURE__ */ new Map();
  for (const e of decisions) {
    const k = e.basis || "unrecognized";
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  for (const k of [...BASES, "unrecognized"]) if (counts.has(k)) io.out(`${k}	${counts.get(k)}`);
  io.out(`total	${decisions.length}`);
  return 0;
}
function settled(io, task3) {
  const open = openDecisions({ name: task3.spec, lines: readLines(io, task3.spec) });
  if (open.length === 0) {
    io.out("settled - every decision has a basis");
    return 0;
  }
  io.err("not settled - still must-decide:");
  for (const e of open) io.err(`  ${e.id}	${e.question}`);
  return 1;
}
function approve(io, task3, who) {
  if (!who) die("approve needs who approved");
  resolveTask(io, task3);
  return approveSpec(io, task3.spec, who);
}
function show2(io, task3, ids) {
  if (ids.length === 0) die("show needs at least one decision ID");
  resolveTask(io, task3);
  const lines = readLines(io, task3.spec);
  const { decisions } = parseDesign({ name: task3.spec, lines }, [], null);
  printBlocks(
    io,
    lines,
    ids,
    (id) => decisions.find((d) => d.id === id) ?? die(`no decision ${id} in ${fromRoot(io, task3.spec)}`, 1)
  );
  return 0;
}

// plugin/scripts/src/formats/findings.ts
import { mkdirSync as mkdirSync3 } from "node:fs";

// plugin/scripts/src/core/test-classes.ts
import { readFileSync as readFileSync7 } from "node:fs";
var UNLISTED = "not a git repository - test classes cannot be listed";
function testFiles(io) {
  return projectFiles(io.repoRoot) ?? die(UNLISTED, 3);
}
function testClassOf(ref) {
  const qualified = ref.replace(/#.*/s, "");
  const simple = qualified.slice(qualified.lastIndexOf(".") + 1);
  return simple.replace(/\$.*/s, "");
}
function testClassExists(io, files, ref) {
  const cls = testClassOf(ref);
  if (files.some((f) => {
    const b = baseName(f);
    return b === cls || b.startsWith(cls + ".");
  })) return true;
  if (cls === "") return false;
  return files.some((f) => namesWord(io, f, cls));
}
function namesWord(io, file, word) {
  const text = textOf(io, file);
  return text !== null && holdsWord(text, word);
}
function textOf(io, file) {
  let bytes;
  try {
    bytes = readFileSync7(`${io.repoRoot}/${file}`);
  } catch {
    return null;
  }
  return bytes.includes(0) ? null : bytes.toString("utf8");
}
function holdsWord(text, word) {
  const isWordChar = (c) => c !== void 0 && /[A-Za-z0-9_]/.test(c);
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) {
    if (!isWordChar(text[i - 1]) && !isWordChar(text[i + word.length])) return true;
  }
  return false;
}
var ClassFiles = class {
  io;
  listing;
  /** `listing` is the project's files where the caller has listed them already. */
  constructor(io, listing = null) {
    this.io = io;
    this.listing = listing;
  }
  /** Listed once, at the first class looked for. Outside a git repository: exit 3. */
  files() {
    this.listing ??= testFiles(this.io);
    return this.listing;
  }
  /**
   * The file, relative to the repository's top, or ''. A class with a path matches the end of a file's path, with
   * or without an extension. A bare class matches a file's name, as written or by its simple name: `pkg.FooTest`
   * is `FooTest`. Otherwise the first file whose text names the simple name is used: a pytest class or a Go test
   * function may live in a file named otherwise.
   */
  find(name) {
    let cls = slashed(name);
    if (cls.startsWith("./")) cls = cls.slice(2);
    if (cls.includes("/")) return this.files().find((f) => endsWithPath(f, withoutExtension(cls))) ?? "";
    const simple = testClassOf(cls);
    const isNamed = (f, c) => baseName(f) === c || baseName(f).startsWith(c + ".");
    const named = this.files().find((f) => isNamed(f, cls) || isNamed(f, simple));
    if (named) return named;
    return this.files().find((f) => namesWord(this.io, f, simple)) ?? "";
  }
  /** Every file whose text names a word as a whole word, per word. Each file is read once for all of them. */
  naming(words) {
    const holders = new Map(words.map((w) => [w, []]));
    if (words.length === 0) return holders;
    for (const file of this.files()) {
      const text = textOf(this.io, file);
      if (text === null) continue;
      for (const [word, files] of holders) if (holdsWord(text, word)) files.push(file);
    }
    return holders;
  }
};
function withoutExtension(path) {
  return path.replace(/\.[^/.]+$/, "");
}
function endsWithPath(file, stem) {
  const normalized = withoutExtension(file);
  if (!normalized.endsWith(stem)) return false;
  const before = normalized.length - stem.length - 1;
  return before < 0 || normalized[before] === "/";
}

// plugin/scripts/src/formats/findings-parse.ts
function tableSection(name, prefix, command, columns, tally) {
  const all = ["#", "Status", "module", ...columns];
  return {
    name,
    prefix,
    command,
    columns,
    tally,
    header: `| ${all.join(" | ")} |`,
    separator: `|${all.map((c) => "-".repeat(c.length + 2)).join("|")}|`,
    width: all.length
  };
}
var TABLE_SECTIONS = [
  tableSection("Refactoring candidate", "RX", "add-refactoring", ["what", "why"], "refactoring"),
  tableSection("Deferred change", "DX", "add-deferred", ["what", "why"], "deferred"),
  tableSection("Performance", "PX", "add-performance", ["test", "threshold", "figure"], "performance")
];
var tableSectionNamed = (section) => TABLE_SECTIONS.find((t) => t.name === section);
var SECTIONS = ["Critical", "Bug", ...TABLE_SECTIONS.map((t) => t.name)];
var rankOf = (section) => SECTIONS.indexOf(section) + 1;
var ID_PREFIXES2 = TABLE_SECTIONS.map((t) => t.prefix);
var BLOCK_CLOSINGS = ["done", "withdrawn"];
var ROW_CLOSINGS = [...BLOCK_CLOSINGS, "wontfix"];
var TEST_REF = /^[A-Za-z_][A-Za-z0-9_.$]*#[A-Za-z_][A-Za-z0-9_$]*$/;
var BLOCK_HEADING = /^\*\*`[^`]+` — .+\*\*$/;
var CLOSE_HEADING = /^\*\*`[^`]+` — /;
var TEST_LINE = /^- \*\*Test\*\* `(.*)`, disabled$/;
var BLOCK_FIELD_START = /^- \*\*[^*]+\*\* /;
var BLOCK_FIELD = /^- \*\*([^*]+)\*\*[ \t]*(.*)$/;
var FIX_TARGET = / · `[^`]+`$/;
var TEST_FIELD = /^`([^`]*)`(.*)$/;
var ANY_TABLE_HEADER = /^\|[ \t]*#[ \t]*\|/;
var ANY_TABLE_SEPARATOR = /^\|[- |]+\|[ \t]*$/;
function isClosedStatus(status4, closings) {
  return new RegExp(`^(${closings.join("|")}) \xB7 .+$`).test(status4);
}
function valueOf(block3, label) {
  return block3.fields.get(label)?.value ?? "";
}
function parseFindings(name, lines) {
  const reader = new FindingsReader(name);
  lines.forEach((raw2, i) => reader.line(clean(raw2), i + 1));
  return reader.finish();
}
var FindingsReader = class {
  name;
  problems = [];
  open = { critical: 0, bug: 0, refactoring: 0, deferred: 0, performance: 0 };
  openTests = [];
  /** The line of the block that names each test. */
  testLines = /* @__PURE__ */ new Map();
  /** The line of each Critical heading. */
  criticalHeadings = /* @__PURE__ */ new Map();
  /** The number each table prefix expects next. */
  nextId = new Map(ID_PREFIXES2.map((p) => [p, 1]));
  seenSections = /* @__PURE__ */ new Set();
  /** The opening count as written: the first line that starts with "**". */
  summary = "";
  blocks = [];
  /** The closable blocks the line being read still belongs to. */
  reaching = [];
  // Where the reader is.
  lineNo = 0;
  section = "";
  /** The section's table, null when it holds blocks or is unknown. */
  table = null;
  /** The rank of the last section read, so the next one comes after it. */
  lastRank = 0;
  /** The blocks or rows the section holds so far. */
  entries = 0;
  header = false;
  separator = false;
  block = null;
  constructor(name) {
    this.name = name;
  }
  /** One line, without its line end, handed to the reader of the section it sits in. */
  line(line2, n) {
    this.lineNo = n;
    if (n === 1 && !/^# Review: .+/.test(line2)) this.problem("first line must be '# Review: <name>'");
    if (this.summary === "" && line2.startsWith("**")) this.summary = line2;
    if (line2.startsWith("## ")) this.sectionHeading(line2.slice(3));
    else if (this.section === "Bug" || this.section === "Critical") this.blockLine(line2);
    else if (this.table && line2.startsWith("|")) this.tableLine(this.table, line2);
    this.closableLine(line2);
  }
  closableLine(line2) {
    const test = TEST_LINE.exec(line2)?.[1];
    if (line2.startsWith("## ")) {
      this.reaching = this.reaching.filter((b) => b.heading === "");
    } else if (CLOSE_HEADING.test(line2)) {
      this.reaching = [];
      if (this.section === "Critical") this.startClosable(line2, "");
    } else if (line2.startsWith("- **Status**")) {
      for (const b of this.reaching) b.closed = true;
    } else if (line2.startsWith("- **Fix**")) {
      for (const b of this.reaching) if (b.fix === 0) b.fix = this.lineNo;
    } else if (test !== void 0) {
      this.startClosable("", test);
    }
  }
  startClosable(heading, test) {
    const block3 = { heading, test, fix: 0, closed: false };
    this.blocks.push(block3);
    this.reaching.push(block3);
  }
  /** Closes the last section, then checks the opening count against the open entries. */
  finish() {
    this.finishSection();
    const summary = this.summary;
    if (summary === "") this.problem("no opening count line");
    const expectedSummary = openingCount(this.open);
    const nothingOpen = Object.values(this.open).every((c) => c === 0);
    const staleCount = nothingOpen ? !summary.startsWith("**Nothing open.**") : summary !== expectedSummary;
    if (staleCount) this.problem(`opening count is stale; expected ${expectedSummary}`);
    return {
      problems: this.problems,
      expectedSummary,
      staleCount,
      summary,
      openTests: this.openTests,
      blocks: this.blocks
    };
  }
  problem(msg) {
    this.problems.push(`${this.name}:${this.lineNo}: ${msg}`);
  }
  /** "## <section>" names a known section, once, after the ones before it in the fixed order. */
  sectionHeading(next3) {
    this.finishSection();
    if (!rankOf(next3)) {
      this.problem(`unknown section '${next3}'`);
      this.section = "";
      this.table = null;
      return;
    }
    if (this.seenSections.has(next3)) this.problem(`duplicate section '${next3}'`);
    if (rankOf(next3) <= this.lastRank) this.problem(`section '${next3}' is out of order`);
    this.seenSections.add(next3);
    this.lastRank = rankOf(next3);
    this.section = next3;
    this.table = tableSectionNamed(next3) ?? null;
    this.entries = 0;
    this.header = false;
    this.separator = false;
  }
  /** A section holds at least one entry; a table section holds its header and separator. */
  finishSection() {
    this.finishBlock();
    const section = this.section;
    if (section === "") return;
    if (this.entries === 0) this.problem(`section '${section}' has no entries`);
    if (this.table) {
      if (!this.header) this.problem(`section '${section}' has no table header`);
      if (!this.separator) this.problem(`section '${section}' has no table separator`);
    }
  }
  /** In Critical and Bug, a block heading starts a block. A field belongs to the block above it, once. */
  blockLine(line2) {
    if (BLOCK_HEADING.test(line2)) {
      this.blockHeading(line2);
      return;
    }
    const [, label, value] = (BLOCK_FIELD_START.test(line2) ? BLOCK_FIELD.exec(line2) : null) ?? [];
    if (label === void 0 || value === void 0) return;
    if (!this.block) {
      this.problem(`a field appears before a ${this.section} heading`);
      return;
    }
    if (this.block.fields.has(label)) this.problem(`${this.section} block repeats ${label}`);
    this.block.fields.set(label, { value, line: this.lineNo });
    this.block.order.push(label);
  }
  /** "**`module` — summary**" starts a block. A Critical block is closed by its heading: two must not share one. */
  blockHeading(line2) {
    this.finishBlock();
    if (this.section === "Critical") {
      const first = this.criticalHeadings.get(line2);
      if (first !== void 0) this.problem(`Critical heading is already used by the block at line ${first}`);
      else this.criticalHeadings.set(line2, this.lineNo);
    }
    this.block = { line: this.lineNo, fields: /* @__PURE__ */ new Map(), order: [] };
    this.entries++;
  }
  /** A block is checked whole, once its last field is read. */
  finishBlock() {
    const b = this.block;
    if (!b) return;
    this.block = null;
    if (this.section === "Bug") this.bugBlock(b);
    else this.criticalBlock(b);
  }
  /** A Bug block carries Given, When, Then, Actual, Test and Fix in that order, then a Status once closed. */
  bugBlock(b) {
    for (const label of ["Given", "When", "Then", "Actual", "Test", "Fix"]) this.requireField(b, label);
    const status4 = valueOf(b, "Status");
    if (b.fields.has("Test") && !this.takeTestRef(valueOf(b, "Test"), b.fields.get("Test").line, status4 === "")) {
      this.problem(`Bug block beginning at line ${b.line} has Test '${valueOf(b, "Test")}'; expected \`TestClass#method\`, disabled`);
    }
    if (b.fields.has("Fix") && !FIX_TARGET.test(valueOf(b, "Fix"))) {
      this.problem(`Bug block beginning at line ${b.line} has no \`target\` after Fix`);
    }
    if (status4 === "") this.open.bug++;
    else if (!isClosedStatus(status4, BLOCK_CLOSINGS)) this.problem(`Bug block has invalid Status '${status4}'`);
    this.checkOrder(b, "Bug", "Given|When|Then|Actual|Test|Fix");
  }
  /** A Critical block names its kind. Only a bug carries a Test. Its fields come in order, then a Status. */
  criticalBlock(b) {
    for (const label of ["Kind", "Measured", "Grows because", "Breaks as", "Fix"]) this.requireField(b, label);
    const status4 = valueOf(b, "Status");
    const kind = valueOf(b, "Kind");
    if (kind !== "bug" && kind !== "deferred change" && kind !== "refactoring candidate") {
      this.problem(`Critical block has invalid Kind '${kind}'`);
    }
    if (kind === "bug") {
      this.requireField(b, "Test");
      if (b.fields.has("Test") && !this.takeTestRef(valueOf(b, "Test"), b.fields.get("Test").line, status4 === "")) {
        this.problem(`Critical bug block beginning at line ${b.line} has Test '${valueOf(b, "Test")}'; expected \`TestClass#method\`, disabled`);
      }
    } else if (b.fields.has("Test")) {
      this.problem(`Critical ${kind} block beginning at line ${b.line} must not have a Test field`);
    }
    if (b.fields.has("Fix") && !FIX_TARGET.test(valueOf(b, "Fix"))) {
      this.problem(`Critical block beginning at line ${b.line} has no \`target\` after Fix`);
    }
    if (status4 === "") this.open.critical++;
    else if (!isClosedStatus(status4, BLOCK_CLOSINGS)) this.problem(`Critical block has invalid Status '${status4}'`);
    const test = kind === "bug" ? "|Test" : "";
    this.checkOrder(b, "Critical", `Kind|Measured|Grows because|Breaks as${test}|Fix`);
  }
  requireField(b, label) {
    if (!b.fields.has(label)) this.problem(`${this.section} block beginning at line ${b.line} has no ${label} field`);
  }
  /** The block's fields are exactly `expected`, in order, with a Status after them or not. */
  checkOrder(b, kind, expected) {
    const order = b.order.join("|");
    if (order !== expected && order !== expected + "|Status") {
      this.problem(`${kind} block beginning at line ${b.line} has fields out of order`);
    }
  }
  /**
   * "`TestClass#method`, disabled", named by one block only. An open block's test is kept to be looked up; a
   * closed one's class may be gone. False when the value has another shape.
   */
  takeTestRef(value, line2, open) {
    const [, ref, rest] = TEST_FIELD.exec(value) ?? [];
    if (ref === void 0 || rest !== ", disabled" || !TEST_REF.test(ref)) return false;
    const first = this.testLines.get(ref);
    if (first === void 0) this.testLines.set(ref, line2);
    else this.problem(`Test reference '${ref}' is already used by the defect block at line ${first}`);
    if (open) this.openTests.push({ ref, line: line2 });
    return true;
  }
  /** In a table section: the header and the separator, each exactly as the section's table writes it, or a row. */
  tableLine(table2, line2) {
    if (ANY_TABLE_HEADER.test(line2)) {
      if (line2 !== table2.header) this.problem(`section '${table2.name}' has the wrong table header`);
      this.header = true;
    } else if (ANY_TABLE_SEPARATOR.test(line2)) {
      if (line2 !== table2.separator) this.problem(`section '${table2.name}' has the wrong table separator`);
      this.separator = true;
    } else {
      this.row(table2, line2);
      this.entries++;
    }
  }
  /** A row fills every cell, names its module in backticks, and is numbered from 01 per prefix with no gaps. */
  row(table2, line2) {
    const { name: section, prefix, width } = table2;
    const cells2 = splitRow(line2);
    const [id, status4, module] = cells2;
    if (cells2.length !== width || id === void 0 || status4 === void 0 || module === void 0) {
      this.problem(`${section} row has ${cells2.length} cells; expected ${width}`);
      return;
    }
    for (const c of cells2) if (c === "") this.problem(`${section} row has an empty cell`);
    if (!/^`[^`]+`$/.test(module)) this.problem(`${section} row has module '${module}'; expected \`module\``);
    if (!new RegExp(`^${prefix}[0-9][0-9]+$`).test(id)) {
      this.problem(`${section} row has invalid ID '${id}'`);
    } else {
      const num2 = Number(id.slice(prefix.length));
      const want = this.nextId.get(prefix);
      if (num2 !== want) this.problem(`${id} is out of sequence; expected ${prefix}${pad2(want)}`);
      this.nextId.set(prefix, num2 + 1);
    }
    if (status4 !== "open" && !isClosedStatus(status4, ROW_CLOSINGS)) this.problem(`${id} has invalid Status '${status4}'`);
    if (status4 === "open") this.open[table2.tally]++;
  }
};
function splitRow(line2) {
  let s = trim(line2);
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  const cells2 = [];
  let cell2 = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "|" && s[i - 1] !== "\\") {
      cells2.push(trim(cell2));
      cell2 = "";
    } else {
      cell2 += s[i];
    }
  }
  cells2.push(trim(cell2));
  return cells2;
}
function openingCount(open) {
  const count2 = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const parts = [];
  if (open.critical) parts.push(count2(open.critical, "critical finding", "critical findings"));
  if (open.bug) parts.push(count2(open.bug, "bug", "bugs"));
  if (open.refactoring) parts.push(count2(open.refactoring, "refactoring candidate", "refactoring candidates"));
  if (open.deferred) parts.push(count2(open.deferred, "deferred change", "deferred changes"));
  if (open.performance) parts.push(count2(open.performance, "performance finding", "performance findings"));
  return parts.length ? `**${parts.join(", ")} open.**` : "**Nothing open.**";
}

// plugin/scripts/src/formats/findings-check.ts
function noSuchClass(ref) {
  return `names '${ref}', but no non-ignored ${ref.split("#")[0]} class exists outside docs/`;
}
function checkLines(io, name, lines) {
  const parsed = parseFindings(name, lines);
  const report2 = [...parsed.problems];
  if (report2.length === 0) report2.push(`${name}: findings are valid`);
  let ok = parsed.problems.length === 0;
  const files = parsed.openTests.length === 0 ? [] : projectFiles(io.repoRoot);
  if (files === null) return { report: report2, ok, unlisted: true };
  for (const t of parsed.openTests) {
    if (!testClassExists(io, files, t.ref)) {
      report2.push(`${name}:${t.line}: Test ${noSuchClass(t.ref)}`);
      ok = false;
    }
  }
  return { report: report2, ok, unlisted: false };
}
function checkFile(io, file) {
  if (!isFile(io, file)) die(`no findings file at ${file}`, 1);
  return checkLines(io, file, readLines(io, file));
}
function requireValid(io, file) {
  const { report: report2, ok, unlisted } = checkFile(io, file);
  if (ok && !unlisted) return;
  if (ok) die(UNLISTED, 3);
  for (const l of report2) io.err(l);
  die("", 1);
}

// plugin/scripts/src/formats/findings-write.ts
function commit(io, file, lines) {
  const refused = `generated findings are invalid; ${file} was not changed`;
  const parsed = parseFindings(file, lines);
  if (parsed.problems.length > (parsed.staleCount ? 1 : 0)) die(refused, 1);
  const at = lines.findIndex((l) => l.startsWith("**"));
  if (at >= 0) lines[at] = parsed.expectedSummary;
  const { report: report2, ok, unlisted } = checkLines(io, file, lines);
  if (!ok) {
    for (const l of report2) io.err(l);
    die(refused, 1);
  }
  if (unlisted) die(UNLISTED, 3);
  writeLines(io, file, lines);
}
function insertFragment(lines, section, fragment) {
  const table2 = tableSectionNamed(section);
  const out = [];
  let inside2 = false;
  let done = false;
  const newSection = () => {
    out.push("", `## ${section}`, "");
    if (table2) out.push(table2.header, table2.separator);
    out.push(...fragment);
    done = true;
  };
  const appendToSection = () => {
    if (table2) {
      let last = -1;
      for (const [i, l] of out.entries()) if (clean(l).startsWith("|")) last = i;
      out.splice(last + 1, 0, ...fragment);
    } else {
      out.push("", ...fragment);
    }
    done = true;
  };
  for (const line2 of lines) {
    if (clean(line2).startsWith("## ")) {
      const heading = clean(line2).slice(3);
      if (inside2 && !done) appendToSection();
      inside2 = heading === section;
      if (!done && !inside2 && rankOf(heading) > rankOf(section)) newSection();
    }
    out.push(line2);
  }
  if (inside2 && !done) appendToSection();
  if (!done) newSection();
  return out;
}
function nextId(lines, prefix) {
  let max = 0;
  for (const line2 of lines) {
    const m = new RegExp(`^\\|\\s*${prefix}([0-9]+)\\s*\\|`).exec(line2);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${pad2(max + 1)}`;
}
function closeBlock(io, file, pick, status4, closedMessage) {
  const raw2 = readRawLines(io, file);
  const block3 = pick(parseFindings(file, raw2).blocks, raw2);
  if (block3?.closed) die(closedMessage, 1);
  if (block3 && block3.fix > 0) raw2.splice(block3.fix, 0, `- **Status** ${status4}`);
  commit(io, file, raw2);
}
function blockHeading(module, summary) {
  return `**\`${module}\` \u2014 ${summary}**`;
}
function testLine(ref) {
  return `- **Test** \`${ref}\`, disabled`;
}
function fixLine(fix2, target) {
  return `- **Fix** ${fix2} \xB7 \`${target}\``;
}
function bugBlock(b) {
  return [
    blockHeading(b.module, b.summary),
    "",
    `- **Given** ${b.given}`,
    `- **When** ${b.when}`,
    `- **Then** ${b.then}`,
    `- **Actual** ${b.actual}`,
    testLine(b.test),
    fixLine(b.fix, b.target)
  ];
}
function criticalBlock(c) {
  return [
    blockHeading(c.module, c.summary),
    "",
    `- **Kind** ${c.kind}`,
    `- **Measured** ${c.measured}`,
    `- **Grows because** ${c.growsBecause}`,
    `- **Breaks as** ${c.breaksAs}`,
    ...c.kind === "bug" ? [testLine(c.test)] : [],
    fixLine(c.fix, c.target)
  ];
}
var escapeCell = (s) => s.replace(/\|/g, "\\|");
function openRow(id, module, cells2) {
  const row = [id, "open", `\`${escapeCell(module)}\``, ...cells2.map(escapeCell)];
  return `| ${row.join(" | ")} |`;
}

// plugin/scripts/src/formats/findings.ts
function findingsPath(given) {
  const path = slashed(given);
  return path.endsWith(".md") ? path : `${path.replace(/\/$/, "")}/review/findings.md`;
}
function oneLine(flag, value) {
  if (/[\n\r]/.test(value)) die(`${flag} must be one line`);
  if (value === "") die(`${flag} must not be empty`);
}
function need(flag, value) {
  if (value === "") die(`missing ${flag}`);
  oneLine(flag, value);
}
function safeCodeSpan(flag, value) {
  oneLine(flag, value);
  if (value.includes("`")) die(`${flag} must not contain a backtick`);
}
function safeHeadingText(flag, value) {
  oneLine(flag, value);
  if (value.includes("**")) die(`${flag} must not contain '**'`);
}
function checkTestRef(io, ref) {
  if (!TEST_REF.test(ref)) die(`--test must have the form TestClass#method, not '${ref}'`, 1);
  if (!testClassExists(io, testFiles(io), ref)) {
    die(`--test ${noSuchClass(ref)}`, 1);
  }
}
function options(args, known) {
  const values = /* @__PURE__ */ new Map();
  const rest = [...args];
  for (let flag = rest.shift(); flag !== void 0; flag = rest.shift()) {
    const value = rest.shift();
    if (value === void 0) die(`${flag} needs a value`);
    if (!known.includes(flag)) die(`unknown option: ${flag}`);
    values.set(flag, value);
  }
  return values;
}
var get = (o, flag) => o.get(flag) ?? "";
function orList(words) {
  if (words.length < 3) return words.join(" or ");
  return `${words.slice(0, -1).join(", ")}, or ${words.slice(-1).join("")}`;
}
function closedStatus(command, closings, status4, why) {
  need("--status", status4);
  need("--reason", why);
  if (closings.includes(status4)) return `${status4} \xB7 ${why}`;
  if (ROW_CLOSINGS.includes(status4)) die(`${command} does not accept ${status4}`);
  return die(`--status must be ${orList(closings)}`);
}
var USAGE3 = `Usage:
  findings.sh init <task-or-file> --title <title>
  findings.sh add-bug <task-or-file> --module M --summary S --given G --when W --then T
      --actual A --test TestClass#method --fix F --target PATH
  findings.sh add-critical <task-or-file> --module M --summary S
      --kind <bug|deferred-change|refactoring-candidate> --measured M --grows-because G
      --breaks-as B [--test TestClass#method] --fix F --target PATH
  findings.sh add-refactoring <task-or-file> --module M --what W --why Y
  findings.sh add-deferred <task-or-file> --module M --what W --why Y
  findings.sh add-performance <task-or-file> --module M --test T --threshold T --figure F
  findings.sh close <task-or-file> <RXnn|DXnn|PXnn> --status <done|withdrawn|wontfix> --reason R
  findings.sh close-bug <task-or-file> --test TestClass#method
      --status <done|withdrawn> --reason R
  findings.sh close-critical <task-or-file> --module M --summary S
      --status <done|withdrawn> --reason R
  findings.sh check <task-or-file>

A directory means <directory>/review/findings.md. Mutations validate before and after writing and replace
the file atomically. Exit codes: 0 done; 1 invalid finding, missing test class, or unmatched entry; 2 usage;
3 a test class could not be looked for, outside a git repository; 70 an internal error.`;
var findings = {
  /** Runs one command line. Returns the exit code; a usage error or a refusal is thrown as Exit. */
  run(io, argv) {
    const [command = "", ...args] = argv;
    if (command === "") {
      io.out(USAGE3);
      return 2;
    }
    const table2 = TABLE_SECTIONS.find((t) => t.command === command);
    if (table2) return addRow(io, table2, args);
    switch (command) {
      case "init":
        return init(io, args);
      case "add-bug":
        return addBug(io, args);
      case "add-critical":
        return addCritical(io, args);
      case "close":
        return close(io, args);
      case "close-bug":
        return closeBug(io, args);
      case "close-critical":
        return closeCritical(io, args);
      case "check": {
        const [target] = args;
        if (target === void 0 || args.length !== 1) die("check needs exactly one task directory or findings file");
        const { report: report2, ok, unlisted } = checkFile(io, findingsPath(target));
        for (const l of report2) io.out(l);
        if (unlisted) io.err(UNLISTED);
        if (!ok) return 1;
        return unlisted ? 3 : 0;
      }
      case "-h":
      case "--help":
      case "help":
        io.out(USAGE3);
        return 0;
      default:
        io.err(USAGE3);
        return die(`unknown command: ${command}`);
    }
  }
};
function init(io, args) {
  const [path, ...rest] = args;
  if (path === void 0) die("init needs a task directory or findings file");
  let title = "";
  for (let flag = rest.shift(); flag !== void 0; flag = rest.shift()) {
    if (flag !== "--title") die(`unknown init argument: ${flag}`);
    const value = rest.shift();
    if (value === void 0) die("--title needs a value");
    title = value;
  }
  need("--title", title);
  const file = findingsPath(path);
  if (exists(io, file)) die(`${file} already exists`, 1);
  try {
    mkdirSync3(resolvePath(io, dirOf(file)), { recursive: true });
  } catch (e) {
    die(`could not create ${dirOf(file)}: ${reason(e)}`, 1);
  }
  const lines = [`# Review: ${title}`, "", "**Nothing open.**"];
  if (!checkLines(io, file, lines).ok) die("could not create a valid findings file", 1);
  writeLines(io, file, lines);
  io.out(`created: ${fromRoot(io, file)}`);
  return 0;
}
var ADD_OPTIONS = [
  "--module",
  "--summary",
  "--given",
  "--when",
  "--then",
  "--actual",
  "--test",
  "--fix",
  "--target",
  "--kind",
  "--measured",
  "--grows-because",
  "--breaks-as",
  "--what",
  "--why",
  "--threshold",
  "--figure"
];
function add(io, file, section, fragment) {
  commit(io, file, insertFragment(readRawLines(io, file), section, fragment));
}
function addBug(io, args) {
  const [target, ...flags] = args;
  if (target === void 0) die("add-bug needs a task directory or findings file");
  const o = options(flags, ADD_OPTIONS);
  const v = (flag) => get(o, flag);
  for (const flag of ["--module", "--summary", "--given", "--when", "--then", "--actual", "--test", "--fix", "--target"]) {
    need(flag, v(flag));
  }
  safeCodeSpan("--module", v("--module"));
  safeHeadingText("--summary", v("--summary"));
  safeCodeSpan("--target", v("--target"));
  checkTestRef(io, v("--test"));
  const file = findingsPath(target);
  requireValid(io, file);
  add(io, file, "Bug", bugBlock({
    module: v("--module"),
    summary: v("--summary"),
    given: v("--given"),
    when: v("--when"),
    then: v("--then"),
    actual: v("--actual"),
    test: v("--test"),
    fix: v("--fix"),
    target: v("--target")
  }));
  io.out(`added bug: ${v("--test")}`);
  return 0;
}
function addCritical(io, args) {
  const [target, ...flags] = args;
  if (target === void 0) die("add-critical needs a task directory or findings file");
  const o = options(flags, ADD_OPTIONS);
  const v = (flag) => get(o, flag);
  for (const flag of ["--module", "--summary", "--kind", "--measured", "--grows-because", "--breaks-as", "--fix", "--target"]) {
    need(flag, v(flag));
  }
  safeCodeSpan("--module", v("--module"));
  safeHeadingText("--summary", v("--summary"));
  safeCodeSpan("--target", v("--target"));
  const kinds = /* @__PURE__ */ new Map([
    ["bug", "bug"],
    ["deferred-change", "deferred change"],
    ["deferred change", "deferred change"],
    ["refactoring-candidate", "refactoring candidate"],
    ["refactoring candidate", "refactoring candidate"]
  ]);
  const kind = kinds.get(v("--kind"));
  if (!kind) die("--kind must be bug, deferred-change, or refactoring-candidate");
  if (kind === "bug") {
    need("--test", v("--test"));
    checkTestRef(io, v("--test"));
  } else if (v("--test")) {
    die("--test is only valid for a critical bug");
  }
  const file = findingsPath(target);
  requireValid(io, file);
  add(io, file, "Critical", criticalBlock({
    module: v("--module"),
    summary: v("--summary"),
    kind,
    measured: v("--measured"),
    growsBecause: v("--grows-because"),
    breaksAs: v("--breaks-as"),
    test: v("--test"),
    fix: v("--fix"),
    target: v("--target")
  }));
  io.out("added critical finding");
  return 0;
}
function addRow(io, table2, args) {
  const [target, ...flags] = args;
  if (target === void 0) die(`${table2.command} needs a task directory or findings file`);
  const o = options(flags, ADD_OPTIONS);
  const v = (flag) => get(o, flag);
  need("--module", v("--module"));
  safeCodeSpan("--module", v("--module"));
  const cells2 = table2.columns.map((c) => `--${c}`);
  for (const flag of cells2) need(flag, v(flag));
  const file = findingsPath(target);
  requireValid(io, file);
  const id = nextId(readLines(io, file), table2.prefix);
  add(io, file, table2.name, [openRow(id, v("--module"), cells2.map(v))]);
  io.out(`added: ${id}`);
  return 0;
}
function close(io, args) {
  const [path, id, ...flags] = args;
  if (path === void 0 || id === void 0) die("close needs a task/file and RXnn, DXnn, or PXnn");
  const o = options(flags, ["--status", "--reason", "--test"]);
  if (!new RegExp(`^(${ID_PREFIXES2.join("|")})[0-9][0-9]+$`).test(id)) die("close needs an RXnn, DXnn, or PXnn ID");
  const status4 = escapeCell(closedStatus("close", ROW_CLOSINGS, get(o, "--status"), get(o, "--reason")));
  const file = findingsPath(path);
  requireValid(io, file);
  const raw2 = readRawLines(io, file);
  const named = new RegExp(`^\\|\\s*${id}\\s*\\|`);
  const openRow2 = new RegExp(`^\\|\\s*${id}\\s*\\|\\s*open\\s*\\|`);
  const rows = raw2.filter((l) => named.test(l));
  const [row] = rows;
  if (row === void 0 || rows.length !== 1) die(`found ${rows.length} rows named ${id}; nothing changed`, 1);
  if (!openRow2.test(row)) die(`${id} is already closed`, 1);
  commit(io, file, raw2.map((l) => openRow2.test(l) ? l.replace(openRow2, () => `| ${id} | ${status4} |`) : l));
  io.out(`closed: ${id}`);
  return 0;
}
function closeBug(io, args) {
  const [target, ...flags] = args;
  if (target === void 0) die("close-bug needs a task directory or findings file");
  const o = options(flags, ["--status", "--reason", "--test"]);
  const ref = get(o, "--test");
  need("--test", ref);
  const status4 = closedStatus("close-bug", BLOCK_CLOSINGS, get(o, "--status"), get(o, "--reason"));
  const file = findingsPath(target);
  requireValid(io, file);
  const line2 = testLine(ref);
  closeBlock(io, file, (blocks, raw2) => {
    const matches = raw2.filter((l) => l.includes(line2)).length;
    if (matches !== 1) die(`found ${matches} open or closed blocks for test ${ref}; nothing changed`, 1);
    return blocks.find((b) => b.test === ref);
  }, status4, `the block for ${ref} is already closed`);
  io.out(`closed bug: ${ref}`);
  return 0;
}
function closeCritical(io, args) {
  const [target, ...flags] = args;
  if (target === void 0) die("close-critical needs a task directory or findings file");
  const o = options(flags, ["--module", "--summary", "--status", "--reason"]);
  const [module, summary] = [get(o, "--module"), get(o, "--summary")];
  need("--module", module);
  need("--summary", summary);
  safeCodeSpan("--module", module);
  safeHeadingText("--summary", summary);
  const status4 = closedStatus("close-critical", BLOCK_CLOSINGS, get(o, "--status"), get(o, "--reason"));
  const file = findingsPath(target);
  requireValid(io, file);
  const heading = blockHeading(module, summary);
  closeBlock(io, file, (blocks) => {
    const found = blocks.filter((b) => b.heading === heading);
    if (found.length !== 1) die(`found ${found.length} Critical blocks for '${module} \u2014 ${summary}'; nothing changed`, 1);
    return found[0];
  }, status4, `the Critical block for '${module} \u2014 ${summary}' is already closed`);
  io.out(`closed critical: ${module} \u2014 ${summary}`);
  return 0;
}

// plugin/scripts/src/formats/fix-task.ts
function relative(dir, path) {
  return below(dir, path) || path;
}
function bugDirOf(io, path) {
  const work = workDirOf(io, dirOf(absolutePath(io, path)));
  if (!work.inDocs) die(`${path} is not inside a bug directory under docs/`);
  return work.dir;
}
function bugDirFrom(io, target) {
  return workDirFrom(io, target, "fix file or bug directory", (file) => bugDirOf(io, file));
}
function bugInFlight(io, fix2) {
  return oneInFlight(io, {
    file: fix2.mainFile,
    depth: fix2.mainDepth,
    noun: "bug",
    owner: (file) => bugDirOf(io, file),
    none: "no bug directory under docs/ holds a fix - name one",
    several: (count2, noun) => `docs/ holds ${count2} ${noun}s in flight - name one:`,
    item: (dir) => `  ${fromRoot(io, dir)}`
  });
}
function task(io, fix2, target) {
  const bugDir = target ? bugDirFrom(io, target) : bugInFlight(io, fix2);
  const fixes = workFiles(io, bugDir, ["fix.md"]);
  io.out(fromRoot(io, bugDir));
  let open = 0;
  for (const f of fixes) {
    const { steps } = new Session(io, fix2, f, "").parsed();
    const done = steps.filter((s) => s.ticked).length;
    const abandoned = steps.filter((s) => !s.ticked && s.abandoned).length;
    let state = "open";
    if (steps.length > 0 && done + abandoned === steps.length) {
      state = abandoned ? `complete, ${abandoned} abandoned` : "complete";
    } else {
      open++;
    }
    io.out(progressLine(relative(bugDir, f), done, steps.length, state));
  }
  if (open > 0) {
    io.out(`${open} of ${fixes.length} still open`);
    return 1;
  }
  io.out("every fix complete - nothing is open in this bug");
  return 0;
}
function attemptRange(ids) {
  const [first] = ids;
  const last = ids.at(-1);
  if (first === void 0 || last === void 0) return "\u2014";
  if (ids.length === 1) return first;
  const contiguous = ids.every((id, i) => id === `AT${pad2(i + 1)}`);
  return contiguous ? `${first}\u2013${last}` : ids.join(",");
}
function attempts(io, fix2, target) {
  if (!target) die("attempts needs a bug directory or a fix inside one");
  const bugDir = bugDirFrom(io, target);
  const files = workFiles(io, bugDir, ["bug.md", "fix.md"]);
  const parts = files.map((f) => {
    const s = new Session(io, fix2, f, "");
    return `${relative(bugDir, s.logPath())} ${SEP} ${attemptRange(s.parsed().attempts.map((a) => a.id))}`;
  });
  io.out(parts.join(", "));
  return 0;
}

// plugin/scripts/src/formats/fix.ts
var KINDS = ["stabilize", "red", "green"];
var PREFIX = { stabilize: "FS", red: "FR", green: "FG" };
var ID_PREFIXES3 = Object.values(PREFIX);
var LISTS_BELOW = ["files", "test-files"];
function isWholePlaceholder(value) {
  return value.startsWith("<") ? /^<[^>]*>$/.test(value) : isPlaceholder(value);
}
function scanRefs(label, value) {
  const id = /(?<![A-Za-z0-9])F[SRG][0-9]+(?![A-Za-z0-9])/g;
  if (label === "fixes") {
    const ids2 = [...value.matchAll(id)].map((m) => m[0]);
    return { ids: ids2, found: ids2.length > 0 };
  }
  const ids = localRefs(value, id);
  return { ids, found: namesAnotherFile(value) || ids.length > 0 };
}
var spec = {
  idPrefix: "F[SRG]",
  kinds: KINDS,
  takes: {
    files: ["stabilize", "green"],
    "test-files": ["stabilize", "red"],
    runs: ["red", "green"],
    reproduces: ["red"],
    fixes: ["green"],
    disables: ["stabilize"],
    needs: "*",
    docs: "*"
  },
  // A stabilize step owes "files:" or "test-files:", either one: checked in checkStep.
  requires: {
    stabilize: [],
    red: ["test-files", "reproduces", "runs"],
    green: ["files", "fixes", "runs"]
  },
  listsBelow: LISTS_BELOW,
  // Checked in checkSteps, with word boundaries and the fixes pairing.
  referenceFields: [],
  placeholder: isWholePlaceholder,
  attempts: {
    noPhase: `put "diagnosis" or a step ID after the ${SEP}`,
    freePhases: ["diagnosis"],
    unknownPhase: 'which is neither "diagnosis" nor a step the fix file defines'
  },
  // Beside a fix.md an entry names a step. Beside a bug.md it may name "diagnosis" or a module instead.
  entrySubject: /\(([^)]+)\)/,
  isStepSubject: (subject, workFile) => /^[A-Za-z]+[0-9]+$/.test(subject) || baseName(workFile) !== "bug.md",
  checkField(step, f, report2) {
    const empty = isWholePlaceholder(f.value);
    if (!empty && LISTS_BELOW.includes(f.name)) {
      report2(`${step.id}'s "${f.name}:" carries its value on the label line - one path per bullet under it`);
    }
    if (step.fields.filter((other) => other.name === f.name).length > 1) {
      report2(`${step.id} carries "${f.name}:" twice`);
    }
    if (f.name === "fixes" && !empty && !scanRefs(f.name, f.value).found) {
      report2(`${step.id}'s "fixes:" names no step`);
    }
    if (f.name === "disables" && !empty && !scanRefs(f.name, f.value).found) {
      report2(`${step.id} disables a test and names no step that clears it`);
    }
  },
  checkStep(step, report2) {
    if (step.kind === "stabilize" && !field(step, "files") && !field(step, "test-files")) {
      report2(`${step.id} names neither "files:" nor "test-files:" - a stabilize step that touches nothing stabilizes nothing`);
    }
    if (/^[A-Za-z]+/.exec(step.id)[0] !== own(PREFIX, step.kind)) {
      report2(`${step.id} is ${withArticle(step.kind)} step, whose ID is ${own(PREFIX, step.kind)} and a number`);
    }
  },
  // Every step named must be in this file, and every red step needs a green step that fixes it.
  checkSteps(steps, report2, hadDuplicate) {
    const byId = new Map(steps.map((s) => [s.id, s]));
    const fixed2 = /* @__PURE__ */ new Set();
    for (const step of steps) {
      for (const f of step.fields.filter((x) => ["needs", "fixes", "disables"].includes(x.name))) {
        for (const id of scanRefs(f.name, f.value).ids) {
          const target = byId.get(id);
          if (!target) {
            report2(f.line, `${step.id} names ${id}, which this file defines no step for - a step in another file is named with it`);
          } else if (f.name !== "fixes") {
            continue;
          } else if (id === step.id) {
            report2(f.line, `${step.id} names itself as the step it fixes`);
          } else if (target.kind === "red") {
            fixed2.add(id);
          } else if (KINDS.includes(target.kind)) {
            report2(f.line, `${step.id} fixes ${id}, which is ${withArticle(target.kind)} step rather than a reproduction`);
          }
        }
      }
    }
    if (hadDuplicate || steps.some((s) => !KINDS.includes(s.kind))) return;
    for (const step of steps) {
      if (step.kind === "red" && !fixed2.has(step.id) && !step.abandoned) {
        report2(step.start, `${step.id} reproduces the bug and no green step fixes it`);
      }
    }
  },
  // A fix file with no steps is almost always the wrong path. bug.md holds none by design.
  checkFile(steps, workFile) {
    return steps.length === 0 && !workFile.endsWith("bug.md") ? [`${workFile}: no steps - is this a fix file?`] : [];
  }
};
var WRITING = ["start", "tick", "block"];
function guard(s, command) {
  const name = baseName(s.file);
  if (WRITING.includes(command)) {
    if (name !== "fix.md") die(`${s.file} is not a fix.md - ${name} belongs to another format`, 1);
    if (!isFile(s.io, s.logPath())) {
      die(`no fix log at ${fromRoot(s.io, s.logPath())} - fix-bug writes it beside the file`);
    }
  } else if (name !== "fix.md" && name !== "bug.md") {
    s.io.err(`note: ${s.file} is neither fix.md nor bug.md, and is read as one anyway`);
  }
}
function setInFlight(s, value) {
  const log = s.logPath();
  let found = false;
  const raw2 = readRawLines(s.io, log).map((line2) => {
    if (!line2.startsWith("**In flight:**")) return line2;
    found = true;
    return `**In flight:**${value ? " " + value : ""}${line2.endsWith("\r") ? "\r" : ""}`;
  });
  if (found) writeLines(s.io, log, raw2);
  return found;
}
function start(s, args) {
  const [id, ...words] = args;
  if (id === void 0) die("start needs a step ID and what is being tried");
  if (!s.parsed().byId.has(id)) die(`no such step: ${id}`, 1);
  const text = words.join(" ");
  if (text === "") die("start needs what is being tried, in a clause, after the ID");
  const value = `${id} ${SEP} ${text}`;
  if (!setInFlight(s, value)) die(`${s.logPath()} carries no "**In flight:**" line`, 1);
  s.io.out(`in flight: ${value}`);
  return 0;
}
var USAGE4 = `Usage:
  <plugin>/scripts/fix/fix.sh status   [--file <fix>] [--log <log>]
  <plugin>/scripts/fix/fix.sh show     <ID>... [--file <fix>]
  <plugin>/scripts/fix/fix.sh start    <ID> <what is being tried...> [--file <fix>] [--log <log>]
  <plugin>/scripts/fix/fix.sh tick     <ID>... [--file <fix>] [--log <log>]
  <plugin>/scripts/fix/fix.sh block    <ID> <note> [--file <fix>] [--log <log>]
  <plugin>/scripts/fix/fix.sh validate [--file <fix> | <bug directory>] [--log <log>]
  <plugin>/scripts/fix/fix.sh task     [<bug directory> | <fix>]
  <plugin>/scripts/fix/fix.sh attempts [<bug directory> | <fix>]

Commands:
  status    Done/total, the IDs still open, and the IDs abandoned.
  show      One step: its header and everything indented under it. Several IDs print in order,
            separated by a blank line.
  start     Write the log's "**In flight:**" header line: the step's ID and, in a clause, what is
            being tried. Run it when a step starts and whenever the approach changes.
  tick      Mark the steps done and empty the log's "**In flight:**" line. Several IDs are one
            batch: all are resolved before any is written, so a name nothing defines ticks none.
  block     Leave the step open and record the reason as the next RL entry of the log's Run Log.
  validate  Duplicate or missing IDs, an unrecognized kind, an ID whose prefix contradicts it, a
            line the kind does not take, a line the kind owes and does not carry, a placeholder
            value, "needs:"/"disables:"/"fixes:" pointing at a step nothing defines, a reproduction
            no green step fixes, an unanswered Open Question, a missing log, an Attempts or Run Log
            section left in the fix file, an attempt missing its reasoning, its result, its
            evidence or what it rules out, and an RL entry outside the Run Log, out of order, or
            naming a step nothing defines. Given
            a bug directory rather than a file, it validates bug.md, every fix.md the directory
            holds and the log beside each, in one call.
  task      Every fix file the bug holds, its done/total, and whether all of them are finished. An
            abandoned step counts as closed.
  attempts  The attempt IDs every log of the bug holds, as one line - "bug-log.md \xB7 AT01-AT03,
            module-a/fix-log.md \xB7 AT01, module-b/fix-log.md \xB7 \u2014".

--file names a file on every subcommand. validate, task and attempts also take a path positionally:
validate accepts a bug directory and validates everything in it, task and attempts accept a bug
directory or any fix inside one. Without either, the single fix.md in flight under docs/ is used. A
bug owns a directory holding bug.md and one fix per module it touches: fix.md for a single-module
bug, <module>/fix.md for each of several. An archived one under docs/implemented/ is addressed
explicitly, and so is a bug.md.

Every file has a log beside it under its own stem - bug-log.md beside bug.md, fix-log.md beside each
fix.md - holding its Attempts, its Run Log and, for a fix, the In flight line; --log names another.
Absent, validate reports it and start, tick and block refuse.

Exit codes: 0 done - 1 nothing matched, validate found problems, or task found something open -
2 bad usage, a log missing where a command writes it included - 70 an internal error.`;
var fix = {
  noun: "fix",
  plural: "fixes",
  mainFile: "fix.md",
  // A per-module fix sits at docs/<bug>/<module>/fix.md, one level below a single-module one.
  mainDepth: 3,
  dirFiles: ["bug.md", "fix.md"],
  usage: USAGE4,
  spec,
  writer: "fix-bug",
  logHolds: "the attempts and the run log live there",
  logNoun: (file) => baseName(file) === "bug.md" ? "bug log" : "fix log",
  needsArgs: ["show", "start", "tick", "block"],
  guard,
  afterTick: (s) => {
    setInFlight(s, "");
  },
  extra: { start },
  standalone: {
    task: (io, target) => task(io, fix, target),
    attempts: (io, target) => attempts(io, fix, target)
  }
};

// plugin/scripts/src/formats/plan-parse.ts
var STEP_PREFIX = {
  stabilize: "ST",
  redUnit: "RU",
  redIntegration: "RI",
  redSystem: "RS",
  greenUnit: "GU",
  greenIntegration: "GI",
  greenSystem: "GS",
  performance: "PM",
  post: "PI"
};
var RED_TYPES = [STEP_PREFIX.redUnit, STEP_PREFIX.redIntegration, STEP_PREFIX.redSystem];
var GREEN_TYPES = [STEP_PREFIX.greenUnit, STEP_PREFIX.greenIntegration, STEP_PREFIX.greenSystem];
var stepType = (id) => id.slice(0, 2);
var isPlainStepId = (id) => /^[A-Za-z]{2}[0-9]+$/.test(id);
function stepPhase(id) {
  const type = stepType(id);
  if (RED_TYPES.includes(type)) return "red";
  if (GREEN_TYPES.includes(type)) return "green";
  return null;
}
function stepLayer(id) {
  if (stepPhase(id) === null) return null;
  const type = stepType(id);
  if (type === STEP_PREFIX.redUnit || type === STEP_PREFIX.greenUnit) return "unit";
  if (type === STEP_PREFIX.redIntegration || type === STEP_PREFIX.greenIntegration) return "integration";
  return "system";
}
var isPerformance = (id) => id.startsWith(STEP_PREFIX.performance);
var ID_PREFIXES4 = [...Object.values(STEP_PREFIX), "OQ", "RF"];
var HOME = /* @__PURE__ */ new Map([
  [STEP_PREFIX.redUnit, "TDD Unit Red Phase"],
  [STEP_PREFIX.redIntegration, "TDD Integration Red Phase"],
  [STEP_PREFIX.redSystem, "TDD System Test Red Phase"],
  [STEP_PREFIX.greenUnit, "TDD Unit Green Phase"],
  [STEP_PREFIX.greenIntegration, "TDD Integration Green Phase"],
  [STEP_PREFIX.greenSystem, "TDD System Test Green Phase"]
]);
var ITEM = /^- \[[ xX]\] /;
var ITEM_LEAD = "- [ ] ".length;
var BOX_MARK = "- [".length;
var BOLD_LEAD = "- **".length;
var ID = /^[A-Za-z]+[0-9]+/;
function isUnfilledScenario(value) {
  return isFiller(value);
}
function afterColon(line2) {
  const pos = line2.indexOf(":");
  return pos < 0 ? "" : trim(line2.slice(pos + 1));
}
function idsIn(text) {
  return [...text.matchAll(/[A-Za-z]+[0-9]+/g)].map((m) => m[0]);
}
var SCENARIO_IDS = /AC[0-9]+/g;
function headerField(header, name, cut) {
  const at = header.indexOf(name);
  if (at < 0) return null;
  const tail = header.slice(at + name.length);
  const end = tail.indexOf(cut);
  return end < 0 ? tail : tail.slice(0, end);
}
function readHeader(item) {
  const h = item.header;
  const code = (name) => headerField(h, name, SEP)?.replace(/^[ ]+|[ ]+$/g, "") ?? null;
  item.deps = idsIn(headerField(h, "after:", ` ${SEP} `) ?? "");
  item.covers = code("covers:");
  item.mocks = code("mocks:");
  item.coversCode = /covers:[ ]*`[^`]+`/.test(h);
  item.target = /`([^`]+)`/.exec(h)?.[1] ?? "";
  item.testField = /test:[ ]*`[^`]+`/.exec(h)?.[0] ?? "";
  item.rerun = new RegExp(`${SEP}[ ]*rerun([ ]|$)`).test(h);
  item.namesScenario = /scenarios:[ ]*AC[0-9]+/.test(h);
  const beforeTab = h.replace(/\t.*/s, "");
  item.scenarios = headerField(beforeTab, "scenarios:", ` ${SEP} `)?.match(SCENARIO_IDS) ?? [];
  item.testClass = /.*test: `([^`]*)`/.exec(beforeTab)?.[1] || (/^`([^`]*)`/.exec(beforeTab)?.[1] ?? "");
}
function parsePlan(planSource, log) {
  const reader = new PlanReader();
  reader.read(planSource, true);
  if (log) reader.read(log, false);
  return reader.finish();
}
var PlanReader = class {
  plan = {
    items: [],
    byId: /* @__PURE__ */ new Map(),
    duplicates: [],
    unidentified: [],
    placeholders: [],
    headings: [],
    logRecordsInPlan: [],
    entries: [],
    lastEntry: 0,
    unclosed: [],
    thresholds: /* @__PURE__ */ new Set(),
    findings: [],
    updates: [],
    hasModules: false,
    hasSpec: false,
    groupPos: /* @__PURE__ */ new Map()
  };
  order = [];
  seenUpdates = /* @__PURE__ */ new Set();
  /** Whether a "## " heading has been read: the plan's header lines are above it. */
  seenTop = false;
  // Where the reader is in the file it reads.
  file = "";
  inPlan = true;
  cur = null;
  /** The item's header may still wrap onto this line. */
  inHeader = false;
  /** An update: bullet may still wrap onto this line. */
  inUpdate = false;
  inFindings = false;
  inRunLog = false;
  finding = null;
  group = "";
  section = "";
  fences = new Fences();
  /** The open fence is indented under the item above it, so its lines are the item's. */
  fenceInStep = false;
  read(source, inPlan) {
    this.file = source.name;
    this.inPlan = inPlan;
    this.cur = null;
    this.inHeader = this.inUpdate = this.inFindings = this.inRunLog = false;
    this.finding = null;
    this.group = this.section = "";
    this.fences = new Fences();
    source.lines.forEach((text, i) => this.line(text, i + 1));
    const open = this.fences.unclosedAt;
    if (open !== null) this.plan.unclosed.push(this.at(open));
  }
  finish() {
    this.plan.items = this.order.map((id) => this.plan.byId.get(id));
    for (const item of this.plan.byId.values()) readHeader(item);
    return this.plan;
  }
  at(line2) {
    return { file: this.file, inPlan: this.inPlan, line: line2 };
  }
  line(text, n) {
    if (this.inPlan && !this.seenTop) this.headerLine(text);
    if (this.fenced(text, n)) return;
    if (/^#+ /.test(text)) {
      this.heading(text, n);
      return;
    }
    if (this.record(text, n)) return;
    if (ITEM.test(text)) {
      if (this.inPlan) this.item(text, n);
      return;
    }
    if (this.findingLabel(text)) return;
    if (this.cur) this.itemLine(this.cur, text, n);
  }
  /** The header lines above the plan's first section. */
  headerLine(text) {
    if (/^\*\*Affected Modules:\*\*[ ]*[^ ]/.test(text)) this.plan.hasModules = true;
    if (/^\*\*Spec:\*\*[ ]*\[[^\]]+\]\([^)]+\)/.test(text)) this.plan.hasSpec = true;
  }
  /**
   * True when the line opens, closes or sits in a fenced block. A plan quotes its own step format in fenced
   * examples: those bullets are illustrations, not work. A block belongs to the item above it only when indented
   * under it; an unindented one is the document's.
   */
  fenced(text, n) {
    const kind = this.fences.read(text, n);
    if (kind === null) return false;
    if (kind === "open") this.fenceInStep = this.cur !== null && /^[ \t]/.test(text);
    if (this.fenceInStep && this.cur) this.cur.end = n;
    return true;
  }
  heading(text, n) {
    this.cur = null;
    this.inHeader = this.inUpdate = false;
    this.finding = null;
    this.inFindings = text === "## Review Findings";
    this.inRunLog = isRunLogHeading(text);
    this.plan.headings.push({ ...this.at(n), text });
    if (this.inPlan && text.startsWith("## ")) this.seenTop = true;
    if (text.startsWith("### ")) {
      this.group = text.slice("### ".length);
      this.section = "";
      if (!this.plan.groupPos.has(this.group)) this.plan.groupPos.set(this.group, this.plan.groupPos.size + 1);
    } else if (text.startsWith("#### ")) {
      this.section = text.slice(5);
    }
  }
  /** A review finding or a run-log entry, in either file. True when the line was one. */
  record(text, n) {
    const isFinding = /^- \*\*RF[0-9]+:\*\*/.test(text);
    const isEntry = /^- \*\*RL[0-9]+/.test(text);
    if (this.inPlan && (isFinding || isEntry)) {
      this.plan.logRecordsInPlan.push({
        ...this.at(n),
        kind: isFinding ? "finding" : "entry",
        id: isFinding ? text.slice(BOLD_LEAD, text.indexOf(":")) : /RL[0-9]+/.exec(text)[0],
        underFindings: this.inFindings
      });
      return true;
    }
    if (this.inFindings && isFinding) {
      this.finding = { id: /RF[0-9]+/.exec(text)[0], line: n, resolution: "", action: "", escalated: "" };
      this.plan.findings.push(this.finding);
      return true;
    }
    if (isEntry) {
      this.entry(text, n);
      return true;
    }
    return false;
  }
  /** An entry outside the Run Log still counts, so the next number never repeats it. */
  entry(text, n) {
    const number = Number(/RL([0-9]+)/.exec(text)[1]);
    this.plan.entries.push({
      ...this.at(n),
      number,
      inRunLog: this.inRunLog,
      highestBefore: this.plan.lastEntry,
      item: /\(([A-Za-z]+[0-9]+)\)/.exec(text)?.[1] ?? null
    });
    this.plan.lastEntry = Math.max(this.plan.lastEntry, number);
  }
  /** A finding's Resolution, Action or Escalated line. True when the line was one. */
  findingLabel(text) {
    if (!this.inFindings || !this.finding) return false;
    const label = /^[ \t]*- (Resolution|Action|Escalated):/.exec(text)?.[1];
    if (label === "Resolution") this.finding.resolution = afterColon(text);
    else if (label === "Action") this.finding.action = afterColon(text);
    else if (label === "Escalated") this.finding.escalated = afterColon(text);
    return label !== void 0;
  }
  /** "- [ ] <ID> · <header>". A second item with the same ID replaces the first; both are reported. */
  item(text, n) {
    this.cur = null;
    this.inHeader = this.inUpdate = false;
    const rest = text.slice(ITEM_LEAD);
    const id = ID.exec(rest)?.[0];
    if (!id) {
      this.plan.unidentified.push({ line: n, text });
      return;
    }
    const first = this.plan.byId.get(id);
    if (first) this.plan.duplicates.push({ id, first: first.start, again: n });
    const afterId = rest.slice(id.length);
    const item = {
      id,
      done: text[BOX_MARK] !== " ",
      group: this.group,
      section: this.section,
      start: n,
      end: n,
      header: afterId.replace(/^[ ]*·[ ]*/, ""),
      deps: [],
      covers: null,
      mocks: null,
      coversCode: false,
      target: "",
      testField: "",
      testClass: "",
      scenarios: [],
      namesScenario: false,
      rerun: false,
      stubTarget: new RegExp(`^ ${SEP} \`([^\`]*)\``).exec(afterId)?.[1] ?? "",
      abandoned: text.includes(`abandoned ${DASH}`),
      keptBack: text.includes(`kept back ${DASH}`)
    };
    this.plan.byId.set(id, item);
    this.order.push(id);
    this.cur = item;
    this.inHeader = true;
  }
  /** A line under an item: a wrapped header, a scenario, a threshold, an update: bullet, or anything else. */
  itemLine(cur, text, n) {
    if (this.inHeader && /^[ \t]+[^ \t-]/.test(text)) {
      cur.header += " " + text.replace(/^[ \t]+/, "");
      cur.end = n;
      return;
    }
    const wasUpdate = this.inUpdate;
    this.inHeader = this.inUpdate = false;
    const scenario = /^[ \t]*-?[ \t]*(given|when|then):/.exec(text)?.[1];
    if (scenario !== void 0) {
      cur.end = n;
      if (isUnfilledScenario(afterColon(text))) this.plan.placeholders.push({ id: cur.id, field: scenario, line: n });
    } else if (/^[ \t]*-?[ \t]*threshold:/.test(text)) {
      cur.end = n;
      this.plan.thresholds.add(cur.id);
      if (isUnfilledScenario(afterColon(text))) {
        this.plan.placeholders.push({ id: cur.id, field: "threshold", line: n });
      }
    } else if (/^[ \t]*-[ \t]*update:/.test(text) || wasUpdate && /^[ \t]+[^ \t-]/.test(text)) {
      cur.end = n;
      this.inUpdate = true;
      this.scanMethods(cur, text);
    } else if (/[^ \t]/.test(text)) {
      cur.end = n;
    }
  }
  /**
   * Every `someMethod(` an update: bullet names, once per item. The bullet's subject is the test it updates: the
   * method right after `update:`. Any other is named in the outcome, and may be production code.
   */
  scanMethods(item, text) {
    const subject = /^[ \t]*-[ \t]*update:[ \t]*`([A-Za-z_][A-Za-z0-9_]*)\(/.exec(text)?.[1];
    for (const [, method] of text.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)\(/g)) {
      if (method === void 0) continue;
      const key = `${item.id}	${method}`;
      if (this.seenUpdates.has(key)) {
        const seen = this.plan.updates.find((u) => u.id === item.id && u.method === method);
        if (seen && method === subject) seen.subject = true;
        continue;
      }
      this.seenUpdates.add(key);
      this.plan.updates.push({ id: item.id, method, subject: method === subject });
    }
  }
};

// plugin/scripts/src/formats/plan-shape.ts
var TOP = ["Architecture Decisions", "Step-by-Step Implementation Map (To-Do List)", "Open Questions"];
var MAP = TOP[1];
var GROUPS = ["Stabilization", "Red Phase", "Green Phase", "Post-Implementation Steps"];
var SECTIONS2 = /* @__PURE__ */ new Map([
  ["Stabilization", ["API Contract", "Database", "Interface-First / Build Stabilization", "Closing item"]],
  ["Red Phase", ["TDD Unit Red Phase", "TDD Integration Red Phase", "TDD System Test Red Phase"]],
  ["Green Phase", ["TDD Unit Green Phase", "TDD Integration Green Phase", "TDD System Test Green Phase"]]
]);
var LAST_GROUP = "Post-Implementation Steps";
function headingProblems(headings) {
  const out = [];
  const found = /* @__PURE__ */ new Set();
  let inMap = false;
  let group = "";
  let lastTop = 0;
  let lastGroup = 0;
  let lastSection = 0;
  for (const { inPlan, line: n, text } of headings) {
    if (!inPlan) continue;
    if (text.startsWith("## ")) {
      const name = text.slice(3);
      inMap = name === MAP;
      group = "";
      if (name === "Review Findings" || isRunLogHeading(text) || name.includes("Blockers")) continue;
      const p = TOP.indexOf(name) + 1;
      if (p === 0) {
        out.push(`'## ${name}' (line ${n}) is not a plan section - the plan has ${TOP[0]}, ${TOP[1]} and ${TOP[2]}`);
      } else if (p < lastTop) {
        out.push(`'## ${name}' (line ${n}) comes after '## ${TOP[lastTop - 1]}' - keep the order ${TOP.join(", ")}`);
      } else {
        found.add(p);
        lastTop = p;
      }
    } else if (text.startsWith("### ") && inMap) {
      const name = text.slice("### ".length);
      const p = GROUPS.indexOf(name) + 1;
      group = name;
      lastSection = 0;
      if (p === 0) {
        out.push(`'### ${name}' (line ${n}) is not a step-map group - use ${GROUPS.join(", ")}`);
        group = "";
      } else if (p < lastGroup) {
        out.push(`'### ${name}' (line ${n}) comes after '### ${GROUPS[lastGroup - 1]}' - the groups run ` + GROUPS.join(", "));
      } else {
        lastGroup = p;
      }
    } else if (text.startsWith("#### ") && inMap && SECTIONS2.has(group) && text !== "#### Performance") {
      const name = text.slice(5);
      const list = SECTIONS2.get(group);
      const p = list.indexOf(name) + 1;
      if (p === 0) {
        out.push(`'#### ${name}' (line ${n}) is not a section of ${group} - use ${list.join(", ")}`);
      } else if (p < lastSection) {
        out.push(`'#### ${name}' (line ${n}) is out of order under ${group} - the order is ${list.join(", ")}`);
      } else {
        lastSection = p;
      }
    }
  }
  TOP.forEach((name, k) => {
    if (!found.has(k + 1)) out.push(`no '## ${name}' section - the plan has ${TOP[0]}, ${TOP[1]} and ${TOP[2]}`);
  });
  return out;
}
function performanceSectionProblems(headings) {
  const out = [];
  const sectionsIn = /* @__PURE__ */ new Map();
  let group = "";
  let inPlan = true;
  for (const h of headings) {
    if (h.inPlan !== inPlan) {
      inPlan = h.inPlan;
      group = "";
    }
    if (h.text.startsWith("### ")) {
      group = h.text.slice("### ".length);
    } else if (h.text.startsWith("#### ")) {
      const k = (sectionsIn.get(group) ?? 0) + 1;
      sectionsIn.set(group, k);
      if (h.text.slice(5) === "Performance" && (group !== LAST_GROUP || k !== 1)) {
        out.push(`the Performance section (line ${h.line}) sits under '${group}' as section ${k} - it is the first section of ${LAST_GROUP}`);
      }
    }
  }
  return out;
}

// plugin/scripts/src/formats/plan-checks.ts
function isCodeList(value) {
  return /^`[^`]+`([ ]*,[ ]*`[^`]+`)*$/.test(value);
}
function planProblems(plan2) {
  const out = [];
  for (const d of plan2.duplicates) out.push(`duplicate ID: ${d.id} (lines ${d.first} and ${d.again})`);
  for (const u of plan2.unidentified) {
    out.push(`checklist item without an ID at line ${u.line}: ${[...u.text].slice(0, 70).join("")}`);
  }
  out.push(...plan2.placeholders.map(placeholderProblem));
  out.push(...strayProblems(plan2));
  for (const e of plan2.entries) {
    if (e.item !== null && !plan2.byId.has(e.item)) {
      out.push(`${e.file}:${e.line}: ${entryLabel(e)} names ${e.item}, which no item defines`);
    }
  }
  out.push(...findingProblems(plan2.findings));
  out.push(...dependencyProblems(plan2));
  out.push(...codeFieldProblems(plan2));
  out.push(...shapeProblems(plan2));
  out.push(...performanceSectionProblems(plan2.headings));
  out.push(...performanceProblems(plan2));
  return out;
}
function placeholderProblem(p) {
  return `${p.id} leaves "${p.field}:" empty at line ${p.line}`;
}
function fenceProblem(p) {
  return `${p.file}:${p.line}: a fenced block opened here never closes`;
}
var entryLabel = (e) => `RL${pad2(e.number)}`;
function strayProblems(plan2) {
  const found = [];
  const add2 = (at, text) => {
    found.push({ at, text: `${at.file}:${at.line}: ${text}` });
  };
  for (const h of plan2.headings) {
    if (!h.inPlan) continue;
    const base = baseName(h.file);
    if (h.text === "## Review Findings") {
      add2(h, `'## Review Findings' sits in the ${base} - the log beside it owns the findings`);
    }
    if (isRunLogHeading(h.text)) add2(h, `'## Run Log' sits in the ${base} - the log beside it owns the run log`);
    if (/^##+ .*Blockers/.test(h.text)) {
      add2(h, `a Blockers heading sits in the ${base} - the section is '## Open Questions'; blockers go to the log beside it`);
    }
  }
  for (const r of plan2.logRecordsInPlan) {
    if (r.kind === "finding" && r.underFindings) continue;
    const owns = r.kind === "finding" ? "the findings" : "the run log";
    add2(r, `${r.id} sits in the ${baseName(r.file)} - the log beside it owns ${owns}`);
  }
  for (const e of plan2.entries) {
    const label = entryLabel(e);
    const order = entryOrderProblem(label, e.number, e.inRunLog, e.highestBefore);
    if (order) add2(e, order);
    if (e.item === null) add2(e, `${label} names no item - write it as **${label} (<item ID>):**`);
  }
  for (const u of plan2.unclosed) found.push({ at: u, text: fenceProblem(u) });
  const rank2 = (p) => p.inPlan ? 0 : 1;
  found.sort((a, b) => rank2(a.at) - rank2(b.at) || a.at.line - b.at.line);
  return found.map((f) => f.text);
}
function findingProblems(findings2) {
  const out = [];
  for (const f of findings2) {
    if (f.resolution === "") {
      out.push(`${f.id} (line ${f.line}) has no 'Resolution:' line - mechanical or decision`);
    } else if (f.resolution !== "mechanical" && f.resolution !== "decision") {
      out.push(`${f.id} has Resolution: '${f.resolution}' - must be mechanical or decision`);
    } else if (f.resolution === "mechanical" && f.action === "" && f.escalated === "") {
      out.push(`${f.id} is mechanical but its 'Action:' is empty - apply it and record what changed`);
    }
  }
  return out;
}
function dependencyProblems(plan2) {
  const out = [];
  const pos = (group) => plan2.groupPos.get(group);
  for (const item of plan2.items) {
    for (const d of item.deps) {
      const dep = plan2.byId.get(d);
      if (!dep) {
        out.push(`${item.id} depends on ${d}, which no item defines`);
        continue;
      }
      const from = pos(item.group);
      const to = pos(dep.group);
      if (from !== void 0 && to !== void 0 && from < to) {
        out.push(`${item.id} (${item.group}) depends on ${d} (${dep.group}), which runs later`);
      }
    }
  }
  const cycles = findCycles(plan2);
  if (cycles.length) out.push("circular dependencies:" + cycles.map((c) => `
  ${c}`).join(""));
  return out;
}
function findCycles(plan2) {
  const cycles = [];
  const state = /* @__PURE__ */ new Map();
  const path = [];
  const visit = (id) => {
    state.set(id, "onPath");
    path.push(id);
    for (const d of plan2.byId.get(id).deps) {
      if (!plan2.byId.has(d)) continue;
      if (state.get(d) === "onPath") cycles.push([...path.slice(path.indexOf(d)), d].join(" after "));
      else if (state.get(d) !== "done") visit(d);
    }
    state.set(id, "done");
    path.pop();
  };
  for (const item of plan2.items) if (state.get(item.id) !== "done") visit(item.id);
  return cycles;
}
function codeFieldProblems(plan2) {
  const out = [];
  for (const { id, covers, mocks } of plan2.items) {
    if (isPerformance(id)) continue;
    if (covers === null) {
      if (stepPhase(id) === "red" && isPlainStepId(id)) {
        out.push(`${id} has no 'covers:' - name the method signatures or the entry point it tests`);
      }
    } else if (!isCodeList(covers)) {
      out.push(`${id}'s covers: is not a list of backticked entries - write 'covers: \`method()\`, \`other()\`' or the entry point in backticks`);
    }
    if (mocks !== null && mocks !== "none" && mocks !== "`none`" && !isCodeList(mocks)) {
      out.push(`${id}'s mocks: is not 'none' or a list of backticked names - write 'mocks: \`Collaborator\`'`);
    }
  }
  return out;
}
function shapeProblems(plan2) {
  const out = headingProblems(plan2.headings);
  out.push(...headerLineProblems(plan2));
  for (const item of plan2.items) {
    const placement = placementProblem(item);
    if (placement) out.push(placement);
    out.push(...greenDepProblems(item));
  }
  out.push(...pairingProblems(plan2.items));
  return out;
}
function headerLineProblems(plan2) {
  const out = [];
  if (!plan2.hasModules) out.push("no **Affected Modules:** line above the first section");
  if (!plan2.hasSpec) {
    out.push("no **Spec:** line linking the task's spec above the first section - write '**Spec:** [<task>](spec.md)'");
  }
  return out;
}
function placementProblem(item) {
  const type = stepType(item.id);
  const home = HOME.get(type);
  if (home !== void 0 && item.section !== home) {
    return `${item.id} sits under '${item.group} / ${item.section}' - it belongs under ${home}`;
  }
  if (type === STEP_PREFIX.stabilize && item.group !== "Stabilization") {
    return `${item.id} sits under '${item.group}' - it belongs under Stabilization`;
  }
  if (type === STEP_PREFIX.post && item.group !== "Post-Implementation Steps") {
    return `${item.id} sits under '${item.group}' - it belongs under Post-Implementation Steps`;
  }
  return null;
}
function greenDepProblems(item) {
  if (stepPhase(item.id) !== "green") return [];
  return item.deps.filter((d) => !(stepPhase(d) === "green" && isPlainStepId(d))).map((d) => `${item.id}'s after: names ${d} - a green step waits only on green steps`);
}
function pairKey(item) {
  const layer = stepLayer(item.id);
  return `${layer}|${item.target}|${layer === "system" ? "" : item.testField}`;
}
function pairingProblems(items) {
  const red = new Set(items.filter((i) => stepPhase(i.id) === "red").map(pairKey));
  const green = new Set(items.filter((i) => stepPhase(i.id) === "green").map(pairKey));
  const out = [];
  for (const item of items) {
    const phase = stepPhase(item.id);
    if (phase === "red" && !green.has(pairKey(item))) out.push(`${item.id} has no green step with the same target and test class`);
    if (phase === "green" && !red.has(pairKey(item))) out.push(`${item.id} has no red step with the same target and test class`);
  }
  return out;
}
function performanceProblems(plan2) {
  const out = [];
  for (const { id, group, section, coversCode, rerun, namesScenario } of plan2.items) {
    if (!isPerformance(id)) {
      if (section === "Performance") out.push(`${id} sits under Performance - only PM items belong there`);
      continue;
    }
    if (section !== "Performance") {
      out.push(`${id} sits under '${group} / ${section}' - a performance step belongs under Performance`);
    }
    if (!coversCode) {
      out.push(`${id} names no entry point - write 'covers: \`<entry point>\`' on the step line`);
    }
    if (rerun) {
      if (plan2.thresholds.has(id)) {
        out.push(`${id} is a rerun and carries a 'threshold:' line - the test in the tree owns the threshold`);
      }
    } else {
      if (!plan2.thresholds.has(id)) {
        out.push(`${id} has no 'threshold:' line - copy the figure, its unit and the load from the spec`);
      }
      if (!namesScenario) {
        out.push(`${id} names no spec scenario - write 'scenarios: AC<nn>' on the step line`);
      }
    }
  }
  return out;
}
function openUpdates(plan2) {
  return plan2.updates.filter((u) => !plan2.byId.get(u.id).done);
}

// plugin/scripts/src/formats/plan-report.ts
var GROUP_WIDTH = 28;
var COUNT_WIDTH2 = 3;
var ID_WIDTH = 6;
function statusLines(plan2) {
  const groups = /* @__PURE__ */ new Map();
  for (const item of plan2.items) {
    const name = item.group || "(ungrouped)";
    const g = groups.get(name) ?? { done: 0, total: 0, open: [] };
    groups.set(name, g);
    g.total++;
    if (item.done) g.done++;
    else g.open.push(item.id);
  }
  const lines = [];
  for (const [name, g] of groups) {
    const counts = `${String(g.done).padStart(COUNT_WIDTH2)}/`;
    lines.push(g.open.length === 0 ? `${name.padEnd(GROUP_WIDTH)} ${counts}${g.total}` : `${name.padEnd(GROUP_WIDTH)} ${counts}${String(g.total).padEnd(COUNT_WIDTH2 + 1)} open: ${g.open.join(", ")}`);
  }
  const done = plan2.items.filter((i) => i.done).length;
  lines.push(`${"TOTAL".padEnd(GROUP_WIDTH)} ${String(done).padStart(COUNT_WIDTH2)}/${plan2.items.length}`);
  return lines;
}
function has(haystack, needle) {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}
function inScope(item, scope) {
  if (scope.group !== "" && !has(item.group, scope.group)) return false;
  if (scope.sections.length === 0) return true;
  return scope.sections.some((s) => s !== "" && has(item.section, s));
}
function scopeProblem(plan2, scope) {
  if (scope.group !== "") {
    const matching = [...new Set(plan2.items.map((i) => i.group).filter((g) => has(g, scope.group)))];
    if (matching.length === 0) return `no group matching '${scope.group}' in this plan`;
    if (matching.length > 1) return `'${scope.group}' matches ${matching.length} groups - narrow it: ${matching.join(", ")}`;
  }
  if (!plan2.items.some((i) => inScope(i, scope))) return "no item is in scope";
  return null;
}
function nextLines(plan2, scope, all) {
  const first = plan2.items.find((i) => !i.done && inScope(i, scope));
  if (!first) return ["every item in scope is ticked"];
  const stage = first.group;
  const lines = [`group: ${stage || "(ungrouped)"}`];
  const eligible = [];
  const waiting = /* @__PURE__ */ new Map();
  for (const item of plan2.items) {
    if (item.done || item.group !== stage || !inScope(item, scope)) continue;
    const blockers = item.deps.filter((d) => !plan2.byId.get(d)?.done);
    if (blockers.length === 0) eligible.push(item);
    else waiting.set(item.id, blockers);
  }
  if (eligible.length === 0) lines.push("nothing eligible - every open item in this group waits on another");
  const rank2 = chainLength(plan2);
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const [a, b] = [eligible[i], eligible[j]];
      if (a !== void 0 && b !== void 0 && rank2(b.id) > rank2(a.id)) [eligible[i], eligible[j]] = [b, a];
    }
  }
  for (const item of eligible) {
    lines.push(`${item.id.padEnd(ID_WIDTH)} ${item.header}`);
  }
  const riding = chained(plan2, eligible, waiting);
  for (const item of riding) {
    const on = (waiting.get(item.id) ?? []).join(", ");
    lines.push(`  (chain) ${item.id.padEnd(ID_WIDTH)} after ${on}  ${item.header}`);
  }
  if (all) {
    for (const item of plan2.items) {
      const on = waiting.get(item.id);
      if (on && !riding.includes(item)) lines.push(`  (waiting) ${item.id.padEnd(ID_WIDTH)} after ${on.join(", ")}`);
    }
  }
  return lines;
}
function chained(plan2, eligible, waiting) {
  const startable = new Map(eligible.map((i) => [i.id, i.section]));
  const found = [];
  for (let grew = true; grew; ) {
    grew = false;
    for (const item of plan2.items) {
      const on = waiting.get(item.id);
      if (!on || startable.has(item.id) || !on.every((d) => startable.get(d) === item.section)) continue;
      startable.set(item.id, item.section);
      found.push(item);
      grew = true;
    }
  }
  return plan2.items.filter((i) => found.includes(i));
}
function chainLength(plan2) {
  const memo = /* @__PURE__ */ new Map();
  const rank2 = (id) => {
    const known = memo.get(id);
    if (known !== void 0) return known;
    memo.set(id, 1);
    let best = 0;
    for (const item of plan2.items) {
      if (!item.done && item.deps.includes(id)) best = Math.max(best, rank2(item.id));
    }
    memo.set(id, best + 1);
    return best + 1;
  };
  return rank2;
}

// plugin/scripts/src/core/sections.ts
function sectionRange(lines, heading) {
  let start2 = -1;
  for (const [i, line2] of lines.entries()) {
    if (line2.startsWith(heading)) start2 = i;
    else if (start2 >= 0 && line2.startsWith("## ")) return [start2, i - 1];
  }
  return start2 >= 0 ? [start2, lines.length - 1] : null;
}
function sectionLines(lines, heading) {
  const range = sectionRange(lines, heading);
  return range ? lines.slice(range[0], range[1] + 1) : null;
}

// plugin/scripts/src/formats/plan-stubs.ts
var STUBS = "## Stubs";
var DEFAULT_MARKER = "stub-intent:";
function stubMarker(logLines) {
  for (const l of sectionLines(logLines, STUBS) ?? []) {
    const marker = /^Marker: `(.*)`[ \t\v\f]*$/.exec(l)?.[1];
    if (marker !== void 0) return marker;
  }
  return "";
}
function stubFiles(logLines) {
  return (sectionLines(logLines, STUBS) ?? []).flatMap((l) => /^- `([^`]*)`/.exec(l)?.[1] ?? []);
}
function stubsLeft(io, logLines, target = "") {
  const marker = stubMarker(logLines);
  if (marker === "") return [];
  const left = [];
  for (const f of stubFiles(logLines)) {
    const name = baseName(f);
    if (f === "" || target && name !== target && !name.startsWith(target + ".")) continue;
    const path = `${io.repoRoot}/${f}`;
    if (!isFile(io, path)) continue;
    readLines(io, path).forEach((line2, i) => {
      if (line2.includes(marker)) left.push(`${f}:${i + 1}:${line2}`);
    });
  }
  return left;
}
function recordStubs(io, log, paths2, marker) {
  const rels = paths2.map((f) => {
    if (!exists(io, f)) die(`no such file: ${f}`);
    return repoRelative(io, f, false);
  });
  const raw2 = readRawLines(io, log);
  const lines = () => raw2.map(clean);
  const recorded = sectionRange(lines(), STUBS);
  if (!recorded) {
    raw2.push("", STUBS, "", `Marker: \`${marker || DEFAULT_MARKER}\``, "");
  } else if (marker && marker !== stubMarker(lines())) {
    die(`the Stubs section already records marker \`${stubMarker(lines())}\`; --marker cannot change it`);
  }
  let end = sectionRange(lines(), STUBS)[1];
  const said = [];
  for (const rel of rels) {
    if (stubFiles(lines()).includes(rel)) {
      said.push(`already recorded: ${rel}`);
      continue;
    }
    raw2.splice(++end, 0, `- \`${rel}\``);
    said.push(`recorded: ${rel}`);
  }
  if (!recorded || said.some((s) => s.startsWith("recorded: "))) writeLines(io, log, raw2);
  for (const s of said) io.out(s);
  return 0;
}
function checkStubs(io, log) {
  if (!isFile(io, log)) die(`no plan log at ${fromRoot(io, log)}`, 1);
  const lines = readLines(io, log);
  if (!sectionRange(lines, STUBS)) {
    io.out(`${fromRoot(io, log)}: no Stubs section - nothing recorded to check`);
    return 0;
  }
  const left = stubsLeft(io, lines);
  if (left.length) {
    io.out(`stub marker \`${stubMarker(lines)}\` still present:`);
    for (const l of left) io.out(`  ${l}`);
    return 1;
  }
  io.out(`no stub marker remains in the ${stubFiles(lines).filter((f) => f !== "").length} recorded file(s)`);
  return 0;
}

// plugin/scripts/src/formats/plan-snapshot.ts
import { createHash as createHash2 } from "node:crypto";

// plugin/scripts/src/formats/plan-log-entries.ts
function entryPaths(io, paths2) {
  return paths2.map((f) => {
    if (!exists(io, f)) die(`no such path: ${f}`);
    const rel = recordedPath(io, f);
    if (rel.includes(",")) die(`a path holding a comma cannot be recorded: ${f}`);
    const placed = repoAt(rel === "." ? io.repoRoot : `${io.repoRoot}/${rel}`);
    if (placed !== null && isIgnored(placed.top, placed.rel)) die(`git ignores ${f} - its tree cannot be recorded`);
    return rel;
  });
}
function besideLog(io, log, top) {
  const rel = below(top, absolutePath(io, dirOf(slashed(log))));
  return rel === null || rel === "" ? [] : [rel];
}
function pathList(list) {
  return list.split(",").map((p) => p.trim()).filter((p) => p);
}
function addEntry(raw2, heading, entry) {
  if (!sectionRange(raw2.map(clean), heading)) raw2.push("", heading);
  const [start2, end] = sectionRange(raw2.map(clean), heading);
  let last = end;
  while (last > start2 && clean(raw2[last] ?? "") === "") last -= 1;
  const first = last === start2;
  raw2.splice(last + 1, first ? end - start2 : 0, ...first ? ["", entry] : [entry]);
  const next3 = last + (first ? 3 : 2);
  if (next3 < raw2.length && clean(raw2[next3] ?? "") !== "") raw2.splice(next3, 0, "");
}
function byRepo(root, rels) {
  const repos = /* @__PURE__ */ new Map();
  const outside = [];
  for (const path of rels) {
    const placed = repoAt(path === "." ? root : `${root}/${path}`);
    if (placed === null) outside.push(path);
    else repos.set(placed.top, [...repos.get(placed.top) ?? [], { ...placed, path }]);
  }
  return { repos, outside };
}
function oneRepo(root, rels) {
  const { repos, outside } = byRepo(root, rels);
  if (outside.length > 0) return `no git repository holds ${outside.join(", ")}`;
  const first = [...repos][0];
  if (repos.size !== 1 || first === void 0) {
    return `the paths lie in ${repos.size} repositories - hash each one's paths on their own`;
  }
  return { top: first[0], placed: first[1] };
}
function treeHashUnder(io, log, rels) {
  const repo = oneRepo(io.repoRoot, rels);
  if (typeof repo === "string") return repo;
  const hash = treeHash(repo.top, repo.placed.map((p) => p.rel), besideLog(io, log, repo.top));
  return hash === null ? `could not hash the tree in ${repo.top}` : { top: repo.top, hash };
}

// plugin/scripts/src/formats/plan-snapshot.ts
var SNAPSHOTS = "## Snapshots";
var ENTRY2 = /^- ([a-z][a-z0-9-]*) · tree ([0-9a-f]+) · paths: (.*)$/;
function snapshots(io, log) {
  const lines = readLines(io, log);
  const range = sectionRange(lines, SNAPSHOTS);
  if (!range) return [];
  return lines.slice(range[0], range[1] + 1).flatMap((line2) => {
    const m = ENTRY2.exec(line2);
    if (!m) return [];
    const [, name = "", hash = "", paths2 = ""] = m;
    return [{ name, hash, paths: pathList(paths2) }];
  });
}
function checkName(name) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) die("a snapshot name is lower-case letters, digits and dashes: start, seam");
}
function repoOf(io, s) {
  const repo = oneRepo(io.repoRoot, s.paths);
  return typeof repo === "string" ? null : repo;
}
function owner(io, log) {
  const dir = dirOf(log);
  const words = fromRoot(io, dir).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "plan";
  const where = createHash2("sha1").update(canonical(absolutePath(io, dir)).toLowerCase()).digest("hex").slice(0, 8);
  return `${words}-${where}`;
}
function snapshotTake(io, log, name, paths2) {
  checkName(name);
  if (paths2.length < 1) die("take needs at least one path");
  const { repos, outside } = byRepo(io.repoRoot, entryPaths(io, paths2));
  for (const path of outside) io.err(`${path} is in no git repository - left out of the snapshot`);
  if (repos.size === 0) die("no path is in a git repository - no snapshot taken", 1);
  const have = snapshots(io, log);
  const raw2 = readRawLines(io, log);
  for (const [top, placed] of repos) {
    const kept = have.find((s) => s.name === name && repoOf(io, s)?.top === top);
    if (kept && hasTree(top, kept.hash)) {
      keepTree(top, owner(io, log), kept.hash);
      io.out(`kept: ${name} \xB7 tree ${kept.hash.slice(0, 12)} \xB7 paths: ${kept.paths.join(",")}`);
      continue;
    }
    const hash = treeHash(top, placed.map((p) => p.rel), besideLog(io, log, top));
    if (hash === null) die(`could not hash the tree in ${top}`);
    if (!keepTree(top, owner(io, log), hash)) die(`could not keep the tree in ${top}`);
    const given = placed.map((p) => p.path).join(",");
    const entry = `- ${name} \xB7 tree ${hash} \xB7 paths: ${given}`;
    const isGone = (l) => {
      const [, itsName, itsHash] = ENTRY2.exec(clean(l)) ?? [];
      return kept !== void 0 && itsName === name && itsHash === kept.hash;
    };
    const gone = raw2.findIndex(isGone);
    if (gone >= 0) raw2[gone] = entry;
    else addEntry(raw2, SNAPSHOTS, entry);
    io.out(`taken: ${name} \xB7 tree ${hash.slice(0, 12)} \xB7 paths: ${given}`);
  }
  writeLines(io, log, raw2);
  return 0;
}
function scopeOf(s, asked) {
  if (asked.length === 0) return s.paths;
  return [
    ...asked.filter((a) => s.paths.some((p) => under(p, a))),
    ...s.paths.filter((p) => asked.some((a) => a !== p && under(a, p)))
  ];
}
function compared(io, log, s, scope) {
  const repo = repoOf(io, s);
  if (repo === null) die(`the repository holding ${s.paths.join(", ")} is gone - nothing to compare`, 1);
  const paths2 = byRepo(io.repoRoot, scope).repos.get(repo.top)?.map((p) => p.rel) ?? [];
  if (paths2.length === 0) return null;
  const now = treeHash(repo.top, repo.placed.map((p) => p.rel), besideLog(io, log, repo.top));
  if (now === null) die(`could not hash the tree in ${repo.top}`);
  return { top: repo.top, then: s.hash, now, paths: paths2 };
}
function treeGone(s, top) {
  die(`snapshot ${s.name} (tree ${s.hash.slice(0, 12)}) is gone from ${top} - nothing to compare`, 1);
}
function printPatch(io, s, c) {
  const text = treePatch(c.top, c.then, c.now, c.paths, below(io.repoRoot, c.top) ?? "");
  if (text === null) treeGone(s, c.top);
  if (text.trim() === "") return 0;
  io.out(text.replace(/\n$/, ""));
  return 1;
}
function printChanges(io, s, c) {
  const changes = treeChanges(c.top, c.then, c.now, c.paths);
  if (changes === null) treeGone(s, c.top);
  const prefix = below(io.repoRoot, c.top);
  const shown = (file) => prefix ? `${prefix}/${file}` : file;
  for (const { kind, path, from } of changes) {
    io.out(kind === "renamed" ? `renamed ${shown(from ?? "")} -> ${shown(path)}` : `${kind} ${shown(path)}`);
  }
  return changes.length;
}
function snapshotChanged(io, log, name, paths2, patch) {
  checkName(name);
  const named = snapshots(io, log).filter((s) => s.name === name);
  if (named.length === 0) die(`no snapshot named ${name} in ${fromRoot(io, log)}`, 1);
  const asked = paths2.map((f) => recordedPath(io, f));
  let answered = 0;
  let printed = 0;
  for (const s of named) {
    const scope = scopeOf(s, asked);
    if (scope.length === 0) continue;
    const c = compared(io, log, s, scope);
    if (c === null) continue;
    answered += 1;
    printed += patch ? printPatch(io, s, c) : printChanges(io, s, c);
  }
  if (answered === 0) die(`snapshot ${name} holds none of: ${asked.join(", ")}`, 1);
  if (printed === 0) io.out(`nothing changed since ${name}`);
  return 0;
}
function snapshotDrop(io, log) {
  let dropped = 0;
  for (const s of snapshots(io, log)) {
    const repo = repoOf(io, s);
    if (repo === null) continue;
    dropTree(repo.top, owner(io, log), s.hash);
    dropped += 1;
  }
  io.out(`dropped: ${dropped} snapshot${dropped === 1 ? "" : "s"}`);
  return 0;
}

// plugin/scripts/src/formats/plan-suite.ts
var SUITE = "## Suite Runs";
function suiteRun(flags) {
  const { stage, total, skipped, verdict, paths: paths2 } = flags;
  if (!stage || !total || !skipped || !verdict) die("record needs --stage, --total, --skipped and --verdict");
  if (verdict !== "green" && verdict !== "red") die("--verdict is green or red");
  return { stage, total: wholeNumber("--total", total), skipped: wholeNumber("--skipped", skipped), verdict, paths: paths2 };
}
function wholeNumber(flag, value) {
  if (!/^[0-9]+$/.test(value)) die(`${flag} takes a whole number`);
  return Number(value);
}
function suiteRecord(io, log, run2) {
  if (run2.paths.length < 1) die("record needs at least one path to hash");
  const rels = entryPaths(io, run2.paths);
  const hashed = treeHashUnder(io, log, rels);
  if (typeof hashed === "string") die(`could not hash the tree: ${hashed}`);
  const { hash } = hashed;
  const raw2 = readRawLines(io, log);
  const figures = `total ${run2.total} \xB7 skipped ${run2.skipped} \xB7 ${run2.verdict}`;
  addEntry(raw2, SUITE, `- ${run2.stage} \xB7 tree ${hash} \xB7 ${figures} \xB7 paths: ${rels.join(",")}`);
  writeLines(io, log, raw2);
  io.out(`recorded: ${run2.stage} \xB7 tree ${hash.slice(0, 12)} \xB7 ${figures}`);
  return 0;
}
var ENTRY3 = /^- (.*) · tree ([0-9a-f]*) · total ([^ ]*) · skipped ([^ ]*) · ([^ ]*) · paths: (.*)$/;
function parseEntry(line2) {
  const m = ENTRY3.exec(line2);
  if (!m) return `'${line2}' is not a Suite Runs entry - suite record writes them`;
  const [, stage = "", hash = "", total = "", skipped = "", verdict = "", paths2 = ""] = m;
  for (const [name, value] of [["total", total], ["skipped", skipped]]) {
    if (!/^[0-9]+$/.test(value)) return `the Suite Runs entry's ${name} '${value}' is not a whole number`;
  }
  if (verdict !== "green" && verdict !== "red") return `the Suite Runs entry's verdict '${verdict}' is neither green nor red`;
  return { stage, hash, total: Number(total), skipped: Number(skipped), verdict, paths: pathList(paths2) };
}
function entries(io, log) {
  const lines = readLines(io, log);
  const range = sectionRange(lines, SUITE);
  if (!range) return null;
  return lines.slice(range[0], range[1] + 1).map((text, i) => ({ line: range[0] + i + 1, text })).filter((e) => e.text.startsWith("- "));
}
function suiteProblems(io, log) {
  return (entries(io, log) ?? []).flatMap((e) => {
    const run2 = parseEntry(e.text);
    return typeof run2 === "string" ? [`${fromRoot(io, log)}:${e.line}: ${run2}`] : [];
  });
}
function overlap(a, b) {
  return a.some((p) => b.some((q) => under(p, q) || under(q, p)));
}
function suiteCheck(io, log) {
  const all = entries(io, log);
  if (!all) die(`no Suite Runs section in ${fromRoot(io, log)} - nothing recorded to compare`, 1);
  if (all.length === 0) die("the Suite Runs section is empty", 1);
  let last = [];
  const unread = [];
  all.forEach((e, at) => {
    const run2 = parseEntry(e.text);
    if (typeof run2 === "string") {
      unread.push({ at, line: e.line, why: run2 });
      return;
    }
    last = [...last.filter((l) => !overlap(l.run.paths, run2.paths)), { at, run: run2 }];
  });
  const covered = last.length === 0 ? -1 : Math.min(...last.map((l) => l.at));
  const bad = unread.find((u) => u.at > covered);
  if (bad) die(`${fromRoot(io, log)}:${bad.line}: ${bad.why}`, 1);
  let moved2 = false;
  for (const { run: run2 } of last) {
    const now = treeHashUnder(io, log, run2.paths);
    if (typeof now === "string") die(`could not hash the tree: ${now}`);
    const which = last.length === 1 ? "" : ` \xB7 paths: ${run2.paths.join(",")}`;
    if (now.hash === run2.hash) {
      io.out(`unchanged since ${run2.stage}: total ${run2.total}, skipped ${run2.skipped}, ${run2.verdict}${which}`);
    } else {
      io.out(`moved since ${run2.stage} - run the suite${which}`);
      moved2 = true;
    }
  }
  return moved2 ? 1 : 0;
}

// plugin/scripts/src/formats/plan-task.ts
function taskDirOf(io, planFile) {
  return workDirOf(io, absolutePath(io, dirOf(planFile))).dir;
}
function resolveTask2(io, target) {
  const dir = target ? workDirFrom(io, target, "plan file or task directory", (plan2) => taskDirOf(io, plan2)) : taskInFlight(io);
  return { dir, plans: workFiles(io, dir, ["plan.md"]) };
}
function taskInFlight(io) {
  return oneInFlight(io, {
    file: "plan.md",
    depth: 3,
    noun: "task",
    owner: (plan2) => taskDirOf(io, plan2),
    none: "no task directory under docs/ holds a plan - name one",
    several: (count2, noun) => `docs/ holds ${count2} ${noun}s in flight - name one:`,
    item: (dir) => `  ${fromRoot(io, dir)}`
  });
}
function itemsOf(io, planFile) {
  return parsePlan({ name: planFile, lines: readLines(io, planFile) }, null).items;
}
function task2(io, target) {
  const t = resolveTask2(io, target);
  io.out(fromRoot(io, t.dir));
  let unfinished = 0;
  for (const p of t.plans) {
    const items = itemsOf(io, p);
    const done = items.filter((i) => i.done).length;
    let state;
    if (items.length === 0) {
      state = "no items - not in plan format";
      unfinished++;
    } else if (done === items.length) {
      state = "complete";
    } else {
      state = `${items.length - done} open`;
      unfinished++;
    }
    io.out(progressLine(p.slice(t.dir.length + 1), done, items.length, state));
  }
  if (unfinished === 0) {
    io.out("every plan complete - nothing is open in this task");
    return 0;
  }
  io.out(`${unfinished} of ${t.plans.length} plans still open`);
  return 1;
}

// plugin/scripts/src/formats/plan-scenarios.ts
function specScenarios(io, spec4) {
  return parseDesign({ name: spec4, lines: readLines(io, spec4) }, [], null).scenarios.filter((s) => s.heading.trimEnd() === "## Acceptance Scenarios").map((s) => s.id);
}
function notInSpec(who, ac) {
  return `${who} names ${ac}, which the spec does not carry`;
}
var SCENARIO_STEP = new RegExp(`^(${[
  STEP_PREFIX.redUnit,
  STEP_PREFIX.redIntegration,
  STEP_PREFIX.redSystem,
  STEP_PREFIX.performance
].join("|")})`);
function scenarioSteps(io, planFile) {
  return itemsOf(io, planFile).filter((item) => SCENARIO_STEP.test(item.id) && item.scenarios.length > 0).map((item) => ({ id: item.id, done: item.done, cls: item.testClass, scenarios: item.scenarios }));
}
function namedInTask(io, taskDir, planFile) {
  const named = /* @__PURE__ */ new Set();
  for (const p of [...filesOfWork(io, taskDir, ["plan.md"]), planFile]) {
    for (const step of scenarioSteps(io, p)) for (const ac of step.scenarios) named.add(ac);
    for (const note of coverageNotes(readLines(io, p))) named.add(note.id);
  }
  return named;
}
function coverageNotes(lines) {
  const notes = [];
  let paragraph = "";
  const fences = new Fences();
  const flush = () => {
    if (paragraph !== "") notes.push(...heldIn(paragraph));
    paragraph = "";
  };
  for (const [i, raw2] of lines.entries()) {
    const kind = fences.read(raw2, i + 1);
    if (kind === "open") flush();
    if (kind !== null) continue;
    const line2 = raw2.replace(/^\s*>\s?/, "").replace(/^\s+/, "");
    if (line2 === "") flush();
    else paragraph += (paragraph === "" ? "" : " ") + line2;
  }
  flush();
  return notes;
}
var SENTENCE_STARTING_WITH_SCENARIO = /(^|[.!?]\s+)AC[0-9]+/;
var SCENARIO_SUBJECT = /^AC[0-9]+(, AC[0-9]+)*(,? and AC[0-9]+)?/;
var NEXT_SENTENCE_STARTING_WITH_SCENARIO = /[.!?]\s+AC[0-9]+/;
var CLAUSE_END = /[.!?]\s+([A-Z][a-z]|AC[0-9]+|DN[0-9]+)/;
var HELD_OR_MEASURED = /(held by|a measurement)/;
function heldIn(paragraph) {
  const out = [];
  let search = paragraph.replace(/\s+/g, " ");
  let m;
  while ((m = SENTENCE_STARTING_WITH_SCENARIO.exec(search)) !== null) {
    const candidate = search.slice(m.index + m[0].indexOf("AC"));
    const subject = SCENARIO_SUBJECT.exec(candidate)[0];
    const tail = candidate.slice(subject.length);
    const nextSubject = NEXT_SENTENCE_STARTING_WITH_SCENARIO.exec(tail);
    let clause = nextSubject ? tail.slice(0, nextSubject.index) : tail;
    const end = CLAUSE_END.exec(clause);
    if (end) clause = clause.slice(0, end.index);
    if (HELD_OR_MEASURED.test(clause)) {
      const text = candidate.slice(0, subject.length + clause.length);
      for (const id of subject.match(SCENARIO_IDS)) out.push({ id, text });
    }
    search = tail;
  }
  return out;
}

// plugin/scripts/src/formats/plan-acceptance.ts
function acceptance(io, target) {
  const t = resolveTask2(io, target);
  const spec4 = `${t.dir}/spec.md`;
  if (!isFile(io, spec4)) die(`no spec.md in ${fromRoot(io, t.dir)} - nothing to check the plans against`, 1);
  const scenarios = specScenarios(io, spec4);
  if (scenarios.length === 0) die(`${fromRoot(io, spec4)} numbers no AC scenario under '## Acceptance Scenarios'`, 1);
  const evidence = /* @__PURE__ */ new Map();
  const add2 = (ac, e) => evidence.set(ac, [...evidence.get(ac) ?? [], e]);
  const unknown = [];
  const files = new ClassFiles(io);
  for (const p of t.plans) {
    const rel = p.slice(t.dir.length + 1);
    for (const step of scenarioSteps(io, p)) {
      const file = step.done && step.cls ? files.find(step.cls) : "";
      for (const ac of step.scenarios) {
        if (scenarios.includes(ac)) add2(ac, { kind: "step", plan: rel, id: step.id, done: step.done, cls: step.cls, file });
        else unknown.push(notInSpec(`${rel} ${step.id}`, ac));
      }
    }
    for (const note of coverageNotes(readLines(io, p))) {
      if (scenarios.includes(note.id)) add2(note.id, { kind: "note", text: note.text });
      else unknown.push(notInSpec(`${rel} coverage note`, note.id));
    }
  }
  const rows = scenarios.map((ac) => verdictRow(ac, evidence.get(ac) ?? []));
  io.out(`${fromRoot(io, t.dir)} \xB7 spec.md: ${scenarios.length} scenarios`);
  io.out("");
  for (const line2 of table(rows)) io.out(line2);
  if (unknown.length) {
    io.out("");
    for (const u of unknown) io.out(u);
  }
  io.out("");
  const ok = unknown.length === 0 && rows.every((r) => r.verdict === "covered" || r.verdict === "held");
  io.out(ok ? "every scenario is covered or held" : "not every scenario is covered or held - see above");
  return ok ? 0 : 1;
}
function verdictRow(ac, evidence) {
  if (evidence.length === 0) return { ac, verdict: "missing", detail: "no step names it and no coverage note holds it" };
  let verdict = "covered";
  const detail = [];
  for (const e of evidence) {
    if (e.kind === "note") {
      detail.push(e.text);
      continue;
    }
    const where = e.plan === "plan.md" ? "" : `${e.plan} `;
    if (!e.done) {
      detail.push(`${e.id} ${where}open`);
      if (verdict === "covered") verdict = "open";
    } else if (!e.cls) {
      detail.push(`${e.id} ${where}names no test class`);
      verdict = "absent";
    } else if (!e.file) {
      detail.push(`${e.id} \`${e.cls}\` not in the tree`);
      verdict = "absent";
    } else {
      detail.push(`${e.id} \`${e.cls}\` (${e.file})`);
    }
  }
  if (verdict === "covered" && evidence.every((e) => e.kind === "note")) verdict = "held";
  return { ac, verdict, detail: detail.join(" \xB7 ") };
}
function table(rows) {
  const idw = Math.max(2, ...rows.map((r) => r.ac.length));
  const vw = Math.max(7, ...rows.map((r) => r.verdict.length));
  return [
    `| ${"ID".padEnd(idw)} | ${"Verdict".padEnd(vw)} | Evidence |`,
    `|${"-".repeat(idw + 2)}|${"-".repeat(vw + 2)}|----------|`,
    ...rows.map((r) => `| ${r.ac.padEnd(idw)} | ${r.verdict.padEnd(vw)} | ${r.detail} |`)
  ];
}

// plugin/scripts/src/formats/plan-tests.ts
var ID_WIDTH2 = 6;
function testsLines(io, plan2, sections) {
  const steps = plan2.items.filter((i) => stepPhase(i.id) === "red" && inScope(i, { group: "", sections }));
  if (steps.length === 0) return ["no red step is in scope"];
  const done = steps.filter((s) => s.done);
  const listing = projectFiles(io.repoRoot);
  const files = listing === null ? null : new ClassFiles(io, listing);
  const updates = plan2.updates.filter((u) => u.subject && done.some((s) => s.id === u.id));
  const holders = files?.naming([...new Set(updates.map((u) => u.method))]) ?? /* @__PURE__ */ new Map();
  const lines = [];
  for (const step of done) {
    const id = step.id.padEnd(ID_WIDTH2);
    const own2 = files === null || step.testClass === "" ? "" : files.find(step.testClass);
    if (step.testClass === "") lines.push(`${id} (names no test class)`);
    else if (files === null) lines.push(`${id} ${step.testClass}`);
    else lines.push(`${id} ${step.testClass}   ${own2 || "(not in the tree)"}`);
    const listed = /* @__PURE__ */ new Set([own2]);
    for (const u of updates.filter((x) => x.id === step.id)) {
      for (const file of holders.get(u.method) ?? []) {
        if (listed.has(file)) continue;
        listed.add(file);
        lines.push(`${id} ${classOf(file)}   ${file}`);
      }
    }
  }
  for (const step of steps.filter((s) => !s.done)) lines.push(`  (open) ${step.id}`);
  return lines;
}
function classOf(file) {
  return baseName(file).replace(/\.[^.]+$/, "");
}

// plugin/scripts/src/formats/plan-tree-checks.ts
function specLink(lines) {
  const link = lines.map((l) => /^\*\*Spec:\*\*[ \t]*\[[^\]]*\]\(([^)]*)\)/.exec(l)?.[1]).find((l) => l !== void 0);
  return link === void 0 || link === "" ? null : link;
}
function taskSpecOf(linked) {
  return baseName(linked) === "spec.md" ? linked : `${dirOf(linked)}/spec.md`;
}
function specProblems(io, planFile, lines) {
  const link = specLink(lines);
  if (link === null) return [];
  const spec4 = `${dirOf(planFile)}/${link}`;
  if (!isFile(io, spec4)) return [`**Spec:** links ${link}, which does not exist beside the plan`];
  const specFile = taskSpecOf(spec4);
  const open = isFile(io, specFile) ? openDecisions({ name: specFile, lines: readLines(io, specFile) }) : null;
  if (open !== null && open.length === 0) return [];
  return [
    "the spec is not settled - plan only a task whose decisions all have a basis:",
    ...(open ?? []).map((e) => `  ${e.id}	${e.question}`)
  ];
}
function scenarioProblems(io, planFile, lines) {
  const link = specLink(lines);
  if (link === null) return [];
  const spec4 = taskSpecOf(`${dirOf(planFile)}/${link}`);
  if (!isFile(io, spec4)) return [];
  const scenarios = specScenarios(io, spec4);
  if (scenarios.length === 0) return [];
  const unknown = [
    ...scenarioSteps(io, planFile).flatMap((step) => step.scenarios.filter((ac) => !scenarios.includes(ac)).map((ac) => notInSpec(step.id, ac))),
    ...coverageNotes(lines).filter((n) => !scenarios.includes(n.id)).map((n) => notInSpec("a coverage note", n.id))
  ];
  const named = namedInTask(io, dirOf(spec4), planFile);
  const missing = scenarios.filter((ac) => !named.has(ac)).map((ac) => `${ac} is named by no step and held by no coverage note in the task's plans`);
  return [...unknown, ...missing];
}
function updateProblems(io, p) {
  const updates = openUpdates(p);
  if (updates.length === 0) return [];
  const found = findInTree(io.repoRoot, new Set(updates.map((u) => `${u.method}(`)), SKIP_DIRS, SKIP_FILES);
  return updates.filter((u) => !found.has(`${u.method}(`)).map((u) => `${u.id} names '${u.method}()' in an update: bullet, which exists nowhere in the repository`);
}
var SKIP_DIRS = ["build", ".git", ".gradle", "node_modules", "target", "out"];
var SKIP_FILES = ["plan.md", "plan-log.md"];

// plugin/scripts/src/formats/plan.ts
var USAGE5 = `Usage:
  <plugin>/scripts/plan/plan.sh status   [--file <plan>]
  <plugin>/scripts/plan/plan.sh next     [--group <g>] [--section <s>]... [--all] [--file <plan>]
  <plugin>/scripts/plan/plan.sh show     <ID>... [--file <plan>]
  <plugin>/scripts/plan/plan.sh tests    [--section <s>]... [--file <plan>]
  <plugin>/scripts/plan/plan.sh tick     <ID>... [--file <plan>]
  <plugin>/scripts/plan/plan.sh block    <ID> <note> [--file <plan>] [--log <log>]
  <plugin>/scripts/plan/plan.sh validate [--file <plan>] [--log <log>]
  <plugin>/scripts/plan/plan.sh stub     [<path>...] [--marker <token>] [--file <plan>] [--log <log>]
  <plugin>/scripts/plan/plan.sh stubs    [--file <plan>] [--log <log>]
  <plugin>/scripts/plan/plan.sh suite    record --stage <s> --total <n> --skipped <n> --verdict green|red <path>... [--file <plan>]
  <plugin>/scripts/plan/plan.sh suite    check [--file <plan>] [--log <log>]
  <plugin>/scripts/plan/plan.sh snapshot take <name> <path>... [--file <plan>]
  <plugin>/scripts/plan/plan.sh snapshot changed <name> [<path>...] [--patch] [--file <plan>]
  <plugin>/scripts/plan/plan.sh snapshot drop [--file <plan>]
  <plugin>/scripts/plan/plan.sh task     [<task directory> | <plan>]
  <plugin>/scripts/plan/plan.sh acceptance [<task directory> | <plan>]

Commands:
  status    Done/total per group, and the IDs still open.
  next      Items whose "after:" dependencies are all ticked, longest remaining chain first. A line
            marked (chain) is an item that waits only on listed items of its own section: one agent
            may take it together with them, in that order.
            --all also lists the items that are still waiting, and on what.
            --group and --section confine it to part of the plan, matched case-insensitively on any
            part of the heading. A run covering one phase must pass --group, or the phase after it
            becomes eligible the moment this one is finished. --section may be repeated.
  show      One item: its header and everything indented under it. Several IDs print in order,
            separated by a blank line.
  tests     The test classes of every ticked red step, and the files they live in: ID, class, file.
            The step's own class, then each other file holding the test method an update: bullet
            updates. An open red step is listed as (open) and its classes left out. --section narrows it.
  tick      Mark the items done. Several IDs are one batch: all are resolved before any is written,
            so a name nothing defines ticks none of them.
  block     Leave the item open and record the reason as the next RL entry of the plan log's Run Log.
  validate  A missing or older **Format:** line, a missing Affected Modules or Spec line, a spec
            that is missing or not settled, a spec scenario no step and no coverage note of the task's
            plans names, a step or a note naming a scenario the spec lacks, sections, groups and step
            sections missing, unknown or out of order, an item under another type's section, a red step
            with no green pair or the reverse, a green after: naming a non-green item, duplicate IDs,
            items with no ID, dependencies on IDs nothing defines, cycles, placeholder given/when/then
            values, a red step whose covers: is missing or not backticked, a mocks: that is prose,
            update: bullets naming a test method that is nowhere in the tree, a finding or a blockers
            section left in the plan, a missing plan log, findings in it missing a Resolution: or an
            unapplied mechanical Action:, and a Suite Runs entry with a bad shape, count or verdict.
  stub      Record the files stabilization stubbed, as the log's Stubs section. The first call writes
            the section with the marker an intent comment starts with (--marker, default
            "stub-intent:"); later calls append. No path records an empty section. Paths are
            recorded relative to the repository root.
  stubs     Every recorded file still carrying the marker, file:line each. Exit 1 while any does.
            tick refuses a green item whose target class's recorded file still carries it.
  suite     record: append a full suite run to the log's Suite Runs section - the stage, the figures,
            the verdict, and a hash of the tree under the paths given. check: rehash the paths of the
            last entry of each path list, a later one standing for those it overlaps; exit 0 and
            print the figures when every tree is unchanged, exit 1 when one moved. No commit is made:
            the hash is git write-tree over a throwaway index. The plan log's directory is never
            hashed. A path git ignores, or one holding a comma, is refused.
  snapshot  take: record the tree under the paths in the log's Snapshots section under a name, and keep
            it with a ref so git never prunes it. A name already taken in the same repository is kept
            as it is while git holds its tree. changed: every file under the paths that differs from
            the named snapshot, untracked files included - added, modified, deleted or renamed;
            --patch prints the difference itself. A rename is one change whichever of its two paths
            is asked for. Exit 1 when no snapshot answers. drop: remove the refs of every snapshot
            the log names. Each path's repository is found from the path, so modules may be
            repositories of their own. Paths are hashed and refused as suite record's are.
  task      Every plan the task holds, its done/total, and whether all of them are finished.
            Takes the task directory, or nothing when only one task is in flight. A plan works
            too, for a caller that has one and not the directory. Exit 0 means nothing is open
            anywhere in the task.
  acceptance
            Every AC scenario the task's spec.md numbers, against the plans: the ticked red and
            performance steps naming it, each step's test class, and the file in the tree that
            class lives in - or a coverage note holding it. Exit 0 means every scenario is
            covered or held. A report, not a gate: what to do with a scenario nothing covers is
            the caller's.

--file defaults to the single plan in flight under docs/. A task owns a directory holding the spec,
its design artifacts and log, and one plan per module it touches: plan.md for a single-module task,
<module>/plan.md for each module of a multi-module one. Each plan's plan-log.md sits beside it;
--log names another. Archived plans under docs/implemented/ are addressed by passing --file
explicitly.

A multi-module task therefore has several plans in flight, and every command names the one it
addresses - the ambiguity is reported, never guessed.

Exit codes: 0 done - 1 nothing matched, validate found problems, or task found something open -
2 bad usage - 3 acceptance could not look for a test class, outside a git repository - 70 an internal error.`;
var VALUE_FLAGS = Object.fromEntries(
  ["--file", "--log", "--group", "--section", "--marker", "--stage", "--total", "--skipped", "--verdict"].map((flag) => [flag, "value"])
);
var plan = {
  /** Runs one command line. Returns the exit code; a usage error or a refusal is thrown as Exit. */
  run(io, argv) {
    const command = argv[0] ?? "";
    const asked = usageAsked(io, command, USAGE5);
    if (asked !== null) return asked;
    const o = readOptions(io, command, argv.slice(1));
    if (o === null) {
      io.out(USAGE5);
      return 0;
    }
    switch (command) {
      case "status":
        return status3(io, o);
      case "next":
        return next(io, o);
      case "validate":
        return validate2(io, o);
      case "show":
        return show3(io, o);
      case "tests":
        return tests(io, o);
      case "tick":
        return tick2(io, o);
      case "block":
        return block2(io, o);
      case "stub":
        return stub(io, o);
      case "stubs":
        return stubs(io, o);
      case "suite":
        return suite(io, o);
      case "snapshot":
        return snapshot(io, o);
      case "task":
        return task2(io, o.file);
      case "acceptance":
        return acceptance(io, o.file);
      default:
        die(`unknown command '${command}' (try --help)`);
    }
  }
};
function readOptions(io, command, argv) {
  const o = {
    command,
    file: "",
    log: "",
    group: "",
    sections: [],
    all: false,
    patch: false,
    marker: "",
    stage: "",
    total: "",
    skipped: "",
    verdict: "",
    args: []
  };
  const read = takeFlags(argv, VALUE_FLAGS, (flag, value) => setFlag(io, o, flag, value), (a) => {
    if (a === "--all") o.all = true;
    else if (a === "--patch") o.patch = true;
    else if (a.endsWith(".md") || a.includes("/")) takePath(o, a);
    else o.args.push(a);
  });
  return read ? o : null;
}
function setFlag(io, o, flag, value) {
  switch (flag) {
    case "--file":
      o.file = slashed(value);
      break;
    case "--log":
      o.log = logFile(io, value);
      break;
    case "--group":
      o.group = value;
      break;
    // A section name holding a comma is two names.
    case "--section":
      o.sections.push(...value.split(",").filter((s) => s !== ""));
      break;
    case "--marker":
      o.marker = value;
      break;
    case "--stage":
      o.stage = value;
      break;
    case "--total":
      o.total = value;
      break;
    case "--skipped":
      o.skipped = value;
      break;
    case "--verdict":
      o.verdict = value;
      break;
  }
}
function takePath(o, path) {
  const sourcePaths = o.command === "stub" || o.command === "suite" || o.command === "snapshot";
  if (o.command === "block" && o.args.length < 2 || sourcePaths && !isPlanFile(path)) {
    o.args.push(path);
    return;
  }
  if (o.file) die(`plan file given twice: ${o.file} and ${path}`);
  o.file = slashed(path);
}
function isPlanFile(path) {
  return baseName(slashed(path)) === "plan.md" && /(^|\/)docs\/[^/]+\//.test(slashed(path));
}
function resolvePlan(io, o) {
  if (o.file) {
    if (!isFile(io, o.file)) die(`no such plan file: ${o.file}`);
    return o.file;
  }
  return oneInFlight(io, {
    file: "plan.md",
    // Depth 3 finds a per-module plan at <n>-<task>/<module>/plan.md beside a single-module <n>-<task>/plan.md.
    depth: 3,
    noun: "plan",
    none: `no <n>-<task>/plan.md or <n>-<task>/<module>/plan.md in ${io.repoRoot}/docs - pass --file <plan>`,
    several: (count2, noun) => `docs/ holds ${count2} ${noun}s in flight - pass --file <plan>:`,
    item: (plan2) => `  ${fromRoot(io, plan2)}`
  });
}
function logOf(o, planFile) {
  return o.log || `${dirOf(planFile)}/plan-log.md`;
}
function readPlan(io, planFile, log) {
  const logSource = isFile(io, log) ? { name: log, lines: readLines(io, log) } : null;
  return parsePlan({ name: planFile, lines: readLines(io, planFile) }, logSource);
}
function readWhole(io, planFile, log) {
  const p = readPlan(io, planFile, log);
  if (p.unclosed.length) {
    for (const u of p.unclosed) io.err(fenceProblem(u));
    die(`${fromRoot(io, planFile)} read as far as an unclosed fenced block - nothing below it counted`, 1);
  }
  return p;
}
function requireLog(io, log) {
  if (!isFile(io, log)) die(`no plan log at ${fromRoot(io, log)} - plan-task writes it beside the file`);
}
function status3(io, o) {
  const planFile = resolvePlan(io, o);
  for (const line2 of statusLines(readWhole(io, planFile, logOf(o, planFile)))) io.out(line2);
  return 0;
}
function next(io, o) {
  const planFile = resolvePlan(io, o);
  const p = readWhole(io, planFile, logOf(o, planFile));
  const scope = { group: o.group, sections: o.sections };
  const problem = scopeProblem(p, scope);
  if (problem) die(problem);
  for (const line2 of nextLines(p, scope, o.all)) io.out(line2);
  return 0;
}
function show3(io, o) {
  if (o.args.length === 0) die("show needs at least one item ID");
  const planFile = resolvePlan(io, o);
  const p = readWhole(io, planFile, logOf(o, planFile));
  printBlocks(
    io,
    readLines(io, planFile),
    o.args,
    (id) => p.byId.get(id) ?? die(`no item ${id} in ${fromRoot(io, planFile)}`, 1)
  );
  return 0;
}
function tests(io, o) {
  if (o.group !== "") die("tests lists red steps only - narrow it with --section");
  const planFile = resolvePlan(io, o);
  const p = readWhole(io, planFile, logOf(o, planFile));
  for (const line2 of testsLines(io, p, o.sections)) io.out(line2);
  return 0;
}
function tick2(io, o) {
  if (o.args.length === 0) die("tick needs at least one item ID");
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  const p = readWhole(io, planFile, log);
  const raw2 = readRawLines(io, planFile);
  const targets = tickTargets(o.args, p, raw2, () => fromRoot(io, planFile));
  if (isFile(io, log)) refuseStubbedGreens(io, log, targets);
  const fresh = targets.filter((t) => !t.already).map((t) => t.n + 1);
  const written = fresh.length ? tickBoxes(io, planFile, fresh) : raw2;
  for (const { id, n, already } of targets) io.out(already ? `already ticked: ${id}` : clean(written[n] ?? ""));
  return 0;
}
function tickTargets(ids, p, raw2, planName2) {
  const seen = /* @__PURE__ */ new Set();
  return ids.map((id) => {
    const item = p.byId.get(id);
    const line2 = item && raw2[item.start - 1];
    if (!item || line2 === void 0) die(`no item ${id} in ${planName2()}`, 1);
    const n = item.start - 1;
    const already = seen.has(n) || /^- \[[xX]\]/.test(line2);
    seen.add(n);
    return { id, n, target: item.stubTarget, already };
  });
}
var GREEN_LIKE_ID = /^G[A-Z].*[0-9]/;
function refuseStubbedGreens(io, log, items) {
  let refused = false;
  for (const { id, target } of items) {
    if (!GREEN_LIKE_ID.test(id)) continue;
    if (target === "") continue;
    const left = stubsLeft(io, readLines(io, log), target);
    if (left.length === 0) continue;
    io.err(`${id}: \`${target}\` still carries the stub marker:`);
    for (const l of left) io.err(`  ${l}`);
    refused = true;
  }
  if (refused) die("nothing ticked - implement the stub or remove its marker first", 1);
}
function block2(io, o) {
  const [id, note] = o.args;
  if (!id || !note) die("block needs an item ID and a note");
  if (o.args.length > 2) die("block takes one ID and one note - quote the note");
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  const p = readWhole(io, planFile, log);
  if (!p.byId.has(id)) die(`no item ${id} in ${fromRoot(io, planFile)}`, 1);
  requireLog(io, log);
  const label = appendRunLogEntry(io, log, id, note, p.lastEntry);
  io.out(`${id} left open; recorded as ${label} in ${fromRoot(io, log)}`);
  return 0;
}
function validate2(io, o) {
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  const hasLog = isFile(io, log);
  const p = readPlan(io, planFile, log);
  let problems = 0;
  const report2 = (lines2) => {
    for (const line2 of lines2) io.out(line2);
    problems += lines2.length;
  };
  report2(planProblems(p));
  report2(hasLog ? suiteProblems(io, log) : [`no plan log at ${fromRoot(io, log)} - the review findings and the run log live there`]);
  const lines = readLines(io, planFile);
  const format = formatLineProblem(fromRoot(io, planFile), lines);
  report2(format ? [format] : []);
  report2(specProblems(io, planFile, lines));
  report2(scenarioProblems(io, planFile, lines));
  report2(updateProblems(io, p));
  if (problems > 0) return 1;
  io.out(`${fromRoot(io, planFile)}: ${p.items.length} items, ${p.entries.length} run-log entries, no problems`);
  return 0;
}
function stub(io, o) {
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  readWhole(io, planFile, log);
  requireLog(io, log);
  return recordStubs(io, log, o.args, o.marker);
}
function stubs(io, o) {
  const planFile = resolvePlan(io, o);
  return checkStubs(io, logOf(o, planFile));
}
function suite(io, o) {
  const sub = o.args[0] ?? "";
  if (sub !== "record" && sub !== "check") die("suite takes record or check");
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  requireLog(io, log);
  if (sub === "check") return suiteCheck(io, log);
  const { stage, total, skipped, verdict } = o;
  return suiteRecord(io, log, suiteRun({ stage, total, skipped, verdict, paths: o.args.slice(1) }));
}
function snapshot(io, o) {
  const [sub = "", name = "", ...paths2] = o.args;
  if (sub !== "take" && sub !== "changed" && sub !== "drop") die("snapshot takes take, changed or drop");
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  requireLog(io, log);
  if (sub === "drop") return snapshotDrop(io, log);
  if (!name) die(`snapshot ${sub} needs a name`);
  return sub === "take" ? snapshotTake(io, log, name, paths2) : snapshotChanged(io, log, name, paths2, o.patch);
}

// plugin/scripts/src/formats/rework-moved.ts
function parseFrom(value) {
  const [, path, first, last] = new RegExp(`^(.*?) *${SEP} *([0-9]+)-([0-9]+) *$`).exec(value) ?? [];
  return path === void 0 ? null : { path: bare(path), first: Number(first), last: Number(last) };
}
function rangeProblem(r) {
  if (r.first < 1) return `starts at line ${r.first} - lines count from 1`;
  if (r.first > r.last) return "ends before it starts";
  return null;
}
function baselineCommit(s) {
  const rel = below(s.io.repoRoot, absolutePath(s.io, s.file));
  if (!rel) die(`${s.file} is outside the repository`, 3);
  let top = s.file;
  if (baseName(top) !== "rework.md") {
    let dir = dirOf(rel);
    while (dir !== "." && !isFile(s.io, `${s.io.repoRoot}/${dir}/rework.md`)) dir = dirOf(dir);
    top = dir === "." ? `${s.io.repoRoot}/rework.md` : `${s.io.repoRoot}/${dir}/rework.md`;
  }
  if (!isFile(s.io, top)) die(`no rework.md above ${s.file} to read the Baseline from`, 3);
  const line2 = readLines(s.io, top).find((l) => l.startsWith("**Baseline:**"));
  const commit2 = line2 ? /\b[0-9a-f]{6,40}\b/.exec(line2.slice("**Baseline:**".length).replace(/`/g, ""))?.[0] : void 0;
  if (!commit2) die("rework.md names no **Baseline:** commit", 3);
  return commit2;
}
function moved(s, args) {
  const [id] = args;
  if (id === void 0 || args.length !== 1) die("moved takes one step ID");
  const step = s.parsed().byId.get(id);
  if (!step) die(`no such step: ${id}`, 1);
  if (step.kind !== "copy") die(`${id} is not a copy step`, 1);
  const fromFields = step.fields.filter((f) => f.name === "from");
  if (fromFields.length === 0) die(`${id} names no from: line`, 1);
  const ranges = fromFields.map((f) => parseFrom(f.value) ?? die(`${id}: from: ${f.value} names no line range`, 1));
  for (const r of ranges) {
    const problem = rangeProblem(r);
    if (problem) die(`${id}'s "from:" range ${problem}`, 1);
  }
  const commit2 = baselineCommit(s);
  const files = field(step, "files")?.items.map(bare) ?? [];
  if (files.length === 0) die(`${id} names no files`, 1);
  const norm = (l) => l.replace(/^[ \t\r]+|[ \t\r]+$/g, "");
  const have = [];
  for (const f of files) {
    const path = `${s.io.repoRoot}/${f}`;
    if (!exists(s.io, path)) die(`no such file: ${f}`, 3);
    for (const l of readRawLines(s.io, path)) {
      const line2 = norm(clean(l));
      if (line2 !== "") have.push(line2);
    }
  }
  let ok = true;
  for (const r of ranges) {
    const source = gitShow(s.io.repoRoot, commit2, r.path);
    if (source === null) die(`${r.path} is not in the Baseline commit ${commit2}`, 3);
    const text = source.replace(/\n+$/, "");
    const m = matchRange(text === "" ? [] : text.split("\n"), r, have);
    printRange(s.io, id, r, m);
    if (!m.found) ok = false;
  }
  return ok ? 0 : 1;
}
function matchRange(lines, range, have) {
  let at = -1;
  let total = 0;
  const missing = [];
  for (const [i, text] of lines.slice(range.first - 1, range.last).entries()) {
    const n = range.first + i;
    const line2 = trim(clean(text));
    if (line2 === "") continue;
    total++;
    const k = have.indexOf(line2, at + 1);
    if (k >= 0) at = k;
    else missing.push({ n, line: line2 });
  }
  const pastEnd = range.last > lines.length ? lines.length : null;
  return { total, missing, pastEnd, found: pastEnd === null && missing.length === 0 };
}
function printRange(io, id, r, m) {
  for (const { n, line: line2 } of m.missing) io.out(`  ${r.path}:${n}: ${line2}`);
  if (m.pastEnd !== null) {
    io.out(`${id}: ${r.path} has ${m.pastEnd} lines at the Baseline, and the range ends at ${r.last}`);
  } else if (m.missing.length) {
    io.out(`${id}: ${m.missing.length} of ${m.total} lines not found in order`);
  } else {
    io.out(`${id}: all ${m.total} lines of ${r.path} ${r.first}-${r.last} found in order`);
  }
}

// plugin/scripts/src/formats/rework-next.ts
var ID2 = /WK[0-9]+/g;
function needs(step) {
  return step.fields.filter((f) => f.name === "needs").flatMap((f) => localRefs(f.value, ID2));
}
function paths(step) {
  return step.fields.filter((f) => f.name === "files" || f.name === "test-files").flatMap((f) => [f.value, ...f.items]).filter((v) => v !== "").map(bare);
}
function waveOf(step, stubs2) {
  if (step.kind === "stabilize" && stubs2.has(step.id)) return "stubs";
  if (step.kind === "tests") return "tests";
  if (step.kind === "copy") return "copies";
  return "alone";
}
function waveFrom(ready, stubs2) {
  const [first] = ready;
  if (first === void 0) return { wave: "alone", spawn: [], held: [] };
  const wave = waveOf(first, stubs2);
  if (wave === "alone") return { wave, spawn: [first], held: [] };
  const spawn = [];
  const held = [];
  const owner2 = /* @__PURE__ */ new Map();
  for (const st of ready) {
    if (waveOf(st, stubs2) !== wave) {
      if (wave === "tests") break;
      continue;
    }
    const shared = paths(st).find((p) => owner2.has(p));
    if (shared !== void 0) {
      held.push(`  (next wave) ${st.id} shares ${shared} with ${owner2.get(shared)}`);
      continue;
    }
    for (const p of paths(st)) owner2.set(p, st.id);
    spawn.push(st);
  }
  return { wave, spawn, held };
}
function next2(s, args) {
  if (args.length) die(`next takes no IDs: ${args.join(" ")}`);
  const { steps, byId } = s.parsed();
  const stubs2 = new Set(steps.filter((st) => st.kind === "copy").flatMap(needs));
  const open = steps.filter((st) => !st.ticked && !st.abandoned);
  if (open.length === 0) {
    s.io.out("every step is ticked or abandoned");
    return 0;
  }
  const blockers = (st) => needs(st).filter((id) => !byId.get(id)?.ticked);
  const ready = open.filter((st) => blockers(st).length === 0);
  const lines = readLines(s.io, s.file);
  const header = (st) => (lines[st.start - 1] ?? "").replace(/^- \[[ xX]\] /, "");
  if (ready.length === 0) {
    s.io.out("nothing eligible - every open step waits on another");
  } else {
    const { wave, spawn, held } = waveFrom(ready, stubs2);
    s.io.out(`wave: ${wave}`);
    for (const st of spawn) s.io.out(header(st));
    for (const line2 of held) s.io.out(line2);
  }
  for (const st of open) {
    const on = blockers(st);
    if (on.length === 0) continue;
    const named = on.map((id) => byId.get(id)?.abandoned ? `${id} (abandoned)` : id);
    s.io.out(`  (waiting) ${st.id} after ${named.join(", ")}`);
  }
  return 0;
}

// plugin/scripts/src/formats/rework.ts
var TIERS = ["mechanical", "executing", "deciding"];
var ID_PREFIXES5 = ["WK"];
var spec2 = {
  idPrefix: ID_PREFIXES5[0],
  kinds: ["inline", "extract", "tests", "pin", "stabilize", "copy", "switch"],
  takes: {
    files: ["inline", "extract", "pin", "stabilize", "copy", "switch"],
    "test-files": "*",
    runs: "*",
    frozen: ["extract", "switch"],
    cover: ["extract", "copy"],
    from: ["copy"],
    survives: ["tests"],
    measures: ["tests"],
    proves: ["pin"],
    disables: ["stabilize"],
    needs: "*",
    docs: "*",
    model: "*",
    checkpoint: "*"
  },
  // A pin owes "files:" or "test-files:", either one: checked in checkStep.
  requires: {
    inline: ["files", "runs"],
    extract: ["files", "test-files", "frozen", "cover"],
    tests: ["test-files", "survives"],
    pin: ["proves"],
    stabilize: ["files"],
    copy: ["files", "from", "cover", "needs"],
    switch: ["files", "frozen", "needs"]
  },
  listsBelow: ["files", "test-files"],
  referenceFields: ["needs", "disables"],
  checkField(step, f, report2) {
    if (f.name === "survives" && !f.value.includes(SEP)) {
      report2(`${step.id}'s "survives:" names no tier - put what it runs against after a ${SEP}`);
    }
    if (f.name === "from" && f.value !== "") {
      const range = parseFrom(f.value);
      const problem = range && rangeProblem(range);
      if (!range) {
        report2(`${step.id}'s "from:" names no line range - write \`<path>\` ${SEP} <first>-<last>`);
      } else if (problem) {
        report2(`${step.id}'s "from:" range ${problem}`);
      }
    }
    if (f.name === "model" && f.value !== "" && !TIERS.includes(f.value)) {
      report2(`${step.id}'s "model:" is not one of mechanical, executing, deciding`);
    }
    if (f.name === "needs") {
      for (const path of crossFilePaths(f.value)) {
        if (path !== "shared/steps.md" && !path.endsWith("/shared/steps.md")) {
          report2(`${step.id}'s "needs:" names ${path} - only shared/steps.md may be needed`);
        }
      }
    }
  },
  checkStep(step, report2) {
    const cover = field(step, "cover");
    if (step.kind === "copy" && cover && cover.value !== "none" && !field(step, "test-files")) {
      report2(`${step.id} is a copy step with a cover and owes "test-files:"`);
    }
    if (step.kind === "pin" && !field(step, "files") && !field(step, "test-files")) {
      report2(`${step.id} is a pin step and owes "files:" or "test-files:"`);
    }
  },
  // A copy reads its source as the Baseline wrote it: no step before the copy may edit that file, and the copy
  // cannot fill its own source.
  checkSteps(steps, report2) {
    steps.forEach((step, i) => {
      for (const src of froms(step).map((r) => r.path)) {
        if (edits(step).includes(src)) {
          report2(step.start, `${step.id} copies from ${src} into the same file - a copy fills a new class`);
        }
        for (const earlier of steps.slice(0, i)) {
          if (edits(earlier).includes(src)) {
            report2(earlier.start, `${earlier.id} edits ${src}, which ${step.id} copies from - edit it after the copy`);
          }
        }
      }
    });
  }
};
function froms(step) {
  return step.fields.filter((f) => f.name === "from").map((f) => parseFrom(f.value)).filter((r) => r !== null);
}
function edits(step) {
  return step.fields.filter((f) => f.name === "files").flatMap((f) => [f.value, ...f.items]).filter((v) => v !== "").map(bare);
}
var USAGE6 = `Usage:
  <plugin>/scripts/rework/rework.sh status   [--file <rework>] [--log <log>]
  <plugin>/scripts/rework/rework.sh next     [--file <rework>] [--log <log>]
  <plugin>/scripts/rework/rework.sh show     <ID>... [--file <rework>] [--log <log>]
  <plugin>/scripts/rework/rework.sh tick     <ID>... [--file <rework>] [--log <log>]
  <plugin>/scripts/rework/rework.sh block    <ID> <note> [--file <rework>] [--log <log>]
  <plugin>/scripts/rework/rework.sh validate [--file <rework> | <rework directory>] [--log <log>]
  <plugin>/scripts/rework/rework.sh moved    <ID> [--file <rework>]

Commands:
  status    Done/total, the IDs still open, and the IDs abandoned.
  next      What to spawn now. The first open step whose "needs:" are all ticked picks the wave:
            stubs (a stabilize a copy needs), tests, or copies list every such step of that wave;
            any other kind is listed alone, as "wave: alone". A tests wave stops at the next ready
            step of another kind. A step sharing a path with an earlier one in the wave is held
            back, as "(next wave)". Then each open step still waiting, and on what. A "needs:" in
            another file counts as met.
  show      One step: its header and everything indented under it. Several IDs print in order,
            separated by a blank line.
  tick      Mark the steps done. Several IDs are one batch: all are resolved before any is written,
            so a name nothing defines ticks none of them.
  block     Leave the step open and record the note as the next RL entry of the log's Run Log.
  validate  Duplicate or missing IDs, an unrecognized kind, a line the kind does not take, a line
            the kind owes and does not carry, a placeholder value, a "survives:" naming no tier,
            "needs:"/"disables:" pointing at a step nothing defines, an unanswered Open Question, a
            fenced block that never closes, a missing log, a Run Log or an Attempts section or an RL
            or AT entry in the steps file, and an RL entry outside the log's Run Log or numbered below
            the one before it.
  moved     For a copy step: whether every line its "from:" names, at rework.md's Baseline commit,
            appears in order in its "files:" as they stand. Indentation and blank lines are ignored.
            Prints each line that does not.

--file defaults to the single rework.md in flight under docs/. A <module>/steps.md, and an
archived rework under docs/implemented/, are addressed by passing --file explicitly, or by a path
given positionally on any subcommand. Each file's log
sits beside it as <file-stem>-log.md - rework-log.md, steps-log.md; --log names another. validate
given the rework's directory validates rework.md and every steps file under it, each with its log,
in one call; a step named with its file ("shared/steps.md \xB7 WK01") is not resolved across files.

Exit codes: 0 done - 1 nothing matched or validate found problems - 2 bad usage - 3 moved could not check -
70 an internal error.`;
var rework = {
  noun: "rework",
  mainFile: "rework.md",
  dirFiles: ["rework.md", "steps.md"],
  usage: USAGE6,
  spec: spec2,
  extra: { moved, next: next2 }
};

// plugin/scripts/src/formats/upgrade.ts
var ID_PREFIXES6 = ["UP"];
var spec3 = {
  idPrefix: ID_PREFIXES6[0],
  kinds: ["bump", "migrate"],
  takes: {
    files: "*",
    "test-files": ["migrate"],
    guide: "*",
    change: ["migrate"],
    needs: "*",
    docs: "*"
  },
  requires: {
    bump: ["files", "guide"],
    migrate: ["files", "guide", "change"]
  },
  listsBelow: ["files", "test-files"],
  referenceFields: ["needs"],
  attempts: {
    noPhase: `put the step ID after the ${SEP}`,
    freePhases: [],
    unknownPhase: "which no step defines"
  },
  entryLabels: ["Kept because", "Would unblock", "Resolved"],
  entryMayBeEmpty: ["Resolved"],
  logHeadings: [{ pattern: /^#+[ \t]+[Kk]ept [Bb]ack/, name: "'## Kept back'", owns: "the run log" }],
  // A change names one guide item and the place it lands, separated by the middot.
  checkField(step, f, report2) {
    if (f.name === "change" && !f.value.includes(SEP)) {
      report2(`${step.id}'s "change:" names no place - put where it lands after a ${SEP}`);
    }
  },
  checkEntry(entry, report2) {
    if (!/^[Kk]ept back/.test(entry.note)) return;
    for (const name of ["Kept because", "Would unblock"]) {
      if (!entry.labels.includes(name)) report2(`RL${pad2(entry.number)} is kept back and owes "${name}:"`);
    }
  }
};
var USAGE7 = `Usage:
  <plugin>/scripts/upgrade/upgrade.sh status   [--file <steps>]
  <plugin>/scripts/upgrade/upgrade.sh show     <ID>... [--file <steps>]
  <plugin>/scripts/upgrade/upgrade.sh tick     <ID>... [--file <steps>]
  <plugin>/scripts/upgrade/upgrade.sh block    <ID> <note> [--file <steps>] [--log <log>]
  <plugin>/scripts/upgrade/upgrade.sh validate [--file <steps> | <upgrade directory>] [--log <log>]

Commands:
  status    Done/total, the IDs still open, and the IDs abandoned.
  show      One step: its header and everything indented under it. Several IDs print in order,
            separated by a blank line.
  tick      Mark the steps done. Several IDs are one batch: all are resolved before any is written,
            so a name nothing defines ticks none of them. One already ticked is reported and left.
  block     Leave the step open and record the note as the next RL entry of the log's Run Log.
  validate  Duplicate or missing IDs, an unrecognized kind, a line the kind does not take, a line
            the kind owes and does not carry, a placeholder value, a "change:" naming no place,
            "needs:" pointing at a step nothing defines, an unanswered Open Question, a missing log,
            an attempts or run-log section left in the steps file, an attempt missing a line or its
            evidence or filed under no step, an RL entry outside the log's Run Log or numbered below
            the one before it, and a kept-back entry missing what kept it or what would unblock it.

--file defaults to the single upgrade.md in flight under docs/. A <module>/steps.md, and an
archived upgrade under docs/implemented/, are addressed by passing --file explicitly, or the path
bare on any subcommand. Each file's
log sits beside it as <file-stem>-log.md - upgrade-log.md, steps-log.md; --log names another.
validate given the upgrade's directory validates upgrade.md and every steps file under it, each
with its own log, in one call; a step named with its file ("shared/steps.md \xB7 UP01") is not
resolved across files.

Exit codes: 0 done - 1 nothing matched or validate found problems - 2 bad usage - 70 an internal error.`;
var upgrade = {
  noun: "upgrade",
  mainFile: "upgrade.md",
  dirFiles: ["upgrade.md", "steps.md"],
  usage: USAGE7,
  spec: spec3,
  writer: "upgrade-deps",
  logHolds: "the attempts and the run log live there"
};

// plugin/scripts/src/hooks/run.ts
import { readFileSync as readFileSync12 } from "node:fs";

// plugin/scripts/src/hooks/agent-cost.ts
import { appendFileSync, mkdirSync as mkdirSync4 } from "node:fs";

// plugin/scripts/src/hooks/agent-brief.ts
var SHOW = {
  "implement-plan": (ids, file) => ["plan", "show", ...ids, file],
  "fix-bug": (ids, file) => ["fix", "show", ...ids, "--file", file],
  rework: (ids, file) => ["rework", "show", ...ids, "--file", file],
  "upgrade-deps": (ids, file) => ["upgrade", "show", ...ids, "--file", file]
};
function briefChars(run2, env) {
  const a = run2.header;
  if (!a.workflow || a.items === "" || a.items === "none" || !isFileAt(`${run2.root}/${a.workFile}`)) return 0;
  const show4 = own(SHOW, a.workflow);
  if (!show4) return 0;
  const ids = a.items.split(/[ \t\n]+/).filter((w) => w !== "");
  const shown = env.script(show4(ids, `${run2.root}/${a.workFile}`), run2.root);
  if (shown.code !== 0) return 0;
  return chars(shown.out.join("\n").replace(/\n+$/, ""));
}
function chars(s) {
  return Array.from(s).length;
}

// plugin/scripts/src/hooks/agent-cost-line.ts
function costLine(run2, usage, brief, offset, warn) {
  const activity = run2.host.activity(run2.rows, run2.id, usage, warn);
  const seconds = span(usage.started, usage.ended);
  const line2 = {
    id: run2.id,
    ...run2.parent !== "" ? { parent: run2.parent } : {},
    started: usage.started,
    ended: usage.ended,
    session: run2.session,
    agent: run2.agent,
    model: usage.model || run2.metaModel,
    turns: usage.turns,
    tokens: {
      input: usage.input,
      output: usage.output,
      cache_read: usage.cacheRead,
      cache_create_5m: usage.cacheCreate5m,
      cache_create_1h: usage.cacheCreate1h
    },
    peak_ctx: usage.peakCtx,
    seconds,
    active: active(seconds, usage.idle),
    idle: usage.idle,
    activity,
    offset,
    ...run2.plan !== "" ? { plan: run2.plan } : {},
    ...usage.usd !== null ? { usd: usage.usd } : {},
    ...usage.window !== null ? { window: usage.window } : {}
  };
  const a = run2.header;
  if (a.workflow !== "") {
    line2.assignment = {
      workflow: a.workflow,
      work_file: a.workFile,
      items: a.items === "none" || a.items === "" ? [] : a.items.split(" "),
      basis: a.basis,
      prompt_chars: chars(run2.prompt),
      brief_chars: brief,
      prompt_preview: firstChars(run2.prompt, 1e3).replace(/\n+$/, ""),
      ...a.reason !== "" ? { reason: firstChars(a.reason, 300) } : {}
    };
  }
  return line2;
}

// plugin/scripts/src/hooks/agent-run.ts
import { readdirSync as readdirSync3 } from "node:fs";

// plugin/scripts/src/hooks/assignment-header.ts
var FIXED_LINES = 4;
function formatHeader(h) {
  const lines = [`Workflow: ${h.workflow}`, `Work file: ${h.workFile}`, `Assigned items: ${h.items}`, `Assignment basis: ${h.basis}`];
  if (h.reason) lines.push(`Reason: ${h.reason}`);
  return lines.join("\n");
}
function parseHeader(prompt) {
  const lines = prompt.split("\n");
  const after = (label) => lines.find((l) => l.startsWith(label))?.slice(label.length) ?? "";
  const reason2 = lines[FIXED_LINES] ?? "";
  return {
    workflow: after("Workflow: "),
    workFile: slashed(after("Work file: ")),
    items: after("Assigned items: "),
    basis: after("Assignment basis: "),
    reason: reason2.startsWith("Reason: ") ? reason2.slice("Reason: ".length) : ""
  };
}

// plugin/scripts/src/hooks/agent-host.ts
import { readFileSync as readFileSync8 } from "node:fs";

// plugin/scripts/src/hooks/hook.ts
function raw(v) {
  return str(v).replace(/\n+$/, "");
}
function decision(permission, reason2) {
  return toJson({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: permission,
      permissionDecisionReason: reason2
    }
  });
}
function allow(updatedInput) {
  return toJson({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput }
  });
}
var SPACE = "[ \\t\\n\\v\\f\\r]";
var GIT_RUN = "git -c alias.run-script='!bash' run-script ";
function copilotHome(env) {
  return env.vars.COPILOT_HOME || `${env.vars.HOME ?? ""}/.copilot`;
}
function docsPaths(text, files) {
  const re = new RegExp(`(^|[^A-Za-z0-9_])docs/[0-9]+-[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*/(${files})\\.md`, "gm");
  return [...slashed(text).matchAll(re)].map((m) => m[0].slice(m[0].lastIndexOf("docs/")));
}
function firstTask(text) {
  const m = /(^|[^A-Za-z0-9_])docs\/[0-9]+-[A-Za-z0-9._-]+/m.exec(slashed(text));
  return m ? m[0].slice(m[0].lastIndexOf("docs/")) : "";
}
var WORK_FILES = "plan|fix|steps|rework|upgrade|bug";
function toolInput(input) {
  return isObject(input.tool_input) ? input.tool_input : {};
}
function trimmed(s) {
  return s.replace(/^[ \t\n]+|[ \t\n]+$/g, "");
}

// plugin/scripts/src/hooks/agent-host.ts
var claudeCode = {
  transcript: (agentTranscript) => agentTranscript,
  parent(_input, transcript, id) {
    const meta = parseJson(readOr(`${dirOf(transcript)}/agent-${id}.meta.json`));
    return { parent: payloadText(field2(meta, "parentAgentId")), metaModel: payloadText(field2(meta, "model")) };
  },
  prompt: (rows) => agentPrompt(rows),
  usage: (rows) => agentUsage(rows),
  activity(rows, id, usage, warn) {
    if (usage.started === "" || usage.ended === "") return [];
    const read = eventsOrNone(() => transcriptEvents(rows, id, usage.started, usage.ended));
    if (read.why !== null) warn(`wrote the cost line without activity: agent ${id}: ${read.why}`);
    return read.events;
  }
};
var copilot = {
  transcript: (_agentTranscript, sessionLog) => sessionLog,
  parent(input, _transcript, _id, session) {
    const p = trimmed(payloadText(input.parent_agent_id));
    return { parent: p !== session ? p : "", metaModel: "" };
  },
  prompt: (rows, id) => copilotPrompt(rows, id),
  usage(rows, id) {
    const usage = copilotUsage(rows, id);
    return usage.turns === 0 ? null : usage;
  },
  activity: () => []
};
function detectHost(agentTranscript, sessionLog) {
  return !isFileAt(agentTranscript) && isFileAt(sessionLog) && isCopilotFile(sessionLog) ? copilot : claudeCode;
}
function readOr(path) {
  try {
    return readFileSync8(nativePath(path), "utf8");
  } catch {
    return "";
  }
}
function agentPrompt(rows) {
  const user = rows.find((r) => r.type === "user");
  const content = field2(user?.message, "content");
  if (typeof content === "string") return payloadText(content);
  if (Array.isArray(content)) {
    const block3 = content.find((b) => isObject(b) && or(b.text, null) !== null);
    return payloadText(isObject(block3) ? block3.text : "");
  }
  return "";
}
function copilotPrompt(rows, id) {
  const event = rows.find((r) => r.agentId === id && r.type === "user.message");
  return payloadText(field2(event?.data, "content"));
}

// plugin/scripts/src/hooks/agent-run.ts
var TASK_OF_PLAN = /^(docs\/[0-9]+-[A-Za-z0-9._-]+)\/.*$/;
function locateRun(input, env) {
  const get2 = (key) => trimmed(payloadText(input[key]));
  const id = get2("agent_id");
  const session = get2("session_id");
  if (get2("agent_type") === "" || id === "" || session === "") return null;
  const agentTranscript = nativePath(slashed(get2("agent_transcript_path")));
  const cwd = slashed(get2("cwd"));
  const sessionLog = nativePath(slashed(get2("transcript_path")));
  const host = detectHost(agentTranscript, sessionLog);
  const transcript = host.transcript(agentTranscript, sessionLog);
  if (!isFileAt(transcript)) return null;
  const agent = frameworkAgent(env.pluginRoot, get2("agent_type"));
  if (agent === null) return null;
  const { parent, metaModel } = host.parent(input, transcript, id, session);
  let rows;
  try {
    rows = jsonLines(linesOfFile(transcript));
  } catch (e) {
    env.warn(`recorded nothing: agent ${id}: transcript not read: ${reason(e)}`);
    return null;
  }
  const prompt = host.prompt(rows, id);
  const gitDirectory = gitDir(cwd);
  if (gitDirectory === null) return null;
  const mapped = readMapping(gitDirectory, session)?.task ?? "";
  const plan2 = planOf(prompt, mapped);
  const named = plan2 ? plan2.replace(TASK_OF_PLAN, "$1") : firstTask(prompt);
  const task3 = named || mapped;
  if (task3 === "") return null;
  const root = topLevel(cwd);
  if (root === null || root === "") return null;
  return { id, session, agent, parent, metaModel, host, rows, prompt, header: parseHeader(prompt), plan: plan2, task: task3, root };
}
function frameworkAgent(pluginRoot2, type) {
  let names;
  try {
    names = readdirSync3(nativePath(`${pluginRoot2}/agents`)).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3));
  } catch {
    return null;
  }
  const bare2 = type.includes(":") ? type.slice(type.indexOf(":") + 1) : type;
  return names.find((n) => n === type || n === bare2) ?? null;
}
function planOf(prompt, mapped) {
  const plans = docsPaths(prompt, WORK_FILES);
  return (mapped !== "" ? plans.find((p) => p.startsWith(`${mapped}/`)) : void 0) ?? plans[0] ?? "";
}

// plugin/scripts/src/hooks/agent-cost.ts
function recordAgentCost(input, env) {
  const run2 = locateRun(input, env);
  if (run2 === null) return null;
  const brief = briefChars(run2, env);
  if (!isDirAt(`${run2.root}/${run2.task}`)) return null;
  const outDir = `${run2.root}/${run2.task}/review`;
  try {
    mkdirSync4(outDir, { recursive: true });
  } catch {
    return null;
  }
  const usage = run2.host.usage(run2.rows, run2.id);
  if (usage === null) return null;
  appendCostLine(outDir, costLine(run2, usage, brief, env.offset(), env.warn));
  return null;
}
function appendCostLine(dir, line2) {
  try {
    appendFileSync(`${dir}/cost.jsonl`, `${toJson(jsonObject(line2))}
`);
  } catch {
  }
}

// plugin/scripts/src/hooks/allow-scripts.ts
import { existsSync as existsSync6, readFileSync as readFileSync9 } from "node:fs";

// plugin/scripts/src/core/scripts.ts
var SCRIPTS = ["plan", "design", "rework", "fix", "upgrade", "findings", "cost"];
function isScript(name) {
  return SCRIPTS.includes(name);
}

// plugin/scripts/src/hooks/allow-scripts.ts
var SHELL = /[;&|<>$`(){}\\*?[\]\n\r]/;
var POWERSHELL_QUOTE_OR_SPACE = /[\u2018-\u201e\u00a0\u0085\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
var NON_ASCII = /[^\x00-\x7f]/g;
var PLAIN_PATH = /^[A-Za-z0-9._/: -]*$/;
var PLAIN_ARGS = /^[A-Za-z0-9._/:=,+ -]*$/;
var OUTSIDE = /\.\.|^\/|^~|^=|^[A-Za-z]:|=\/|=~|=[A-Za-z]:/;
function allowPluginScripts(input, env) {
  const command = raw(toolInput(input).command);
  const cwd = payloadText(input.cwd);
  if (command === "" || cwd === "" || !env.vars.CLAUDE_PROJECT_DIR) return null;
  if (!optionOn(env)) return null;
  const project = resolved(env.vars.CLAUDE_PROJECT_DIR);
  const here = resolved(cwd);
  if (project === null || here === null || !inside(here, project)) return null;
  const call = scriptCall(command);
  if (call === null) return null;
  if (call.viaGit) {
    const top = topLevel(here);
    const topResolved = top === null ? null : resolved(top);
    if (topResolved === null || !inside(topResolved, project)) return null;
  }
  const root = resolved(env.pluginRoot);
  const scriptDir = resolved(call.path.slice(0, call.path.lastIndexOf("/")) || "/");
  if (root === null || scriptDir !== `${root}/scripts/${call.name}` || !isFileAt(nativePath(call.path))) return null;
  return decision("allow", `tdd-sdlc: ${call.name}.sh, allowed by the plugin's allowScripts setting`);
}
function optionOn(env) {
  const option = env.vars.CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS ?? "";
  if (option !== "") return option === "true";
  if (!env.vars.COPILOT_CLI) return false;
  try {
    return field2(parseJson(readFileSync9(nativePath(`${copilotHome(env)}/tdd-sdlc.json`), "utf8")), "allowScripts") === true;
  } catch {
    return false;
  }
}
function scriptCall(command) {
  const c = command.endsWith(" 2>&1") ? command.slice(0, -" 2>&1".length) : command;
  if (SHELL.test(c) || POWERSHELL_QUOTE_OR_SPACE.test(c)) return null;
  const viaGit = c.startsWith(GIT_RUN);
  const rest = viaGit ? c.slice(GIT_RUN.length) : c.startsWith("bash ") ? c.slice("bash ".length) : c;
  let path;
  let args;
  const quote2 = rest[0];
  if (quote2 === '"' || quote2 === "'") {
    const end = rest.indexOf(quote2, 1);
    if (end < 0) return null;
    path = rest.slice(1, end);
    args = rest.slice(end + 1);
  } else {
    path = rest.replace(/ .*/s, "");
    args = rest.slice(path.length);
  }
  if (args !== "" && !args.startsWith(" ")) return null;
  const file = path.slice(path.lastIndexOf("/") + 1);
  const name = file.replace(/\.sh$/, "");
  if (!isScript(name) || file !== `${name}.sh`) return null;
  if (!/^(\/|[A-Za-z]:\/)/.test(path)) return null;
  if (path.includes("..") || !PLAIN_PATH.test(path.replace(NON_ASCII, ""))) return null;
  if (!PLAIN_ARGS.test(args.replace(/["']/g, "").replace(NON_ASCII, ""))) return null;
  if (args.replace(/"[^"]*"/g, "").replace(/'[^']*'/g, "").includes(",")) return null;
  const words = args.replace(/["']/g, "").split(/[ \t\n]+/).filter((w) => w !== "");
  if (name === "design" && words[0] === "approve" || name === "cost" && words[0] === "refresh-pricing") return null;
  for (const w of words) {
    if (OUTSIDE.test(w)) return null;
    if (name === "findings" && (w === "wontfix" || w.endsWith("=wontfix"))) return null;
  }
  return { path, name, viaGit };
}
function resolved(dir) {
  return existsSync6(nativePath(dir)) ? canonical(dir) : null;
}
function inside(dir, project) {
  return `${dir}/`.startsWith(`${project}/`);
}

// plugin/scripts/src/hooks/archive.ts
import { readdirSync as readdirSync4 } from "node:fs";
var MOVE = new RegExp(`(^|[;&|]${SPACE}*)((git${SPACE}+)?mv|move-item|move|mi)${SPACE}`, "i");
var INTO_ARCHIVE = new RegExp(`docs\\/implemented(\\/|${SPACE}|$)`);
var INDENT = new RegExp(`^${SPACE}+`);
var TASK_DIR = /(^|\/)docs\/[0-9]+-[^/]+\/?$/;
function denyArchiveWithStubs(input, env) {
  const command = slashed(raw(toolInput(input).command));
  const sources = archivedTasks(command);
  if (sources.length === 0) return null;
  const cwd = nativeDir(payloadText(input.cwd));
  const dir = isDirAt(cwd) ? cwd : ".";
  const at = (path) => path.startsWith("/") || /^[A-Za-z]:/.test(path) ? nativeDir(path) : `${dir}/${path}`;
  const problems = [];
  for (const src of sources) {
    if (!isDirAt(at(src))) continue;
    for (const log of planLogs(at(src), src)) {
      const plan2 = `${log.slice(0, log.lastIndexOf("/"))}/plan.md`;
      if (!isFileAt(at(plan2))) continue;
      const r = env.script(["plan", "stubs", "--file", plan2, "--log", log], dir);
      if (r.code !== 1) continue;
      for (const line2 of [...r.out, ...r.err]) {
        if (INDENT.test(line2)) problems.push(`${log}: ${line2.replace(INDENT, "")}`);
      }
    }
  }
  if (problems.length === 0) return null;
  const detail = problems.join(";").replace(/;/g, "; ");
  return decision("deny", `The task is not finished: a method stabilization stubbed still carries its stub marker, so it was never implemented \u2014 ${detail}. Implement it, or remove the marker where the method is deliberately left as a stub, then archive. See templates/stabilizing.md.`);
}
function archivedTasks(command) {
  const lines = command.split("\n");
  if (!lines.some((l) => MOVE.test(l)) || !lines.some((l) => INTO_ARCHIVE.test(l))) return [];
  return command.split(/[ \t\n]/).map((w) => w.replace(/["']/g, "")).filter((w) => TASK_DIR.test(w) && !w.includes("docs/implemented/"));
}
function planLogs(dir, name) {
  const base = name.replace(/\/+$/, "");
  const found = [];
  const list = (rel) => {
    try {
      return readdirSync4(rel === "" ? dir : `${dir}/${rel}`, { withFileTypes: true }).map((e) => ({ name: e.name, file: e.isFile(), dir: e.isDirectory() }));
    } catch {
      return [];
    }
  };
  for (const e of list("")) {
    if (e.file && e.name === "plan-log.md") found.push(`${base}/plan-log.md`);
    if (!e.dir) continue;
    for (const f of list(e.name)) if (f.file && f.name === "plan-log.md") found.push(`${base}/${e.name}/plan-log.md`);
  }
  return found.sort();
}

// plugin/scripts/src/hooks/assignment.ts
import { readFileSync as readFileSync10 } from "node:fs";
var [REWORK_PREFIX] = ID_PREFIXES5;
var AGENTS = {
  "implement-plan-module": "",
  "fix-bug-module": "",
  "rework-module": "",
  "upgrade-deps-module": "",
  stabilize: STEP_PREFIX.stabilize,
  "red-unit": STEP_PREFIX.redUnit,
  "red-integration": STEP_PREFIX.redIntegration,
  "red-system": STEP_PREFIX.redSystem,
  "green-unit": STEP_PREFIX.greenUnit,
  "green-integration": STEP_PREFIX.greenIntegration,
  "green-system": STEP_PREFIX.greenSystem,
  "rework-step": REWORK_PREFIX,
  "rework-move": REWORK_PREFIX
};
var PLAN_AGENTS = ["implement-plan-module", "stabilize", "green-unit", "green-integration", "green-system"];
var FAILING_CLASS_AGENT = "green-system";
var GREEN_PREFIXES = [STEP_PREFIX.greenUnit, STEP_PREFIX.greenIntegration, STEP_PREFIX.greenSystem];
var fail = (why) => `Assignment header could not be derived: ${why}`;
function validateAgentAssignment(input, _env) {
  if (payloadText(input.tool_name) !== "Agent") return null;
  const tool = toolInput(input);
  const agent = payloadText(tool.subagent_type ?? tool.agent_type ?? null).replace(/^.*:/, "");
  if (own(AGENTS, agent) === void 0) return null;
  const { prompt, launchReason } = withoutLaunchReason(payloadText(tool.prompt));
  const inRoot = inRepository(slashed(payloadText(input.cwd)));
  const a = derive(agent, prompt, inRoot);
  const { items, reason: reason2 } = checkAssignment(agent, prompt, a, inRoot);
  if (reason2) return decision("deny", reason2);
  const description = payloadText(tool.description).replace(/\n/g, "");
  const header = formatHeader({
    workflow: a.workflow,
    workFile: a.workFile,
    items: items.join(" "),
    basis: description || `${agent} assignment`,
    reason: launchReason
  });
  return allow({ ...tool, prompt: `${header}

${prompt}` });
}
function withoutLaunchReason(given) {
  const lines = given.split("\n");
  const first = lines.findIndex((l) => /[^ \t]/.test(l));
  const firstLine = lines[first];
  if (!firstLine?.startsWith("Reason: ")) return { prompt: given, launchReason: "" };
  return {
    prompt: lines.filter((_, i) => i !== first).join("\n").replace(/\n+$/, ""),
    launchReason: firstLine.slice("Reason: ".length).replace(new RegExp(`^${SPACE}+|${SPACE}+$`, "g"), "")
  };
}
function inRepository(cwd) {
  const root = slashed(topLevel(cwd) ?? (cwd || "."));
  return (path) => `${nativeDir(root)}/${path}`;
}
function checkAssignment(agent, prompt, a, inRoot) {
  let reason2 = prompt === "" ? fail("the Agent prompt is empty.") : "";
  if (a.workFile !== "none") {
    if (a.workFile === "") reason2 = fail("name the work file in the Agent prompt.");
    if (!reason2 && !a.workFile.startsWith("docs/")) reason2 = fail("the work file must be under docs/.");
    if (!reason2 && !isFileAt(inRoot(a.workFile))) reason2 = fail(`${a.workFile} does not exist.`);
  }
  let items = a.items;
  if (!reason2 && items.length === 0) {
    if (agent.startsWith("red-") && a.workflow !== "implement-plan") items = ["none"];
    else if (a.failingClass) items = ["none"];
    else if (agent === FAILING_CLASS_AGENT) {
      const hint = "A failing class is handed over on a `Failing class:` line.";
      reason2 = fail(`no assigned item IDs match ${agent}. ${hint}`);
    } else reason2 = fail(`no assigned item IDs match ${agent}.`);
  }
  if (!reason2 && items[0] !== "none" && a.held) {
    const missing = items.find((id) => !a.held.has(id));
    if (missing) reason2 = fail(`${missing} is not an item in ${a.workFile}.`);
  }
  return { items, reason: reason2 };
}
function derive(agent, prompt, inRoot) {
  const paths2 = [...new Set(docsPaths(prompt, WORK_FILES))];
  const named = (file) => paths2.filter((p) => new RegExp(`/(${file})\\.md$`).test(p));
  const steps = (main2) => named("steps").length > 0 ? named("steps") : named(main2);
  let workflow;
  let candidates;
  if (PLAN_AGENTS.includes(agent)) [workflow, candidates] = ["implement-plan", named("plan")];
  else if (agent === "fix-bug-module") [workflow, candidates] = ["fix-bug", named("fix")];
  else if (agent === "upgrade-deps-module") [workflow, candidates] = ["upgrade-deps", steps("upgrade")];
  else if (agent.startsWith("rework-")) [workflow, candidates] = ["rework", steps("rework")];
  else if (named("plan").length > 0) [workflow, candidates] = ["implement-plan", named("plan")];
  else if (named("fix").length > 0) [workflow, candidates] = ["fix-bug", named("fix")];
  else {
    candidates = steps("rework|upgrade");
    const [first] = candidates;
    if (first === void 0) {
      return { workflow: "small-change", workFile: "none", items: [], held: null, failingClass: false };
    }
    const task3 = first.split("/").slice(0, 2).join("/");
    workflow = isFileAt(inRoot(`${task3}/upgrade.md`)) ? "upgrade-deps" : "rework";
  }
  const coversCopy = agent.startsWith("red-") && workflow === "rework";
  const prefix = coversCopy ? REWORK_PREFIX : own(AGENTS, agent);
  const failingClass = agent === FAILING_CLASS_AGENT && labelledLine(prompt.split("\n"), "failing class") !== void 0;
  let assigned = [];
  if (failingClass) assigned = GREEN_PREFIXES.flatMap((p) => promptItems(prompt, p, true));
  else if (prefix) assigned = promptItems(prompt, prefix, coversCopy);
  const read = candidates.map((file) => ({ file, items: fileItems(workflow, inRoot(file)) }));
  const chosen = assigned.length > 0 && read.find((r) => r.items && assigned.every((id) => r.items.held.has(id))) || read[0];
  if (!chosen) return { workflow, workFile: "", items: [], held: null, failingClass };
  const items = prefix ? assigned : chosen.items?.open ?? [];
  return { workflow, workFile: chosen.file, items, held: chosen.items?.held ?? null, failingClass };
}
function promptItems(prompt, prefix, stepsOnly) {
  const lines = prompt.split("\n");
  let ids = stepsLine(lines, prefix);
  if (ids.length === 0 && !stepsOnly) {
    const item = new RegExp(`^[ \\t\\v\\f\\r>\`]*- \\[[ x]\\] (${prefix}[0-9]+)([^0-9].*)?$`);
    ids = lines.map((l) => item.exec(l)?.[1] ?? "").filter((id) => id !== "");
  }
  if (ids.length === 0 && !stepsOnly) {
    ids = [...prompt.matchAll(new RegExp(`(?<![A-Za-z0-9_])${prefix}[0-9]{2,}(?![A-Za-z0-9_])`, "g"))].map((m) => m[0]);
  }
  return [...new Set(ids)];
}
function labelledLine(lines, label) {
  const words = label.split(" ").join(`${SPACE}+`);
  const head = new RegExp(`^[ \\t\\v\\f\\r>]*([-*]${SPACE}+)?(\\*\\*)?${words}(:\\*\\*|\\*\\*:|:)(.*)$`, "i");
  return lines.map((l) => head.exec(l)?.[4]).find((r) => r !== void 0);
}
function stepsLine(lines, prefix) {
  const rest = labelledLine(lines, "steps");
  if (rest === void 0) return [];
  const one = new RegExp(`^${prefix}[0-9][0-9]+$`);
  const range = new RegExp(`^${prefix}([0-9][0-9]+)-${prefix}([0-9][0-9]+)$`);
  const ids = [];
  for (const token of rest.replace(/–/g, "-").replace(/[ \t]*-[ \t]*/g, "-").split(/[^A-Za-z0-9-]+/)) {
    const [, from, to] = range.exec(token) ?? [];
    if (from !== void 0 && to !== void 0) {
      if (Number(to) - Number(from) > 500) continue;
      for (let k = Number(from); k <= Number(to); k++) ids.push(prefix + String(k).padStart(from.length, "0"));
    } else if (one.test(token)) {
      ids.push(token);
    }
  }
  return ids;
}
function fileItems(workflow, path) {
  let lines;
  try {
    lines = cleanLines(readFileSync10(path, "utf8"));
  } catch {
    return null;
  }
  const source = { name: path, lines };
  const all = workflow === "implement-plan" ? parsePlan(source, null).items.map((i) => ({ id: i.id, done: i.done, closed: i.abandoned || i.keptBack })) : parseChecklist(specOf(workflow), source, null).steps.map((s) => ({ id: s.id, done: s.ticked, closed: s.abandoned || s.keptBack }));
  return { held: new Set(all.map((i) => i.id)), open: all.filter((i) => !i.done && !i.closed).map((i) => i.id) };
}
function specOf(workflow) {
  if (workflow === "fix-bug") return fix.spec;
  if (workflow === "upgrade-deps") return upgrade.spec;
  return rework.spec;
}

// plugin/scripts/src/hooks/commit-message.ts
import { readFileSync as readFileSync11 } from "node:fs";
import { isAbsolute as isAbsolute4 } from "node:path";
var BACKLOG_PREFIXES = ["BB", "BR", "BT", "BP"];
var ID3 = new RegExp(`^(${[
  ...ID_PREFIXES4,
  ...ID_PREFIXES,
  ...LOG_PREFIXES,
  ...ID_PREFIXES2,
  ...BACKLOG_PREFIXES,
  ...ID_PREFIXES3,
  ...ID_PREFIXES5,
  ...ID_PREFIXES6
].join("|")})[0-9]{2,}$`);
var COMMIT = new RegExp(`(^|[;&|]${SPACE}*)git(${SPACE}+-C${SPACE}+[^ \\t\\n\\v\\f\\r]+)?${SPACE}+commit\\b`, "i");
var QUOTED = [/(-[a-zA-Z]*m|--message)[ \t]*=?[ \t]*'([^']*)'/g, /(-[a-zA-Z]*m|--message)[ \t]*=?[ \t]*"([^"]*)"/g];
var UNQUOTED = /(-[a-zA-Z]*m|--message=)[ \t]*([^ \t"'-][^ \t]*)/g;
var FILE = /(-F|--file)[ \t]*=?[ \t]*([^ \t]+)/g;
function denyPlanStepInCommitMessage(input, _env) {
  const command = raw(toolInput(input).command);
  if (command === "") return null;
  const cwd = payloadText(input.cwd);
  const ids = commitMessageIds(command, (f) => readMessageFile(f, cwd));
  if (ids.length === 0) return null;
  return decision("deny", `A commit message names no plan step, design entry, finding or backlog row, and this one names ${ids.join(", ")}. An id belongs to a document that is archived once the work lands, so the message stops resolving the moment it would be read. Say what the commit does instead. See skills/plan-task/SKILL.md, 'An ID never leaves those places'.`);
}
function readMessageFile(file, cwd) {
  const path = nativePath(isAbsolute4(file) || /^[A-Za-z]:\//.test(file) ? file : `${cwd || "."}/${file}`);
  try {
    return linesOf(readFileSync11(path, "utf8"));
  } catch {
    return null;
  }
}
function commitMessageIds(command, readFile) {
  const lines = command.split("\n");
  if (!lines.some((l) => COMMIT.test(l))) return [];
  const messages = [];
  for (const re of QUOTED) for (const [, , message] of command.matchAll(re)) if (message) messages.push(message);
  for (const line2 of lines) for (const [, , message] of line2.matchAll(UNQUOTED)) if (message) messages.push(message);
  for (const line2 of lines) {
    for (const [, , name] of line2.matchAll(FILE)) {
      const file = name?.replace(/["']/g, "");
      if (file !== void 0 && file !== "-") messages.push(...readFile(file) ?? []);
    }
  }
  if (/<<|@['"]/.test(command)) messages.push(...lines.slice(1));
  const words = messages.flatMap((m) => m.split(/[^A-Za-z0-9_]/));
  return [...new Set(words.filter((w) => ID3.test(w)))];
}

// plugin/scripts/src/hooks/session-map.ts
import { readdirSync as readdirSync5, statSync as statSync3, unlinkSync as unlinkSync3 } from "node:fs";
var SCRIPT_CALL = new RegExp(
  `(^|[;&|])${SPACE}*(([A-Za-z_][A-Za-z0-9_]*=[^ \\t\\n\\v\\f\\r]*|bash|sh)${SPACE}+)*["']?("[^"]*/|'[^']*/|[^ \\t\\n\\v\\f\\r"']*/)?(${SCRIPTS.join("|")})\\.sh["']?(${SPACE}|$)`
);
var KEEP_DAYS = 30;
function mapSessionToTask(input, env) {
  const session = trimmed(payloadText(input.session_id));
  const task3 = mappedTask(trimmed(raw(toolInput(input).command)));
  if (task3 === "" || session === "") return null;
  let transcript = trimmed(payloadText(input.transcript_path));
  if (transcript === "" && env.vars.COPILOT_CLI) {
    transcript = `${copilotHome(env)}/session-state/${session}/events.jsonl`;
  }
  const git2 = gitDir(slashed(trimmed(payloadText(input.cwd))));
  if (git2 === null) return null;
  const now = utcStamp(env.now());
  const first = readMapping(git2, session)?.first ?? "";
  const mapping = { task: task3, transcript: slashed(transcript), first: first || now, latest: now, offset: env.offset() };
  if (!writeMapping(git2, session, mapping)) return null;
  prune(sessionsDir(git2), env.now());
  return null;
}
function mappedTask(command) {
  const c = slashed(command.replace(/\t/g, " ").replace(/[\n\r]/g, ";")).split(GIT_RUN).join("bash ");
  return SCRIPT_CALL.test(c) ? firstTask(c) : "";
}
function prune(dir, now) {
  try {
    for (const name of readdirSync5(dir)) {
      const path = `${dir}/${name}`;
      const s = statSync3(path);
      if (s.isFile() && Math.floor((now.getTime() - s.mtimeMs) / 864e5) > KEEP_DAYS) unlinkSync3(path);
    }
  } catch {
  }
}

// plugin/scripts/src/hooks/run.ts
var HOOKS = {
  "validate-agent-assignment": validateAgentAssignment,
  "deny-plan-step-in-commit-message": denyPlanStepInCommitMessage,
  "deny-archive-with-stubs": denyArchiveWithStubs,
  "map-session-to-task": mapSessionToTask,
  "allow-plugin-scripts": allowPluginScripts,
  "record-agent-cost": recordAgentCost
};
function runHook(name, payload, env) {
  const hook = own(HOOKS, name);
  if (!hook) throw new Error(`unknown hook '${name}' - one of ${Object.keys(HOOKS).join(", ")}`);
  const input = parseJson(payload);
  return isObject(input) ? hook(input, env) : null;
}
var PROCESS = {
  read: () => readFileSync12(0, "utf8"),
  out: (text) => {
    process.stdout.write(text);
  },
  err: (text) => {
    process.stderr.write(text);
  }
};
function hookMain(name, script, streams = PROCESS) {
  try {
    let payload = "";
    try {
      payload = streams.read();
    } catch (e) {
      if (e.code !== "EOF") throw e;
    }
    const env = {
      pluginRoot: pluginRoot(),
      vars: process.env,
      now: () => /* @__PURE__ */ new Date(),
      offset: () => offsetOf(/* @__PURE__ */ new Date()),
      script,
      warn: (what) => {
        streams.err(`tdd-sdlc: the ${name} hook ${what}
`);
      }
    };
    const line2 = runHook(name, payload, env);
    if (line2 !== null) streams.out(`${line2}
`);
  } catch (e) {
    streams.err(`tdd-sdlc: the ${name} hook failed and decided nothing: ${reason(e)}
`);
  }
  return 0;
}

// plugin/scripts/src/main.ts
var FORMATS = { rework, design, findings, upgrade, fix, cost, plan };
function run(argv, io) {
  const cli = own(FORMATS, argv[0] ?? "");
  if (!cli) {
    io.err(`unknown script '${argv[0] ?? ""}' - one of ${Object.keys(FORMATS).join(", ")}`);
    return 2;
  }
  try {
    return "run" in cli ? cli.run(io, argv.slice(1)) : runCli(io, cli, argv.slice(1));
  } catch (e) {
    if (e instanceof Exit) {
      if (e.message) io.err(e.message);
      return e.code;
    }
    io.err(`sdlc: internal error in ${argv.slice(0, 2).join(" ")}: ${reason(e)}`);
    return 70;
  }
}
function processIo() {
  const cwd = process.cwd();
  return {
    cwd,
    repoRoot: findRepoRoot(cwd),
    out: (line2) => process.stdout.write(line2 + "\n"),
    err: (line2) => process.stderr.write(line2 + "\n")
  };
}
function captured(argv, cwd) {
  const out = [];
  const err = [];
  const code = run(argv, { cwd, repoRoot: findRepoRoot(cwd), out: (l) => out.push(l), err: (l) => err.push(l) });
  return { code, out, err };
}
function isMain() {
  try {
    return !!process.argv[1] && realpathSync2(process.argv[1]) === realpathSync2(fileURLToPath2(import.meta.url));
  } catch {
    return false;
  }
}
var main = isMain();
var tooOld = main ? refuseOldNode(process.argv.slice(2), process.versions.node) : null;
if (tooOld) {
  process.stderr.write(tooOld.line + "\n");
  process.exitCode = tooOld.code;
} else if (main && process.argv[2] === "hook") process.exitCode = hookMain(process.argv[3] ?? "", captured);
else if (main) process.exitCode = run(process.argv.slice(2), processIo());
export {
  captured,
  run
};
