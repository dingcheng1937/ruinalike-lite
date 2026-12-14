import type { HeadlessModuleHooks } from '../../core/engine/module-hooks.ts';
import type { PuzzleRequest } from '../../core/engine/types.ts';

export function parsePuzzleTag(raw: string): Omit<PuzzleRequest, 'resolve'> | null {
  const parts = raw.split(';;').map((s) => s.trim());
  if (parts.length < 7) return null;
  const mode = parts[0] as 'symbols' | 'code' | 'safe';
  if (mode !== 'symbols' && mode !== 'code' && mode !== 'safe') return null;

  const [, rawAnswer, optionsCsv, title, hint, okKnot, failKnot] = parts;
  const answer = mode === 'code' ? rawAnswer : rawAnswer.replaceAll('/', '|');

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
  version: '1.0.0',
  inkTags: {
    puzzle: async (value, ctx) => {
      const req = parsePuzzleTag(value);
      if (!req) return;
      const ok = await ctx.openPuzzle(req);
      ctx.jumpToKnot(ok ? req.okKnot : req.failKnot);
    },
  },
};
