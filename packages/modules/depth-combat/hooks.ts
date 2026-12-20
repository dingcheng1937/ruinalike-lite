import { playTrack, type TrackResult } from './engine/track-result.ts';
import type { SerializedCaseState } from '../../shared/case/engine/case-board.ts';
import { playDuel } from './engine/duel.ts';
import type { HeadlessModuleContext, HeadlessModuleHooks } from '../../core/engine/module-hooks.ts';
import type { DepthEncounterDef, DepthWeaponId, GameBundle } from '../../schema/index.ts';
import { AttacheCaseBoard, type WeaponModMap } from '../../shared/case/engine/case-board.ts';
import { GRID_CASE_MODULE_ID } from '../../shared/case/id.ts';
import type {
  CombatMedicalItem,
  Tactics,
  DepthCombatResult,
  PersistedEnemySnapshot,
  WeaponAmmoState,
} from './engine/combat-engine.ts';

export const DEPTH_COMBAT_MODULE_ID = 'depth-combat';

export interface EncounterRuntimeState {
  covers?: Tactics['covers'];
  cleared: boolean;
  remainingEnemies: PersistedEnemySnapshot[] | null;
}

export interface DepthCombatPersistentState {
  combat?: import('./engine/belt.ts').CombatMemory;
  version: number;
  knifeDurability: number;
  ammo: Record<DepthWeaponId, WeaponAmmoState>;
  encounters: Record<string, EncounterRuntimeState>;
}

export interface DepthCombatRequest {
  combat?: DepthCombatPersistentState['combat'];
  archive?: string[];
  layout?: SerializedCaseState;
  controlBonus?: number;
  suppliesReceived?: { pistol: number; repair: number };
  report?: TrackResult;
  hasBarrier?: boolean;
  receipt?: DepthCombatResult;
  tactical?: Tactics;
  encounterId: string;
  encounter: DepthEncounterDef;
  playerHp: number;
  maxHp: number;
  knifeDurability: number;
  ammo: Record<DepthWeaponId, WeaponAmmoState>;
  availableWeapons: DepthWeaponId[];
  weaponMods?: Partial<WeaponModMap>;
  enemiesSnapshot: PersistedEnemySnapshot[] | null;
  medicalItems: CombatMedicalItem[];
}

interface HeadlessInteractionResponse {
  headless: true;
  stepOptions?: {
    combatOutcome?: 'victory' | 'evacuated' | 'defeated';
  };
}

function createInitialCombatState(bundle?: GameBundle): DepthCombatPersistentState {
  const defaults = bundle?.combat?.runDefaults;
  return {
    version: 1,
    knifeDurability: defaults?.knifeDurability ?? 100,
    ammo: {
      pistol: {
        mag: defaults?.startAmmo?.pistol?.mag ?? 10,
        reserve: defaults?.startAmmo?.pistol?.reserve ?? 24,
      },
      shotgun: {
        mag: defaults?.startAmmo?.shotgun?.mag ?? 6,
        reserve: defaults?.startAmmo?.shotgun?.reserve ?? 8,
      },
    },
    encounters: {},
  };
}

export function getCombatPersistentState(
  ctx: Pick<HeadlessModuleContext, 'getBundle' | 'getModuleState'>,
): DepthCombatPersistentState {
  const bundle = ctx.getBundle?.();
  const raw = ctx.getModuleState?.(DEPTH_COMBAT_MODULE_ID);
  if (!raw || typeof raw !== 'object') {
    return createInitialCombatState(bundle);
  }
  const parsed = raw as Partial<DepthCombatPersistentState>;
  const base = createInitialCombatState(bundle);
  return {
    version: 1,
    combat: parsed.combat,
    knifeDurability:
      typeof parsed.knifeDurability === 'number' ? parsed.knifeDurability : base.knifeDurability,
    ammo: {
      pistol: parsed.ammo?.pistol ? { ...parsed.ammo.pistol } : base.ammo.pistol,
      shotgun: parsed.ammo?.shotgun ? { ...parsed.ammo.shotgun } : base.ammo.shotgun,
    },
    encounters: parsed.encounters
      ? (JSON.parse(JSON.stringify(parsed.encounters)) as Record<string, EncounterRuntimeState>)
      : {},
  };
}

function collectMedicalItems(bundle: GameBundle, inv: Record<string, number>): CombatMedicalItem[] {
  const out: CombatMedicalItem[] = [];
  if (bundle.gridCase) {
    for (const def of Object.values(bundle.gridCase.items)) {
      if (def.type !== 'medical' || !def.healAmount || !def.exploreItemId) continue;
      const count = inv[def.exploreItemId] ?? 0;
      if (count > 0) {
        out.push({ id: def.exploreItemId, name: def.name, healAmount: def.healAmount, count });
      }
    }
    return out;
  }

  for (const [id, itemDef] of Object.entries(bundle.items.items)) {
    if (itemDef.kind !== 'consumable') continue;
    const count = inv[id] ?? 0;
    if (count > 0) {
      out.push({ id, name: itemDef.name, healAmount: 40, count });
    }
  }
  return out;
}

function resolveHeadlessCombat(
  req: DepthCombatRequest,
  bundle: GameBundle,
  stepOptions?: HeadlessInteractionResponse['stepOptions'],
): DepthCombatResult {
  const outcome = stepOptions?.combatOutcome ?? 'victory';
  if (req.encounter.track && bundle.gridCase) return playTrack(req, bundle.gridCase, outcome);
  if (req.encounter.duel) return playDuel(req, outcome);
  throw new Error('无头战斗需要可模拟的规则和对应装备配置');
}

export const depthCombatHooks: HeadlessModuleHooks = {
  id: DEPTH_COMBAT_MODULE_ID,
  version: '1.0.0',
  initModuleState: (bundle) => createInitialCombatState(bundle),
  inkTags: {
    combat: async (value, ctx) => {
      const trimmed = value.trim();
      if (!trimmed.startsWith('preset:')) return;
      const encounterId = trimmed.slice('preset:'.length).trim();
      const bundle = ctx.getBundle?.();
      const enc = bundle?.combat?.encounters?.[encounterId];
      if (!bundle || !enc) throw new Error('未知战斗遭遇 ' + encounterId);

      const persistent = getCombatPersistentState(ctx);
      const maxHp = bundle.combat?.runDefaults?.maxHp ?? 100;
      const curHp = Object.hasOwn(bundle.region.flags ?? {}, 'status.hp')
        ? ctx.getFlagNumber('status.hp')
        : maxHp;
      if (curHp <= 0) {
        ctx.jumpToKnot(enc.loseKnot);
        return;
      }

      const encState = persistent.encounters[encounterId];
      const inv = ctx.getInventory?.() ?? {};
      let layoutState: SerializedCaseState | undefined;
      if (enc.track && !bundle.gridCase) throw new Error('纵深战斗缺少手提箱配置');
      const supplies = !encState && enc.track ? enc.supplies : undefined;
      let suppliesReceived: DepthCombatRequest['suppliesReceived'];
      if (supplies) {
        const pistol = persistent.ammo.pistol;
        const rounds = Math.max(
          supplies.pistol ?? 0,
          (supplies.minimumPistol ?? 0) - pistol.mag - pistol.reserve,
        );
        const repair = Math.min(
          Math.max(supplies.repair ?? 0, (supplies.minimumKnife ?? 0) - persistent.knifeDurability),
          Math.max(0, 100 - persistent.knifeDurability),
        );
        pistol.reserve += rounds;
        persistent.knifeDurability += repair;
        suppliesReceived = { pistol: rounds, repair };
      }
      let portable = false;
      let weaponMods: Partial<WeaponModMap> | undefined;
      let availableWeapons: DepthWeaponId[] = ['pistol', 'shotgun'];
      if (bundle.gridCase) {
        const caseRaw = ctx.getModuleState?.(GRID_CASE_MODULE_ID);
        const board = AttacheCaseBoard.deserialize(caseRaw, bundle.gridCase);
        if (enc.track) {
          board.syncFromExploreInventory(inv);
          layoutState = board.serialize();
        }
        portable = board.placed.some((item) => item.id === 'portable_barrier');
        weaponMods = board.computeWeaponMods();
        const placed = board.getPlacedWeapons();
        if (placed.length > 0) availableWeapons = placed;
      }

      const layout = enc.layoutFlag ? ctx.getFlagNumber(enc.layoutFlag) : 0;
      const terrain = enc.startingCover
        ? 'fortified'
        : (['normal', 'open', 'volatile', 'fortified'] as const)[layout % 4];
      const req: DepthCombatRequest = {
        tactical: {
          startingCover: enc.startingCover,
          portable: portable && inv.portable_barrier > 0,
          covers: encState?.covers,
          terrain,
        },
        combat: persistent.combat,
        archive: Object.entries(enc.track?.enemies ?? {}).flatMap(([id, spec]) =>
          spec.intelFile && ctx.hasFile?.(spec.intelFile) ? [id] : [],
        ),
        layout: layoutState,
        controlBonus: enc.track?.bonusFlags?.reduce(
          (n, id) => n + Math.max(0, Math.floor(ctx.getFlagNumber(id) || 0)),
          0,
        ),
        suppliesReceived,
        hasBarrier: Boolean(inv.portable_barrier),
        encounterId,
        encounter: layout
          ? {
              ...enc,
              seed: (enc.seed ?? encounterId) + '-' + layout,
              wave: enc.wave.map((unit, i) => ({
                ...unit,
                slot: layout % 2 ? 4 - unit.slot : unit.slot,
                depth: Math.min(100, unit.depth + ((layout + i) % 6)),
              })),
            }
          : enc,
        playerHp: curHp,
        maxHp,
        knifeDurability: persistent.knifeDurability,
        ammo: persistent.ammo,
        availableWeapons,
        weaponMods,
        enemiesSnapshot: encState?.remainingEnemies ?? null,
        medicalItems: collectMedicalItems(bundle, inv),
      };

      const rawResponse = await ctx.openInteraction?.<
        DepthCombatResult | HeadlessInteractionResponse | undefined
      >(DEPTH_COMBAT_MODULE_ID, req);

      let result: DepthCombatResult;
      if (rawResponse && 'headless' in rawResponse && rawResponse.headless) {
        result = resolveHeadlessCombat(req, bundle, rawResponse.stepOptions);
      } else if (rawResponse && 'outcome' in rawResponse) {
        result = rawResponse;
      } else {
        result = resolveHeadlessCombat(req, bundle, { combatOutcome: 'evacuated' });
      }

      // 1. State-first write-back
      ctx.setFlag('status.hp', Math.max(0, Math.min(maxHp, Math.round(result.nextHp))));
      persistent.knifeDurability = Math.max(0, Math.round(result.nextKnifeDurability));
      persistent.ammo = result.nextAmmo;
      if ('combat' in result) persistent.combat = (result as TrackResult).combat;
      persistent.encounters[encounterId] = {
        covers: result.covers ?? encState?.covers,
        cleared: result.outcome === 'victory',
        remainingEnemies: result.outcome === 'evacuated' ? result.remainingEnemies : null,
      };
      ctx.setModuleState?.(DEPTH_COMBAT_MODULE_ID, persistent);

      for (const [itemId, delta] of Object.entries(result.inventoryDelta)) {
        if (delta > 0) ctx.addItem(itemId, delta);
        else if (delta < 0) ctx.removeItem(itemId, -delta);
      }

      const label =
        result.outcome === 'victory'
          ? '正面清剿'
          : result.outcome === 'evacuated'
            ? '成功撤离（敌伤已保留）'
            : '重伤倒地';
      ctx.appendSystemLog?.(
        `【战斗结算】${enc.name}：${label}，剩余体力 ${Math.max(0, Math.round(result.nextHp))}/${maxHp}`,
      );

      if (enc.track && bundle.gridCase && 'layout' in result) {
        // Sync the exact consumed UID, even if another identical item is in storage.
        const report = result as TrackResult;
        const board = AttacheCaseBoard.deserialize(report.layout, bundle.gridCase);
        board.acknowledgeInventory(ctx.getInventory?.() ?? {});
        ctx.setModuleState?.(GRID_CASE_MODULE_ID, board.serialize());
        if (rawResponse && 'outcome' in rawResponse) {
          await ctx.openInteraction?.(DEPTH_COMBAT_MODULE_ID, { ...req, report });
        }
      }
      if (enc.duel && rawResponse && 'outcome' in rawResponse) {
        await ctx.openInteraction?.(DEPTH_COMBAT_MODULE_ID, { ...req, receipt: result });
      }

      // 2. Visual cues & outcome knot jump
      if (result.outcome === 'defeated') {
        ctx.flash?.('red');
        ctx.shake?.('heavy');
        ctx.jumpToKnot(enc.loseKnot);
      } else if (result.outcome === 'evacuated') {
        ctx.flash?.('blue');
        ctx.jumpToKnot(enc.fleeKnot ?? enc.loseKnot);
      } else {
        ctx.flash?.('amber');
        ctx.jumpToKnot(enc.winKnot);
      }
    },
  },
  externalFunctions: {
    combat_is_cleared: {
      lookaheadSafe: true,
      handler: (ctx, encounterId) => {
        const st = getCombatPersistentState(ctx);
        return Boolean(st.encounters[String(encounterId ?? '')]?.cleared);
      },
    },
    combat_remaining_enemies: {
      lookaheadSafe: true,
      handler: (ctx, encounterId) => {
        const st = getCombatPersistentState(ctx);
        const enc = st.encounters[String(encounterId ?? '')];
        if (!enc) return 0;
        if (enc.cleared) return 0;
        return enc.remainingEnemies?.length ?? 0;
      },
    },
    combat_get_ammo: {
      lookaheadSafe: true,
      handler: (ctx, weaponId) => {
        const st = getCombatPersistentState(ctx);
        const w = String(weaponId ?? 'pistol') === 'shotgun' ? 'shotgun' : 'pistol';
        return st.ammo[w].mag + st.ammo[w].reserve;
      },
    },
    combat_get_knife: {
      lookaheadSafe: true,
      handler: (ctx) => getCombatPersistentState(ctx).knifeDurability,
    },
    combat_add_ammo: {
      lookaheadSafe: false,
      handler: (ctx, weaponId, amount) => {
        const st = getCombatPersistentState(ctx);
        const w = String(weaponId ?? 'pistol') === 'shotgun' ? 'shotgun' : 'pistol';
        const delta = Math.max(0, Math.round(Number(amount ?? 0)));
        st.ammo[w].reserve += delta;
        ctx.setModuleState?.(DEPTH_COMBAT_MODULE_ID, st);
        return st.ammo[w].mag + st.ammo[w].reserve;
      },
    },
    combat_repair_knife: {
      lookaheadSafe: false,
      handler: (ctx, amount) => {
        const st = getCombatPersistentState(ctx);
        const delta = Math.max(0, Math.round(Number(amount ?? 100)));
        st.knifeDurability = Math.min(100, st.knifeDurability + delta);
        ctx.setModuleState?.(DEPTH_COMBAT_MODULE_ID, st);
        return st.knifeDurability;
      },
    },
    combat_reset_run: {
      lookaheadSafe: false,
      handler: (ctx) => {
        const fresh = createInitialCombatState(ctx.getBundle?.());
        ctx.setModuleState?.(DEPTH_COMBAT_MODULE_ID, fresh);
        return true;
      },
    },
  },
};
