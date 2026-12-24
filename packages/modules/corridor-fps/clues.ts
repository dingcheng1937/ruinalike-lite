import type { CorridorClue } from '../../schema/corridor-fps.ts';
import type { HeadlessModuleContext } from '../../core/engine/module-hooks.ts';
import type { FpsArenaEngine } from '../depth-combat/engine/fps-arena-engine.ts';

type Evidence = Pick<HeadlessModuleContext, 'hasFlag' | 'hasItem' | 'hasFile'>;
export function applyClues(arena: FpsArenaEngine, rules: CorridorClue[], ctx: Evidence) {
  const notices = new Set<string>();
  for (const rule of rules) {
    const { when, effect } = rule;
    const active =
      'requireFlag' in when
        ? ctx.hasFlag(when.requireFlag)
        : 'requireFile' in when
          ? ctx.hasFile?.(when.requireFile)
          : ctx.hasItem(when.requireItem, 1);
    if (!active) continue;
    for (const enemy of arena.livingEnemies) {
      if (enemy.spec.id !== rule.enemy) continue;
      const name = enemy.spec.name;
      switch (effect.kind) {
        case 'reveal_weakpoint':
          enemy.revealed = true;
          enemy.weakpointMarked = true;
          notices.add(name + ' · 弱点已标记');
          break;
        case 'disable_shield':
          enemy.shieldHp = enemy.shieldRegenTimerMs = 0;
          enemy.spec = { ...enemy.spec, maxShield: 0 };
          notices.add(name + ' · 护盾已解除');
          break;
        case 'damage_mult':
          enemy.damageTakenMult = (enemy.damageTakenMult ?? 1) * effect.mult;
          notices.add(name + ' · 伤害 ×' + effect.mult);
          break;
        case 'enable_part_break':
          enemy.spec = {
            ...enemy.spec,
            limbBreakHits: Math.min(effect.hits, enemy.spec.limbBreakHits ?? Infinity),
          };
          enemy.limbHits ??= { hand: 0, legs: 0 };
          notices.add(name + ' · 可破坏部位');
          break;
      }
    }
  }
  return [...notices];
}
