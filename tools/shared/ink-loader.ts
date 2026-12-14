import fs from 'node:fs';
import path from 'node:path';
import { Compiler, CompilerOptions, type Story } from 'inkjs/full';

export interface InkIncludeError {
  code: 'INK_INCLUDE_MISSING' | 'INK_INCLUDE_CYCLE';
  file: string;
  line: number;
  message: string;
}

export interface InkSourceFile {
  relPath: string;
  absPath: string;
  source: string;
}

export interface InkCollectResult {
  files: InkSourceFile[];
  includeErrors: InkIncludeError[];
}

export interface InkCompileErrorItem {
  file: string;
  line?: number;
  message: string;
}

export interface InkCompileResult {
  story: Story | null;
  storyJsonText: string;
  includedFiles: string[];
  errors: InkCompileErrorItem[];
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

/**
 * Strip `//` line comments and `/* ... * /` block comments while preserving
 * exact line numbers and character offsets.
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

export function collectInkSources(entryPath: string): InkCollectResult {
  const absEntry = path.resolve(entryPath);
  const entryDir = path.dirname(absEntry);
  const files: InkSourceFile[] = [];
  const includeErrors: InkIncludeError[] = [];
  const visited = new Set<string>();
  const stack = new Set<string>();

  const visit = (absFile: string, relFile: string) => {
    const normAbs = path.resolve(absFile);
    if (visited.has(normAbs)) return;
    visited.add(normAbs);
    stack.add(normAbs);

    const source = fs.readFileSync(normAbs, 'utf8');
    files.push({ relPath: toPosix(relFile), absPath: normAbs, source });

    const clean = stripInkCommentsPreserveLines(source);
    const lines = clean.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^\s*INCLUDE\s+(.+?)\s*$/);
      if (!m) continue;
      const rawTarget = m[1].replace(/^["']|["']$/g, '').trim();
      const targetAbs = path.resolve(entryDir, rawTarget);
      if (targetAbs !== entryDir && !targetAbs.startsWith(entryDir + path.sep)) {
        includeErrors.push({
          code: 'INK_INCLUDE_MISSING',
          file: toPosix(relFile),
          line: i + 1,
          message: `INCLUDE 路径越界: "${rawTarget}"`,
        });
        continue;
      }
      const targetRel = toPosix(path.relative(entryDir, targetAbs));
      if (stack.has(targetAbs)) {
        includeErrors.push({
          code: 'INK_INCLUDE_CYCLE',
          file: toPosix(relFile),
          line: i + 1,
          message: `检测到循环 INCLUDE: "${targetRel}"`,
        });
        continue;
      }
      if (!fs.existsSync(targetAbs)) {
        includeErrors.push({
          code: 'INK_INCLUDE_MISSING',
          file: toPosix(relFile),
          line: i + 1,
          message: `找不到被 INCLUDE 的文件: "${targetRel}"`,
        });
        continue;
      }
      visit(targetAbs, targetRel);
    }

    stack.delete(normAbs);
  };

  if (fs.existsSync(absEntry)) {
    visit(absEntry, path.basename(absEntry));
  }

  return { files, includeErrors };
}

function parseCompilerError(errText: string, defaultFile: string): InkCompileErrorItem {
  const withFile = errText.match(/'([^']+)'\s+line\s+(\d+)/i);
  if (withFile) {
    return {
      file: toPosix(withFile[1]),
      line: Number.parseInt(withFile[2], 10),
      message: errText,
    };
  }
  const lineOnly = errText.match(/line\s+(\d+)/i);
  return {
    file: defaultFile,
    line: lineOnly ? Number.parseInt(lineOnly[1], 10) : undefined,
    message: errText,
  };
}

export function compileInkEntry(entryPath: string): InkCompileResult {
  const absEntry = path.resolve(entryPath);
  const entryDir = path.dirname(absEntry);
  const entryName = path.basename(absEntry);
  const includedAbs = new Set<string>([absEntry]);

  const entrySource = fs.readFileSync(absEntry, 'utf8');
  const fileHandler = {
    ResolveInkFilename: (filename: string) => {
      const clean = filename.replace(/^["']|["']$/g, '').trim();
      const target = path.resolve(entryDir, clean);
      if ((target !== entryDir && !target.startsWith(entryDir + path.sep)) || !fs.existsSync(target)) {
        throw new Error(`Cannot locate '${clean}'`);
      }
      includedAbs.add(target);
      return toPosix(path.relative(entryDir, target));
    },
    LoadInkFileContents: (filename: string) => {
      const target = path.resolve(entryDir, filename);
      includedAbs.add(target);
      return fs.readFileSync(target, 'utf8');
    },
  };

  const options = new CompilerOptions(entryName, [], false, null, fileHandler);
  const compiler = new Compiler(entrySource, options);
  let story: Story | null = null;
  let compileException: string | null = null;

  try {
    story = compiler.Compile();
  } catch (err) {
    compileException = err instanceof Error ? err.message : String(err);
  }

  const errors: InkCompileErrorItem[] = (compiler.errors as string[]).map((e: string) =>
    parseCompilerError(e, entryName),
  );
  if (errors.length === 0 && compileException) {
    errors.push(parseCompilerError(compileException, entryName));
  }

  const storyJsonText = errors.length === 0 && story ? (story.ToJson() ?? '') : '';
  return {
    story,
    storyJsonText,
    includedFiles: [...includedAbs],
    errors,
  };
}
