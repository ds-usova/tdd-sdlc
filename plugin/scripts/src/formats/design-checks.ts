// What validate reports about a spec, its artifacts and its log, read by design-parse.ts.

import type { Design, DesignLog } from './design-parse.ts';
import { unfilled } from './design-parse.ts';

/** The concerns each grill owns. Every one gets a row in the log's Concerns table. */
const DESIGN_CONCERNS = ['failure modes', 'idempotency & retry', 'concurrency', 'recovery', 'data', 'contract compat',
  'lifecycle', 'authorization', 'security', 'observability', 'limits', 'business invariants', 'stack-neutral'];
const FRONTEND_CONCERNS = ['empty & extreme', 'default state', 'layout stability', 'consistency', 'colour system',
  'motion', 'third-party ui', 'library reach', 'input & locale', "person's state", 'reachability', 'stack-neutral'];

/** The number in DF12, RQ3. */
const idNumber = (id: string): number => parseInt(id.replace(/^[A-Za-z]+/, ''), 10) || 0;

const SPEC_SECTIONS = ['## Objective', '## Requirements', '## Acceptance Scenarios', '## Decisions', '## Design Artifacts'];
const LOG_SECTIONS = ['## Concerns', '## Findings', '## Decision Bases'];

/**
 * Every problem `validate` reports, in its order, and the size line when there is none. The log is checked
 * only when there is one; its absence is itself a problem.
 */
export function checkDesign(d: Design): { problems: string[]; summary: string } {
  const problems: string[] = [];
  const problem = (msg: string): void => { problems.push(msg); };
  checkSpec(d, problem);
  if (!d.log) {
    problem('no design-log.md beside the spec - the grill has not run');
    return { problems, summary: '' };
  }
  checkLog(d, d.log, problem);
  const l = d.log;
  const summary = `${d.requirements.length} requirements, ${d.scenarios.length} scenarios, ${d.decisions.length} decisions, `
    + `${d.artifacts.length} design artifacts, ${l.concerns.length} concerns, ${l.findings.length} findings, no problems`;
  return { problems, summary: problems.length ? '' : summary };
}

/**
 * Each required heading is located once, then the positions are checked to rise - so two swapped sections
 * report as one displaced section rather than as every section after them being out of order.
 */
function checkSections(label: string, have: string[], want: string[], problem: (m: string) => void): void {
  let prev = 0;
  let last = '';
  for (const w of want) {
    const p = have.lastIndexOf(w) + 1;
    if (p === 0) { problem(`${label}section '${w}' is missing`); continue; }
    if (p < prev) problem(`${label}section '${w}' comes before '${last}'`);
    else { prev = p; last = w; }
  }
}

/** `seen` holds the IDs met so far; this one joins them. */
function checkDefinedOnce(label: string, id: string, seen: Set<string>, problem: (m: string) => void): void {
  if (seen.has(id)) problem(`${label}${id} is defined twice`);
  seen.add(id);
}

function checkSpec(d: Design, problem: (m: string) => void): void {
  checkSections('spec: ', d.specSections, SPEC_SECTIONS, problem);
  if (d.specSections.includes('## Design Findings')) {
    problem("spec: section '## Design Findings' belongs to the design log now, as '## Findings'");
  }
  if (d.strayFinding) problem('a DF<nn> table row sits in the spec or the design - findings rows live in the design log');
  checkRequirements(d, problem);
  checkDecisions(d, problem);

  if (!d.affectedModules) problem("spec: no '**Affected Modules:**' line - it belongs at the top, under the approval");
  if (d.artifactsNone && d.artifacts.length > 0) problem("spec: Design Artifacts cannot contain both 'None.' and links");
  if (!d.artifactsNone && d.artifacts.length === 0) {
    problem("spec: Design Artifacts must contain 'None.' or at least one linked artifact");
  }
  const linked = new Set<string>();
  for (const a of d.artifacts) {
    if (linked.has(a)) problem(`spec: design artifact '${a}' is linked twice`);
    linked.add(a);
  }
  // Every artifact is stack-neutral: a source file named there is the plan's fact.
  for (const f of d.sourceFiles) {
    problem(`design artifact: names a source file, \`${f}\` - move evidence to the design log and locations to the plan`);
  }
}

/** A requirement nothing proves is a promise with no test behind it; a scenario proving nothing is unasked for. */
function checkRequirements(d: Design, problem: (m: string) => void): void {
  if (d.requirements.length === 0) {
    problem('spec: the Requirements section lists no RQ<nn> line - every change promises at least one thing');
  }
  const defined = new Set<string>();
  for (const r of d.requirements) {
    checkDefinedOnce('spec: ', r.id, defined, problem);
    if (unfilled(r.text)) problem(`spec: ${r.id} states nothing`);
  }
  const scenarios = new Set<string>();
  const proven = new Set<string>();
  for (const s of d.scenarios) {
    checkDefinedOnce('spec: ', s.id, scenarios, problem);
    if (unfilled(s.proves)) { problem(`spec: ${s.id} has no 'Proves:' line naming the R it proves`); continue; }
    for (const id of s.proves.replace(/,/g, ' ').split(/[ \t]+/).filter(Boolean)) {
      if (!/^RQ[0-9]+$/.test(id)) { problem(`spec: ${s.id} proves '${id}', which is not an RQ<nn>`); continue; }
      if (!defined.has(id)) problem(`spec: ${s.id} proves ${id}, which the Requirements section does not define`);
      proven.add(id);
    }
  }
  for (const r of d.requirements) if (!proven.has(r.id)) problem(`spec: ${r.id} is proved by no scenario`);
}

function checkDecisions(d: Design, problem: (m: string) => void): void {
  if (d.decisions.length === 0) {
    problem('spec: the Decisions section records no DN<nn> entry - every change makes at least one call');
  }
  const defined = new Set<string>();
  for (const e of d.decisions) {
    checkDefinedOnce('spec: ', e.id, defined, problem);
    if (e.section !== '## Decisions') {
      problem(`spec: ${e.id} sits under '${e.section}' - entries belong in the Decisions section`);
    }
    if (unfilled(e.question)) problem(`spec: ${e.id} states no question`);

    if (e.bases === 0) { problem(`spec: ${e.id} has no 'Basis:' line`); continue; }
    if (e.bases > 1) problem(`spec: ${e.id} has ${e.bases} 'Basis:' lines`);
    if (e.answers === 0) { problem(`spec: ${e.id} has no 'Answer:' line`); continue; }
    if (e.answers > 1) problem(`spec: ${e.id} has ${e.answers} 'Answer:' lines`);
    if (e.basis === '') { problem(`spec: ${e.id} has an unrecognized Basis - one of decided, must-decide`); continue; }

    // A decided entry owes who and when; a must-decide owes what the repository does not say.
    if (unfilled(e.why)) {
      problem(`spec: ${e.id} is '${e.basis}' with nothing after it - who chose and when, or what is missing`);
    }
    if (e.basis === 'must-decide' && !unfilled(e.answer)) {
      problem(`spec: ${e.id} is must-decide but carries an Answer - settle the Basis or clear the Answer`);
    }
    if (e.basis !== 'must-decide' && unfilled(e.answer)) problem(`spec: ${e.id} is '${e.basis}' with no Answer`);
    // Decisions holds the calls the user made and the ones waiting for them. A question the repository
    // settles was still asked; its record is a Findings row in the log.
    if (e.basis === 'assumed' || e.basis === 'deferred') {
      problem(`spec: ${e.id} is '${e.basis}' - only decided and must-decide are entries, `
        + 'the rest are Findings rows in the design log');
    }
  }
}

function checkLog(d: Design, log: DesignLog, problem: (m: string) => void): void {
  checkSections('design log: ', log.sections, LOG_SECTIONS, problem);
  checkGrilled(log, problem);
  checkConcerns(log, problem);
  checkFindingRows(log, problem);
  checkDecisionBases(d, log, problem);
}

function checkGrilled(log: DesignLog, problem: (m: string) => void): void {
  if (!log.grilled) problem("design log: Concerns carries no 'Grilled (<date>): <grill>' line - the grill has not run");
  else if (!log.grillDesign && !log.grillFrontend) {
    problem('design log: the Grilled line names neither grill-design nor grill-frontend');
  }
}

/**
 * Every concern a grill owns gets a row, a verdict and a reason: a concern with no row is one nobody can tell was
 * examined.
 */
function checkConcerns(log: DesignLog, problem: (m: string) => void): void {
  const concerns = new Set<string>();
  for (const c of log.concerns) {
    if (concerns.has(c.name)) problem(`design log: concern '${c.name}' has two rows`);
    concerns.add(c.name);
    if (unfilled(c.verdict)) problem(`design log: concern '${c.name}' has no verdict`);
    if (unfilled(c.why)) problem(`design log: concern '${c.name}' has a verdict with no why`);
  }
  const owed = (grill: string, names: string[]): void => {
    for (const name of names) {
      if (!concerns.has(name)) problem(`design log: ${grill} ran but Concerns has no '${name}' row`);
    }
  };
  if (log.grillDesign) owed('grill-design', DESIGN_CONCERNS);
  if (log.grillFrontend) owed('grill-frontend', FRONTEND_CONCERNS);
}

function checkFindingRows(log: DesignLog, problem: (m: string) => void): void {
  const rows = new Set<string>();
  for (const r of log.findings) {
    checkDefinedOnce('design log: ', r.id, rows, problem);
    if (unfilled(r.question) || unfilled(r.answer) || unfilled(r.evidence)) {
      problem(`design log: ${r.id} leaves a cell empty - question, answer and evidence are all owed`);
    }
  }
  // Findings numbers are assigned once and never reused. A row above a lower-numbered one is the edit that
  // anchored on the wrong line.
  let prev: string | null = null;
  for (const { id: row } of log.findings) {
    if (prev !== null && idNumber(row) < idNumber(prev)) {
      problem(`design log: ${row} comes after ${prev} - findings rows keep ascending order`);
    }
    prev = row;
  }
}

/** Every decision's reasoning lives in the log under the same id, and only there. */
function checkDecisionBases(d: Design, log: DesignLog, problem: (m: string) => void): void {
  const decisions = new Set(d.decisions.map((e) => e.id));
  const bases = new Set<string>();
  for (const b of log.bases) {
    if (bases.has(b.id)) problem(`design log: ${b.id} has two Decision Bases entries`);
    bases.add(b.id);
    if (!decisions.has(b.id)) problem(`design log: Decision Bases names ${b.id}, which the spec does not define`);
    if (unfilled(b.text)) problem(`design log: ${b.id} has a Decision Bases entry with nothing in it`);
  }
  for (const e of d.decisions) {
    if (e.basis === 'decided' && !bases.has(e.id)) {
      problem(`design log: ${e.id} is decided but Decision Bases has no entry for it - say what it rested on`);
    }
  }
}
