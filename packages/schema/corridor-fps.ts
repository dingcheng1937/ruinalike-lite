import { z } from 'zod';
const id = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]*$/);
const text = z.string().min(1),
  p = z.number().positive(),
  n = z.number().nonnegative(),
  count = z.int().positive();
export const CorridorRoomSchema = z
  .strictObject({
    halfWidth: p,
    backwardLimit: z.number().negative(),
    forwardWall: p,
    ceilingH: p,
    canEvacuate: z.boolean(),
    crossPassageZ: z.number().optional(),
    covers: z.array(
      z.strictObject({
        bay: z.int().nonnegative(),
        x: z.number(),
        z: z.number(),
        half: p,
        height: p,
      }),
    ),
  })
  .superRefine((r, c) => {
    if (
      r.crossPassageZ !== undefined &&
      (r.crossPassageZ <= r.backwardLimit || r.crossPassageZ >= r.forwardWall)
    )
      c.addIssue({
        code: 'custom',
        path: ['crossPassageZ'],
        message: '联络门必须在两条判定线之间',
      });
    const bays = new Set<number>();
    r.covers.forEach((b, i) => {
      if (bays.has(b.bay))
        c.addIssue({ code: 'custom', path: ['covers', i, 'bay'], message: '重复的掩体编号' });
      bays.add(b.bay);
      if (
        Math.abs(b.x) + b.half > r.halfWidth ||
        b.height > r.ceilingH ||
        b.z - b.half < r.backwardLimit ||
        b.z + b.half > r.forwardWall ||
        (Math.abs(b.x) < b.half + 0.3 && Math.abs(b.z) < b.half + 0.3)
      )
        c.addIssue({ code: 'custom', path: ['covers', i], message: '掩体越界或覆盖出生点' });
    });
  });
const meleeAction = z.strictObject({
  reach: p.max(6),
  wallReach: p.max(6),
  coneHalfAngleDeg: p.max(90),
  sweepSteps: count.max(33),
  damage: count,
  stance: n,
  push: n.max(3),
  hitCost: count,
  missCost: z.int().nonnegative(),
  hitstopMs: z.int().min(0).max(120),
  recoveryMs: count.max(2000),
  pierceFalloff: z.array(p.max(1)).max(2),
});
const meleeProfile = z.strictObject({
  kind: z.enum(['knife', 'axe', 'pipe']),
  light: meleeAction,
  heavy: meleeAction,
  parryWindowMs: count.max(600),
  guardCost: count,
  parryCost: count,
});
export type MeleeProfile = z.infer<typeof meleeProfile>;
export const CorridorEnemySchema = z.strictObject({
  id,
  name: text,
  maxHp: count,
  maxStance: p,
  speed: n,
  range: p,
  damage: count,
  windupMs: count,
  meleeWeapon: id.optional(),
  restMs: count,
  ranged: z.boolean(),
  elite: z.boolean(),
  hidden: z.boolean(),
  parts: z.array(z.enum(['body', 'legs', 'head', 'hand', 'weak', 'shell'])).min(1),
  limbBreakHits: count.optional(),
  regenPerSec: p.optional(),
  maxShield: p.optional(),
  shieldRegenDelayMs: count.optional(),
  enrageAtRatio: p.max(1).optional(),
});
export const CorridorWeaponSchema = z
  .strictObject({
    id,
    name: text,
    short: text,
    badge: text,
    tab: z.union([z.literal(0), z.literal(1)]),
    paradigm: z.enum(['hitscan', 'projectile', 'melee']),
    optic: z.enum(['iron', 'holo', 'ghost_ring', 'scope', 'ladder', 'knife', 'flashbang']),
    resType: z.enum(['ammo', 'durability', 'consumable']),
    magSize: count,
    reloadTime: n,
    rpm: p,
    auto: z.boolean(),
    damage: p,
    pellets: count,
    range: p,
    hipSpread: n,
    adsSpread: n,
    focusDuration: n,
    bloomPerShot: n,
    maxBloom: n,
    adsZoom: p,
    adsSpeed: p,
    recoilPitch: z.number(),
    recoilYaw: z.number(),
    shake: n,
    kickBack: n,
    swayAmp: n,
    ap: z.boolean(),
    pierce: z.boolean().optional(),
    shell: z.enum(['brass', '12g', '556', '338']).nullable(),
    hasLaser: z.boolean().optional(),
    flashColor: text,
    re4HandKind: z.enum(['shot', 'spread', 'knife']).nullable().optional(),
    ammoPool: z.enum(['pistol', 'shotgun', 'smg', 'rifle', 'grenade']).optional(),
    element: z.enum(['physical', 'fire']).optional(),
    caseItemId: id,
    melee: meleeProfile.optional(),
    caseAmmoId: z.enum(['pistol_round', 'shell_round', 'heavy_round']).optional(),
    recoilRecoveryMult: p.optional(),
    aoeRadius: p.optional(),
    info: z.strictObject({ tag: text, paradigm: text, ballistics: text, alt: text, feel: text }),
  })
  .superRefine((w, c) => {
    if (w.melee && w.paradigm !== 'melee')
      c.addIssue({ code: 'custom', path: ['melee'], message: '只有近战武器允许配置动作' });
    if (w.id !== w.caseItemId)
      c.addIssue({ code: 'custom', path: ['caseItemId'], message: '武器与手提箱物品共用 ID' });
    if ((w.resType === 'ammo') !== !!w.caseAmmoId)
      c.addIssue({ code: 'custom', path: ['caseAmmoId'], message: '仅枪械必须指定弹药' });
    if (
      (w.resType === 'durability') !== (w.paradigm === 'melee') ||
      (w.resType === 'consumable') !== (w.id === 'flare')
    )
      c.addIssue({ code: 'custom', path: ['resType'], message: '武器范式与资源类型不匹配' });
  });
const mutator = z.strictObject({
  id: z.enum(['blackout', 'red_alert', 'wet_conduit', 'cryo_leak', 'crossfire_axes']),
  name: text,
  tag: text,
  desc: text,
  atmosphere: z.enum(['standard', 'blackout', 'red_alert', 'cryo', 'storm']),
  headshotMult: p.optional(),
  enemySpeedMult: p.optional(),
  enemyStanceMult: p.optional(),
  overloadSplashMult: p.optional(),
  chillAddMult: p.optional(),
  shatterBonusMult: p.optional(),
  throwerRestMult: p.optional(),
  axeBonusAmmo: count.optional(),
  axeBonusMana: count.optional(),
});
export const CorridorClueSchema = z.strictObject({
  when: z.union([
    z.strictObject({ requireFlag: text }),
    z.strictObject({ requireFile: id }),
    z.strictObject({ requireItem: id }),
  ]),
  enemy: id,
  effect: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('reveal_weakpoint') }),
    z.strictObject({ kind: z.literal('disable_shield') }),
    z.strictObject({ kind: z.literal('damage_mult'), mult: p }),
    z.strictObject({ kind: z.literal('enable_part_break'), hits: count }),
  ]),
});
const wave = z.strictObject({
  label: text,
  desc: z.string().optional(),
  mutator: mutator.shape.id.optional(),
  enemies: z.array(z.strictObject({ enemy: id, distance: p })).min(1),
  props: z
    .array(
      z.strictObject({
        kind: z.enum(['barrel', 'electric_box']),
        distance: p,
        lane: z.union([z.literal(-1), z.literal(1)]),
      }),
    )
    .optional(),
});
export const CorridorEncounterSchema = z.strictObject({
  room: id,
  waves: z.array(wave).min(1),
  clueRules: z.array(CorridorClueSchema).optional(),
  supplies: z
    .array(z.strictObject({ item: id, count }))
    .optional()
    .describe('首次胜利后放入手提箱待整理区'),
  victoryKnot: id,
  evacuatedKnot: id,
  defeatedKnot: id,
});
export const CorridorFpsCatalogSchema = z
  .strictObject({
    rooms: z.record(id, CorridorRoomSchema),
    weapons: z.record(id, CorridorWeaponSchema),
    enemies: z.record(id, CorridorEnemySchema),
    mutators: z.record(id, mutator).optional(),
    encounters: z.record(id, CorridorEncounterSchema),
  })
  .superRefine((catalog, c) => {
    const issue = (path: (string | number)[], message: string) =>
      c.addIssue({ code: 'custom', path, message });
    for (const k of ['weapons', 'enemies', 'mutators'] as const)
      for (const [name, s] of Object.entries(catalog[k] ?? {}))
        if (s.id !== name) issue([k, name, 'id'], 'ID 与目录键不一致');
    for (const enemy of Object.values(catalog.enemies)) {
      if (enemy.meleeWeapon && catalog.weapons[enemy.meleeWeapon]?.paradigm !== 'melee')
        issue(['enemies', enemy.id, 'meleeWeapon'], '需要有效的近战武器');
    }
    if (!Object.values(catalog.weapons).some((w) => w.resType !== 'consumable'))
      issue(['weapons'], '至少需要一种枪械或刀具');
    if (Object.keys(catalog.weapons).length > 10) issue(['weapons'], '首轮最多 10 件武器');
    if (!Object.keys(catalog.encounters).length) issue(['encounters'], '至少需要一场遭遇');
    for (const [key, enc] of Object.entries(catalog.encounters)) {
      const path = ['encounters', key];
      if (!Object.hasOwn(catalog.rooms, enc.room)) issue([...path, 'room'], '未知房型 ' + enc.room);
      const targets = new Set<string>();
      enc.waves.forEach((w, i) => {
        const at = [...path, 'waves', i];
        if (w.mutator && !catalog.mutators?.[w.mutator])
          issue([...at, 'mutator'], '未知环境修正 ' + w.mutator);
        w.enemies.forEach(({ enemy }, j) => {
          targets.add(enemy);
          if (!Object.hasOwn(catalog.enemies, enemy))
            issue([...at, 'enemies', j, 'enemy'], '未知敌人 ' + enemy);
        });
      });
      enc.clueRules?.forEach((rule, i) => {
        const spec = catalog.enemies[rule.enemy];
        const at = [...path, 'clueRules', i, 'effect', 'kind'];
        if (spec && Object.hasOwn(catalog.enemies, rule.enemy)) {
          if (rule.effect.kind === 'disable_shield' && !spec.maxShield) issue(at, '目标没有护盾');
          if (rule.effect.kind === 'reveal_weakpoint' && !spec.parts.includes('weak'))
            issue(at, '目标没有弱点');
          if (
            rule.effect.kind === 'enable_part_break' &&
            !spec.parts.some((p) => p === 'hand' || p === 'legs')
          )
            issue(at, '目标没有可破坏部位');
        }
        if (!targets.has(rule.enemy))
          issue([...path, 'clueRules', i, 'enemy'], '遭遇中没有该敌人 ' + rule.enemy);
      });
    }
  });
export type CorridorFpsCatalog = z.infer<typeof CorridorFpsCatalogSchema>;
export type CorridorEncounter = z.infer<typeof CorridorEncounterSchema>;
export type CorridorClue = z.infer<typeof CorridorClueSchema>;
