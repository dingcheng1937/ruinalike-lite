import {
  collectInkSources,
  stripInkCommentsPreserveLines,
  type InkIncludeError,
} from '../shared/ink-loader.ts';

export { stripInkCommentsPreserveLines };

export interface InkExternalDecl {
  name: string;
  file?: string;
  line: number;
  column: number;
}

export interface InkKnotDecl {
  name: string;
  file?: string;
  line: number;
  column: number;
}

export interface InkFunctionCall {
  fn: string;
  args: string[];
  file?: string;
  line: number;
  column: number;
  knot?: string;
}

export interface InkTagRef {
  key: string;
  value: string;
  raw: string;
  file?: string;
  line: number;
  column: number;
  knot?: string;
}

export interface InkLineRef {
  file?: string;
  line: number;
  column: number;
  knot?: string;
}

export interface InkDivertRef {
  target: string;
  file?: string;
  line: number;
  column: number;
  knot?: string;
}

export interface InkAnalysisResult {
  externals: InkExternalDecl[];
  knots: Map<string, InkKnotDecl>;
  calls: InkFunctionCall[];
  tags: InkTagRef[];
  diverts: InkDivertRef[];
  forbiddenEnds: InkLineRef[];
  includeErrors?: InkIncludeError[];
}

const TRACKED_FUNCTIONS = new Set([
  'has_item',
  'add_item',
  'remove_item',
  'has_flag',
  'set_flag',
  'add_flag',
  'start_quest',
  'complete_quest',
  'start_objective',
  'complete_objective',
  'has_file',
  'unlock_file',
  'get_hp',
  'damage_hp',
  'heal_hp',
  'has_case_item',
  'grant_case_item',
  'unlock_case_cells',
  'combat_is_cleared',
  'combat_remaining_enemies',
  'combat_get_ammo',
  'combat_get_knife',
  'combat_add_ammo',
  'combat_repair_knife',
  'combat_reset_run',
]);

function buildLineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n') {
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToLineCol(lineStarts: number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const lineIdx = Math.max(0, hi);
  return {
    line: lineIdx + 1,
    column: offset - lineStarts[lineIdx] + 1,
  };
}

function parseCallArgs(rawArgs: string): string[] {
  const args: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < rawArgs.length; i++) {
    const ch = rawArgs[i];
    if (inQuotes) {
      if (ch === '\\' && i + 1 < rawArgs.length) {
        cur += rawArgs[i + 1];
        i++;
        continue;
      }
      if (ch === '"') {
        inQuotes = false;
        continue;
      }
      cur += ch;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ',') {
      args.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim().length > 0 || args.length > 0) {
    args.push(cur.trim());
  }
  return args;
}

export function analyzeInkSource(source: string, file = 'story.ink'): InkAnalysisResult {
  const clean = stripInkCommentsPreserveLines(source);
  const lineStarts = buildLineStarts(clean);
  const lines = clean.split(/\r?\n/);

  const externals: InkExternalDecl[] = [];
  const knots = new Map<string, InkKnotDecl>();
  const calls: InkFunctionCall[] = [];
  const tags: InkTagRef[] = [];
  const diverts: InkDivertRef[] = [];
  const forbiddenEnds: InkLineRef[] = [];

  // Track which knot owns each line (1-based)
  const lineKnot: Array<string | undefined> = Array.from({ length: lines.length + 1 }, () => undefined);
  let activeKnot: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const text = lines[i];

    const knotMatch = text.match(/^\s*={2,}\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*=*\s*$/);
    if (knotMatch) {
      activeKnot = knotMatch[1];
      const col = text.indexOf(activeKnot) + 1;
      knots.set(activeKnot, { name: activeKnot, file, line: lineNo, column: col });
    }
    lineKnot[lineNo] = activeKnot;

    const extMatch = text.match(/^\s*EXTERNAL\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/);
    if (extMatch) {
      externals.push({
        name: extMatch[1],
        file,
        line: lineNo,
        column: text.indexOf(extMatch[1]) + 1,
      });
    }

    // Tags on non-logic lines (# key: value or # returnToMap)
    const trimmed = text.trim();
    if (trimmed.startsWith('#')) {
      const hashIdx = text.indexOf('#');
      const rawTag = text.slice(hashIdx + 1).trim();
      const colonIdx = rawTag.indexOf(':');
      const key = (colonIdx === -1 ? rawTag : rawTag.slice(0, colonIdx)).trim();
      const value = colonIdx === -1 ? '' : rawTag.slice(colonIdx + 1).trim();
      tags.push({
        key,
        value,
        raw: rawTag,
        file,
        line: lineNo,
        column: hashIdx + 1,
        knot: activeKnot,
      });
    }

    // Check forbidden `-> END`
    const endRe = /->\s*END\b/g;
    let endMatch: RegExpExecArray | null;
    while ((endMatch = endRe.exec(text)) !== null) {
      forbiddenEnds.push({
        file,
        line: lineNo,
        column: endMatch.index + 1,
        knot: activeKnot,
      });
    }

    // Check diverts `-> target` (excluding DONE/END)
    const divertRe = /->\s*([a-zA-Z_][a-zA-Z0-9_]*)(?:\.([a-zA-Z_][a-zA-Z0-9_]*))?/g;
    let divMatch: RegExpExecArray | null;
    while ((divMatch = divertRe.exec(text)) !== null) {
      const target = divMatch[1];
      if (target === 'DONE' || target === 'END') continue;
      diverts.push({
        target,
        file,
        line: lineNo,
        column: divMatch.index + 1,
        knot: activeKnot,
      });
    }
  }

  // Scan tracked function calls across cleaned source (supports single/multi-line calls)
  const callRe = /\b([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^()]*)\)/g;
  let callMatch: RegExpExecArray | null;
  while ((callMatch = callRe.exec(clean)) !== null) {
    const fn = callMatch[1];
    if (!TRACKED_FUNCTIONS.has(fn)) continue;
    const pos = offsetToLineCol(lineStarts, callMatch.index);
    // Skip EXTERNAL declaration lines themselves
    const lineText = lines[pos.line - 1] ?? '';
    if (/^\s*EXTERNAL\b/.test(lineText)) continue;

    calls.push({
      fn,
      args: parseCallArgs(callMatch[2]),
      file,
      line: pos.line,
      column: pos.column,
      knot: lineKnot[pos.line],
    });
  }

  return {
    externals,
    knots,
    calls,
    tags,
    diverts,
    forbiddenEnds,
  };
}

export function analyzeInkProject(entryPath: string): InkAnalysisResult {
  const { files, includeErrors } = collectInkSources(entryPath);
  const externals: InkExternalDecl[] = [];
  const knots = new Map<string, InkKnotDecl>();
  const calls: InkFunctionCall[] = [];
  const tags: InkTagRef[] = [];
  const diverts: InkDivertRef[] = [];
  const forbiddenEnds: InkLineRef[] = [];

  for (const file of files) {
    const part = analyzeInkSource(file.source, file.relPath);
    externals.push(...part.externals);
    for (const [k, v] of part.knots) {
      if (!knots.has(k)) knots.set(k, v);
    }
    calls.push(...part.calls);
    tags.push(...part.tags);
    diverts.push(...part.diverts);
    forbiddenEnds.push(...part.forbiddenEnds);
  }

  return {
    externals,
    knots,
    calls,
    tags,
    diverts,
    forbiddenEnds,
    includeErrors,
  };
}
