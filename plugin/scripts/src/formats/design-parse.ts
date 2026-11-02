// Reads a task's spec.md, the design artifacts it links, and design-log.md beside them.
//
// The spec holds Requirements (RQ<nn>), Acceptance Scenarios (AC<nn>) that prove them, and Decisions (DN<nn>),
// each with an Answer: and a Basis: line. The log holds what the grill examined (Concerns), what the repository
// settled (Findings rows, DF<nn>) and the reasoning behind each decision (Decision Bases).

import { Fences } from '../core/fences.ts';
import { trim } from '../core/text.ts';

/** The ID prefixes of the spec's requirements, scenarios and decisions, and of the log's findings rows. */
export const ID_PREFIXES = ['RQ', 'AC', 'DN', 'DF'] as const;

/** "- **RQ01:** text", its ID and its text captured. */
const REQUIREMENT_ENTRY = /^- \*\*(RQ[0-9]+):\*\*[ \t]*(.*)$/;
/** "- **AC01:**", its ID captured. */
const SCENARIO_ENTRY = /^- \*\*(AC[0-9]+):\*\*/;
/** "- **DN01:** question", its ID and its question captured. */
const DECISION_ENTRY = /^- \*\*(DN[0-9]+):\*\*[ \t]*(.*)$/;
/** "| DF01 |": a row of the log's Findings table. */
const FINDING_ROW = /^\|[ \t]*DF[0-9]+[ \t]*\|/;

export interface Doc {
  name: string;
  lines: string[];
}

/** One DN<nn> entry of the spec. */
interface Decision {
  id: string;
  question: string;
  /** The section the entry sits under; it belongs under "## Decisions". */
  section: string;
  /** Line numbers, from 1, of the entry's first and last line. */
  start: number;
  end: number;
  answers: number;
  bases: number;
  answer: string;
  /** decided, must-decide, assumed or deferred; empty when the Basis starts with none of them. */
  basis: string;
  /** What follows the basis word: who chose and when, or what is missing. */
  why: string;
}

interface Requirement { id: string; text: string }
interface Scenario {
  id: string;
  proves: string;
  /** The "## " heading above it as written, spaces after it kept. */
  heading: string;
}
interface Concern { name: string; verdict: string; why: string }
interface FindingRow { id: string; question: string; answer: string; evidence: string }
interface DecisionBase { id: string; text: string }

export interface Design {
  specSections: string[];
  requirements: Requirement[];
  scenarios: Scenario[];
  decisions: Decision[];
  /** The file names linked under "## Design Artifacts". */
  artifacts: string[];
  artifactsNone: boolean;
  affectedModules: boolean;
  /** A DF<nn> table row outside the log. */
  strayFinding: boolean;
  /** Source files named in a design artifact, each once. */
  sourceFiles: string[];
  log: DesignLog | null;
}

export interface DesignLog {
  sections: string[];
  grilled: boolean;
  grillDesign: boolean;
  grillFrontend: boolean;
  concerns: Concern[];
  findings: FindingRow[];
  bases: DecisionBase[];
}

export const BASES = ['assumed', 'decided', 'deferred', 'must-decide'];


/**
 * Extensions of source files. A design artifact that names one states a plan-level fact. Contract formats -
 * yaml, json, proto - are not here: a shared schema is a design fact.
 */
const SOURCE_EXTENSIONS = new Set(['c', 'cc', 'cpp', 'cxx', 'h', 'hh', 'hpp', 'hxx', 'ts', 'tsx', 'js', 'jsx', 'mjs',
  'java', 'kt', 'py', 'go', 'rs', 'cs', 'rb', 'php', 'swift', 'scala', 'dart', 'lua', 'ex', 'exs', 'erl', 'hrl', 'fs',
  'fsx', 'vb', 'vue', 'svelte', 'astro', 'css', 'scss', 'html', 'xml', 'gradle', 'toml', 'sql', 'sh', 'bash', 'zsh',
  'ps1']);

/** A line with something other than spaces and tabs on it. */
const hasText = (line: string): boolean => /[^ \t]/.test(line);

/** Reads the spec, the artifacts it links (those that exist) and the log, if there is one. */
export function parseDesign(spec: Doc, artifacts: Doc[], log: Doc | null): Design {
  return addArtifactsAndLog(parseSpec(spec), artifacts, log);
}

/** The spec alone: no source files named, no log. */
export function parseSpec(spec: Doc): Design {
  const reader = new SpecReader();
  const fences = new Fences();
  spec.lines.forEach((line, i) => {
    // A file quotes its own entry format; bullets inside a fence are examples, not entries.
    if (!fences.consume(line, i + 1)) reader.read(line, i + 1);
  });
  return reader.end();
}

/** Adds to a spec just read what its artifacts and its log hold. */
export function addArtifactsAndLog(design: Design, artifacts: Doc[], log: Doc | null): Design {
  const seen = new Set<string>();
  for (const a of artifacts) readArtifact(a.lines, design, seen);
  if (log) design.log = readLog(log.lines);
  return design;
}

/**
 * Reads the spec one line at a time, fences already skipped. Each kind of line is read where it may sit; a line
 * read as one kind is not read as another.
 */
class SpecReader {
  private readonly d: Design = {
    specSections: [], requirements: [], scenarios: [], decisions: [], artifacts: [], artifactsNone: false,
    affectedModules: false, strayFinding: false, sourceFiles: [], log: null,
  };

  private section = '';
  private heading = '';
  private entry: Decision | null = null;
  private scenario: Scenario | null = null;
  /** The last line that belongs to what is being read; an entry ends there. */
  private lastContent = 0;

  read(line: string, n: number): void {
    if (line.startsWith('## ')) {
      this.startSection(line);
      this.lastContent = n;
      return;
    }
    if (line.startsWith('**Affected Modules:**')) this.d.affectedModules = true;
    if (this.section === '## Design Artifacts' && this.artifactLine(line)) return;
    if (this.requirement(line) || this.scenarioEntry(line) || this.provesLine(line) || this.decision(line, n)
      // Answer and Basis are nested under their entry. A flat one is still read: the indentation is a
      // rendering rule, and an older file must not stop parsing because of it.
      || (this.entry && readAnswerOrBasis(this.entry, line))) {
      this.lastContent = n;
      return;
    }
    // A findings table left outside the log belongs to the log.
    if (FINDING_ROW.test(line)) this.d.strayFinding = true;
    this.otherLine(line, n);
  }

  end(): Design {
    this.closeEntry();
    return this.d;
  }

  private closeEntry(): void {
    if (this.entry) this.entry.end = this.lastContent;
    this.entry = null;
  }

  private startSection(line: string): void {
    this.closeEntry();
    this.section = trim(line);
    this.heading = line;
    this.d.specSections.push(this.section);
  }

  /** "None." or a link. Neither ends an entry or counts as its content. */
  private artifactLine(line: string): boolean {
    if (/^None\.[ \t]*$/.test(line)) {
      this.d.artifactsNone = true;
      return true;
    }
    const link = /^- \[[^\]]+\]\(([^)]+)\)/.exec(line)?.[1];
    if (link === undefined) return false;
    this.d.artifacts.push(link);
    return true;
  }

  private requirement(line: string): boolean {
    const [, id, text] = REQUIREMENT_ENTRY.exec(line) ?? [];
    if (this.section !== '## Requirements' || id === undefined || text === undefined) return false;
    this.d.requirements.push({ id, text: trim(text) });
    return true;
  }

  private scenarioEntry(line: string): boolean {
    const id = SCENARIO_ENTRY.exec(line)?.[1];
    if (this.section !== '## Acceptance Scenarios' || id === undefined) return false;
    this.scenario = { id, proves: '', heading: this.heading };
    this.d.scenarios.push(this.scenario);
    return true;
  }

  /** The Proves: line under the last scenario read, in whatever section it sits. */
  private provesLine(line: string): boolean {
    const proves = /^[ \t]*- Proves:[ \t]*(.*)$/.exec(line)?.[1];
    if (!this.scenario || proves === undefined) return false;
    this.scenario.proves = trim(proves);
    return true;
  }

  /** A DN<nn> line, in any section: it closes the entry before it. */
  private decision(line: string, n: number): boolean {
    const [, id, text] = DECISION_ENTRY.exec(line) ?? [];
    if (id === undefined || text === undefined) return false;
    this.closeEntry();
    this.entry = {
      id, question: trim(text), section: this.section, start: n, end: n,
      answers: 0, bases: 0, answer: '', basis: '', why: '',
    };
    this.d.decisions.push(this.entry);
    return true;
  }

  /**
   * An entry extends over its own indented lines only. A top-level line ends it, so `show` never prints the prose
   * that follows the last entry.
   */
  private otherLine(line: string, n: number): void {
    if (this.entry && /^[ \t]+[^ \t]/.test(line)) {
      this.lastContent = n;
      return;
    }
    if (this.entry && hasText(line)) this.closeEntry();
    if (hasText(line)) this.lastContent = n;
  }
}

/** Reads an "- Answer:" or "- Basis:" line into the entry. False when the line is neither. */
function readAnswerOrBasis(entry: Decision, line: string): boolean {
  const answer = /^[ \t]*- Answer:[ \t]*(.*)$/.exec(line)?.[1];
  if (answer !== undefined) {
    entry.answers++;
    entry.answer = trim(answer);
    return true;
  }
  const basis = /^[ \t]*- Basis:[ \t]*(.*)$/.exec(line)?.[1];
  if (basis === undefined) return false;
  const raw = trim(basis);
  entry.bases++;
  entry.basis = BASES.find((b) => raw.startsWith(b)) ?? '';
  entry.why = entry.basis ? stripDash(raw.slice(entry.basis.length)) : raw;
  return true;
}

/** "— who, when" → "who, when". A hyphen serves as the dash too. */
function stripDash(s: string): string {
  s = trim(s);
  if (s.startsWith('—') || s.startsWith('-')) s = s.slice(1);
  return trim(s);
}

/** A design artifact: only whether it names a source file, and whether it holds a findings row. */
function readArtifact(lines: string[], d: Design, seen: Set<string>): void {
  const fences = new Fences();
  for (const [i, line] of lines.entries()) {
    if (fences.consume(line, i + 1) || line.startsWith('## ')) continue;
    if (FINDING_ROW.test(line)) d.strayFinding = true;
    // Link targets and backticked tokens alike: [Foo](../src/Foo.java) and `Foo.java` name the same file.
    for (const [, token] of [...line.matchAll(/\]\(([^)]*)\)/g), ...line.matchAll(/`([^`]+)`/g)]) {
      if (token === undefined) continue;
      const file = sourceFile(token);
      if (file && !seen.has(file)) { seen.add(file); d.sourceFiles.push(file); }
    }
  }
}

/** The token as a file name when it names a source file, without any #anchor; null otherwise. */
function sourceFile(token: string): string | null {
  if (/[ \t]/.test(token)) return null;
  const file = token.replace(/#.*$/, '');
  const ext = /\.([A-Za-z]+)$/.exec(file)?.[1];
  return ext !== undefined && SOURCE_EXTENSIONS.has(ext.toLowerCase()) ? file : null;
}

function readLog(lines: string[]): DesignLog {
  const log: DesignLog = {
    sections: [], grilled: false, grillDesign: false, grillFrontend: false, concerns: [], findings: [], bases: [],
  };
  let section = '';
  const fences = new Fences();
  for (const [i, line] of lines.entries()) {
    if (fences.consume(line, i + 1)) continue;
    if (line.startsWith('## ')) {
      section = trim(line);
      log.sections.push(section);
      continue;
    }
    if (section === '## Concerns') {
      // "Grilled (<date>): grill-design" names the grills that ran.
      if (line.includes('Grilled (')) {
        log.grilled = true;
        if (line.includes('grill-design')) log.grillDesign = true;
        if (line.includes('grill-frontend')) log.grillFrontend = true;
      }
      if (line.startsWith('|')) {
        const name = cell(line, 1).toLowerCase();
        // The header row and the separator row are not concerns.
        if (name !== '' && name !== 'concern' && !/^:?-+:?$/.test(name)) {
          log.concerns.push({ name, verdict: cell(line, 2), why: cell(line, 3) });
        }
        continue;
      }
    }
    if (section === '## Findings' && FINDING_ROW.test(line)) {
      log.findings.push({ id: cell(line, 1), question: cell(line, 2), answer: cell(line, 3), evidence: cell(line, 4) });
      continue;
    }
    const [, id, text] = DECISION_ENTRY.exec(line) ?? [];
    if (section === '## Decision Bases' && id !== undefined && text !== undefined) {
      log.bases.push({ id, text: trim(text) });
    }
  }
  return log;
}

/** The n-th cell (from 1) of a table row, without bold and surrounding spaces. */
function cell(line: string, n: number): string {
  const s = line.replace(/^[ \t]*\|/, '').replace(/\|[ \t]*$/, '');
  const part = s.split('|')[n - 1];
  return part === undefined ? '' : trim(part.replace(/\*/g, ''));
}

/** Empty, a dash, TBD or N/A: a value nobody filled in. */
export function unfilled(value: string): boolean {
  const v = trim(value);
  return v === '' || v === '-' || v === '—' || v.toUpperCase() === 'TBD' || v.toUpperCase() === 'N/A';
}

/** The decisions of a spec still must-decide. */
export function openDecisions(spec: Doc): Decision[] {
  return parseDesign(spec, [], null).decisions.filter((e) => e.basis === 'must-decide');
}
