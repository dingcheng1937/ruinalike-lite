import type { HeadlessModuleHooks } from '../../core/engine/module-hooks.ts';

const HP_FLAG = 'status.hp';

function clampHp(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

export const statusResourceHooks: HeadlessModuleHooks = {
  id: 'status-resource',
  version: '1.0.0',
  externalFunctions: {
    get_hp: {
      lookaheadSafe: true,
      handler: (ctx) => ctx.getFlagNumber(HP_FLAG) || 100,
    },
    damage_hp: {
      lookaheadSafe: false,
      handler: (ctx, amount) => {
        const cur = ctx.getFlagNumber(HP_FLAG) || 100;
        const delta = Math.max(0, Number(amount ?? 0));
        const next = clampHp(cur - delta);
        ctx.setFlag(HP_FLAG, next);
        if (delta > 0) ctx.flash?.('red');
        return next;
      },
    },
    heal_hp: {
      lookaheadSafe: false,
      handler: (ctx, amount) => {
        const cur = ctx.getFlagNumber(HP_FLAG);
        const delta = Math.max(0, Number(amount ?? 0));
        const next = clampHp(cur + delta);
        ctx.setFlag(HP_FLAG, next);
        if (delta > 0) ctx.flash?.('blue');
        return next;
      },
    },
  },
};
