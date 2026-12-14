import type { HeadlessModuleHooks } from '../../core/engine/module-hooks.ts';
import type { PuzzleRequest } from '../../core/engine/types.ts';

export function parsePuzzleTag(
  raw: string,
  getPreset?: (id: string) => Omit<PuzzleRequest, 'resolve'> | undefined,
): Omit<PuzzleRequest, 'resolve'> | null {
  const trimmed = raw.trim();
  if (trimmed.startsWith('preset:')) {
    const presetId = trimmed.slice('preset:'.length).trim();
    return presetId ? getPreset?.(presetId) ?? null : null;
  }

  const parts = trimmed.split(';;').map((s) => s.trim());
  if (parts.length < 7) return null;
  const mode = parts[0] as PuzzleRequest['mode'];
  if (mode !== 'symbols' && mode !== 'code' && mode !== 'keypad' && mode !== 'safe') {
    return null;
  }

  const [, rawAnswer, optionsCsv, title, hint, okKnot, failKnot] = parts;
  const answer =
    mode === 'code' || mode === 'keypad' ? rawAnswer : rawAnswer.replaceAll('/', '|');

  return {
    mode,
    answer,
    options: optionsCsv.split(',').map((s) => s.trim()).filter(Boolean),
    title,
    hint: hint || undefined,
    okKnot,
    failKnot,
  };
}

export const puzzleLockHooks: HeadlessModuleHooks = {
  id: 'puzzle-lock',
  version: '1.1.0',
  inkTags: {
    puzzle: async (value, ctx) => {
      const req = parsePuzzleTag(value, ctx.getPuzzlePreset);
      if (!req) return;
      const ok = await ctx.openPuzzle(req);
      ctx.jumpToKnot(ok ? req.okKnot : req.failKnot);
    },
  },
};
