export interface InkExternalDecl {
  name: string;
  line: number;
  column: number;
}

export interface InkKnotDecl {
  name: string;
  line: number;
  column: number;
}

export interface InkFunctionCall {
  fn: string;
  args: string[];
  line: number;
  column: number;
  knot?: string;
}

export interface InkTagRef {
  key: string;
  value: string;
  raw: string;
  line: number;
  column: number;
  knot?: string;
}

export interface InkLineRef {
  line: number;
  column: number;
  knot?: string;
}

export interface InkDivertRef {
  target: string;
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
]);

/**
 * Strip `//` line comments and `/* ... * /` block comments while preserving
 * exact line numbers and character offsets (replacing stripped characters with spaces).
 */
export function stripInkCommentsPreserveLines(source: string): string {
  const out: string[] = [];
  const len = source.length;
  let i = 0;
  let inString = false;

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    if (inString) {
      out.push(ch);
      if (ch === '\\' && i + 1 < len) {
        out.push(next);
        i += 2;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      i++;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out.push(ch);
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      out.push(' ', ' ');
      i += 2;
      while (i < len && source[i] !== '\n' && source[i] !== '\r') {
        out.push(' ');
        i++;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      out.push(' ', ' ');
      i += 2;
      while (i < len) {
        if (source[i] === '*' && i + 1 < len && source[i + 1] === '/') {
          out.push(' ', ' ');
          i += 2;
          break;
        }
        out.push(source[i] === '\n' || source[i] === '\r' ? source[i] : ' ');
        i++;
      }
      continue;
    }

    out.push(ch);
    i++;
  }

  return out.join('');
}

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

export function analyzeInkSource(source: string): InkAnalysisResult {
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
      knots.set(activeKnot, { name: activeKnot, line: lineNo, column: col });
    }
    lineKnot[lineNo] = activeKnot;

    const extMatch = text.match(/^\s*EXTERNAL\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/);
    if (extMatch) {
      externals.push({
        name: extMatch[1],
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
