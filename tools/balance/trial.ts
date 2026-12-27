import {
  FpsRunController,
  type FpsRunMetaBonuses,
  type ShopOffer,
} from '../../packages/modules/depth-combat/engine/fps-run.ts';
import { SPECTRUM_RUN_WEAPONS } from '../../packages/modules/depth-combat/engine/fps-weapons.ts';
import {
  checkKitLayout,
  storagePages,
  transferKit,
} from '../../packages/modules/depth-combat/engine/field-kit.ts';
import {
  commitKitDrop,
  planKitDrop,
} from '../../packages/modules/depth-combat/engine/kit-swap.ts';
import {
  defaultMetaProfile,
  planExtractionSettlement,
} from '../../packages/modules/depth-combat/components/fps/spectrum-profile.ts';
import { SURVIVAL_REPAIR_SPEC } from '../../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import type { CaseInstance } from '../../packages/shared/case/engine/case-board.ts';
import type { Variant } from './config.ts';
import { playBattle, type ActionLog, type Strategy } from './combat.ts';
import type { Plan } from './backpack/config.ts';
import { inspectLayout, stageLayout, usesLoader } from './backpack/layout.ts';

export const CHOICES = ['direct', 'trade', 'keep'] as const;
export const ALL_CHOICES = ['direct', 'direct_bundle', 'trade', 'trade_kit', 'keep'] as const;
export type Choice = (typeof ALL_CHOICES)[number];
export interface Setup {
  seed: number;
  strategy: Strategy;
  choice: Choice;
  supply: 'fixed' | 'refill';
  depth?: 5 | 10;
  meta?: FpsRunMetaBonuses;
}
export const ROUTE = ['armory', 'blackmarket', 'armory', 'safehouse'] as const;
export const DEEP_ROUTE = [...ROUTE, 'armory', ...ROUTE] as const;
const BOX = 'shop_piercer_bolts';
const KIT_BUNDLE = 'shop_survival_kit';
type Counts = Record<string, number>;

function counts(items: readonly CaseInstance[]) {
  const out: Counts = {};
  for (const item of items) out[item.id] = (out[item.id] ?? 0) + (item.count ?? 1);
  return out;
}
function inventory(run: FpsRunController) {
  const { placed, tray } = run.board;
  const all = [...placed, ...tray];
  return {
    gear: counts(placed),
    store: counts(tray),
    condition: all
      .filter((i) => i.durability !== undefined)
      .map((i) => ({ id: i.id, uid: i.uid, durability: i.durability! })),
  };
}
type Inventory = ReturnType<typeof inventory>;
export function quantity(s: Inventory, id: string) {
  return (s.gear[id] ?? 0) + (s.store[id] ?? 0);
}

function inventoryDelta(before: Inventory, after: Inventory) {
  const ids = new Set([
    ...Object.keys(before.gear),
    ...Object.keys(before.store),
    ...Object.keys(after.gear),
    ...Object.keys(after.store),
  ]);
  const net: Counts = {};
  for (const id of ids) {
    const change = quantity(before, id) - quantity(after, id);
    if (change) net[id] = change;
  }
  const wear: Counts = {};
  for (const item of before.condition) {
    const current = after.condition.find((i) => i.uid === item.uid);
    if (!current) throw new Error('战斗中丢失耐久物品 ' + item.id);
    wear[item.id] = (wear[item.id] ?? 0) + item.durability - current.durability;
  }
  return { net, wear };
}

function move(run: FpsRunController, item: CaseInstance) {
  const error = transferKit(run.board, item.uid);
  if (error) throw new Error(item.id + ' 整备失败 ' + error);
}
function compactStorage(b: FpsRunController['board'], allowExtraPage = false) {
  const pages = storagePages(b) + (allowExtraPage ? 1 : 0);
  const l = b.snapshotLayout();
  const ordered = [...l.tray].sort((a, c) => b.cells(c).length - b.cells(a).length);
  l.tray = [];
  for (const item of ordered) {
    let placed = false;
    for (let page = 0; page < pages && !placed; page++) {
      for (let y = page * b.rows; y < (page + 1) * b.rows && !placed; y++) {
        for (let x = 0; x < b.cols && !placed; x++) {
          for (let r = 0; r < 4 && !placed; r++) {
            const candidate = { ...item, x, y, rotation: (item.rotation + r) % 4 };
            l.tray.push(candidate);
            if (!checkKitLayout(b, l)) {
              placed = true;
            } else {
              l.tray.pop();
            }
          }
        }
      }
    }
    if (!placed) return;
  }
  if (!checkKitLayout(b, l)) b.restoreLayout(l);
}
function unequipToStore(b: FpsRunController['board'], uid: string): boolean {
  if (!transferKit(b, uid)) return true;
  compactStorage(b, false);
  if (!transferKit(b, uid)) return true;
  // Open an extra storage page via snapshot when current pages lack a 3x2 contiguous slot.
  const targetPage = storagePages(b);
  const l = b.snapshotLayout();
  const idx = l.placed.findIndex((i) => i.uid === uid);
  if (idx < 0) return false;
  const [removed] = l.placed.splice(idx, 1);
  l.tray.push({ ...removed, x: 0, y: targetPage * b.rows, rotation: 0 });
  if (!checkKitLayout(b, l)) {
    b.restoreLayout(l);
    return true;
  }
  return false;
}
function tryUnequip(run: FpsRunController, item: CaseInstance): boolean {
  return unequipToStore(run.board, item.uid);
}
function equip(run: FpsRunController, id: string) {
  const item = run.board.tray.find((i) => i.id === id);
  if (item) move(run, item);
}
function tryEquipAll(run: FpsRunController, id: string) {
  for (const item of run.board.tray.filter((i) => i.id === id)) {
    if (!transferKit(run.board, item.uid)) continue;
    // Try direct swap onto any currently equipped item not matching id if transfer alone has no hole
    if (id === 'sls_pistol' || id === 'crossbow') {
      const targetId = id === 'sls_pistol' ? 'crossbow' : 'sls_pistol';
      const old = run.board.placed.find((p) => p.id === targetId);
      if (old) {
        const drop = planKitDrop(run.board, { ...item, x: old.x, y: old.y, rotation: 0 }, 'gear');
        if (typeof drop !== 'string' && commitKitDrop(run.board, drop)) continue;
      }
    }
  }
}
function craft(run: FpsRunController, recipe: string) {
  const result = run.craftRecipe(recipe);
  if (!result.ok) throw new Error(recipe + ' 合成失败 ' + result.reason);
}

type Repair = { id: string; material: string; gain: number; capacity: number };
function prepare(run: FpsRunController, setup: Setup, room: number, plan?: Plan) {
  const b = run.board;
  const actions: string[] = [];
  const repairs: Repair[] = [];
  let space: ReturnType<typeof stageLayout> | undefined;
  if (room === 1) {
    const starter = run.quickCraftStarterGear();
    if (!starter.ok) throw new Error(starter.note);
    return { actions: [starter.note], repairs, space };
  }

  if (room === 2) {
    // Use real transfers so the trigger and plank touch and the result fits in one bag.
    for (const i of b.placed) move(run, i);
    equip(run, 'trigger');
    equip(run, 'plank');
    craft(run, 'craft_crossbow');
    actions.push('craft_crossbow');
    equip(run, 'sticks');
    // One bolt left: craft a pair. None: preserve the scrap and barter the second drive after combat.
    const extra = plan
      ? plan.option === 'piercer'
      : setup.supply === 'refill' && quantity(inventory(run), 'piercer') === 1;
    if (extra) equip(run, 'scrap');
    const recipe = extra ? 'craft_piercer' : 'craft_bolt';
    craft(run, recipe);
    actions.push(recipe);
    for (const id of ['simple_knife', 'green_herb']) equip(run, id);
  }
  if (plan && room >= 3 && usesLoader(plan)) {
    space = stageLayout(run, plan, room, actions);
  } else if (setup.strategy === 'pistol_hybrid' && room >= 3) {
    while (quantity(inventory(run), 'ammo_parts') > 0) {
      const res = run.craftRecipe('craft_pistol_ammo');
      if (!res.ok) break;
      actions.push('craft_pistol_ammo');
    }
    if (room >= 6 && quantity(inventory(run), 'sticks') > 0) {
      for (const i of b.placed.slice()) tryUnequip(run, i);
      tryEquipAll(run, 'sticks');
      const makePiercer =
        setup.supply === 'refill' &&
        quantity(inventory(run), 'piercer') < 2 &&
        quantity(inventory(run), 'scrap') > 1;
      if (makePiercer) tryEquipAll(run, 'scrap');
      const res = run.craftRecipe(makePiercer ? 'craft_piercer' : 'craft_bolt');
      if (res.ok) actions.push(makePiercer ? 'craft_piercer' : 'craft_bolt');
    }
    const waveHasShield = run.nextWave.enemies.some((e) => (e.spec.maxShield ?? 0) > 0);
    const inv = inventory(run);
    const hasPiercer = quantity(inv, 'piercer') > 0;
    const hasBolts = hasPiercer || quantity(inv, 'bolt') > 0;
    const hasPistolAmmo = quantity(inv, 'pistol_round') > 0;
    const hasArrows = quantity(inv, 'arrow') > 0;
    const packTier = setup.meta?.packTier ?? 0;

    let desiredOrder: string[];
    if (packTier >= 1 && hasBolts && hasPistolAmmo) {
      desiredOrder =
        waveHasShield && hasPiercer
          ? ['simple_knife', 'crossbow', 'piercer', 'sls_pistol', 'pistol_round', 'bolt']
          : ['simple_knife', 'sls_pistol', 'pistol_round', 'crossbow', 'piercer', 'bolt'];
    } else if (waveHasShield && hasPiercer) {
      desiredOrder = ['simple_knife', 'crossbow', 'piercer', 'bolt'];
    } else if (hasPistolAmmo) {
      desiredOrder = hasArrows
        ? ['simple_knife', 'sls_pistol', 'pistol_round', 'bow', 'arrow']
        : ['simple_knife', 'sls_pistol', 'pistol_round'];
    } else if (hasBolts) {
      desiredOrder = ['simple_knife', 'crossbow', 'piercer', 'bolt'];
    } else if (hasArrows) {
      desiredOrder = ['simple_knife', 'bow', 'arrow'];
    } else {
      desiredOrder = ['simple_knife'];
    }
    desiredOrder.push('spray', 'mixed_herb_green_red', 'green_herb');
    const keepSet = new Set(desiredOrder);
    for (const i of b.placed.slice()) {
      if (!keepSet.has(i.id)) tryUnequip(run, i);
    }
    for (const id of desiredOrder) tryEquipAll(run, id);
  } else if (room >= 6) {
    if (quantity(inventory(run), 'sticks') > 0) {
      for (const i of b.placed.slice()) tryUnequip(run, i);
      tryEquipAll(run, 'sticks');
      const makePiercer =
        setup.supply === 'refill' &&
        quantity(inventory(run), 'piercer') < 2 &&
        quantity(inventory(run), 'scrap') > 1;
      if (makePiercer) tryEquipAll(run, 'scrap');
      const res = run.craftRecipe(makePiercer ? 'craft_piercer' : 'craft_bolt');
      if (res.ok) actions.push(makePiercer ? 'craft_piercer' : 'craft_bolt');
    }
    const keepSet = new Set(['crossbow', 'simple_knife', 'spray', 'green_herb', 'piercer', 'bolt']);
    for (const i of b.placed.slice()) {
      if (!keepSet.has(i.id)) tryUnequip(run, i);
    }
    for (const id of ['crossbow', 'simple_knife', 'piercer', 'bolt', 'spray', 'green_herb']) {
      tryEquipAll(run, id);
    }
  } else {
    // Keep weapon and ammunition priorities identical for both combat policies in Rooms 1-5.
    for (const i of b.placed) {
      if (!['crossbow', 'simple_knife', 'green_herb', 'piercer', 'bolt'].includes(i.id))
        move(run, i);
    }
    for (const id of ['piercer', 'bolt']) {
      for (const item of b.tray.filter((i) => i.id === id)) move(run, item);
    }
  }
  const priorities =
    plan?.option === 'crossbow'
      ? ['crossbow', 'simple_knife']
      : setup.strategy === 'pistol_hybrid' || room >= 6
        ? ['simple_knife', 'crossbow', 'bow']
        : ['simple_knife'];
  for (const id of priorities) {
    const item = b.placed.find((i) => i.id === id);
    const repair = SURVIVAL_REPAIR_SPEC[id];
    const prior = item?.durability ?? 0;
    const threshold = id === 'crossbow' ? 1 : repair.gain;
    if (!item || prior > repair.max - threshold || !quantity(inventory(run), repair.mat)) continue;
    const repaired = run.repairWeaponWithMaterial(item.uid);
    if (!repaired.ok) throw new Error(repaired.note);
    actions.push(repaired.note);
    repairs.push({
      id,
      material: repair.mat,
      gain: item.durability! - prior,
      capacity: repair.gain,
    });
    break;
  }
  const error = checkKitLayout(b, b.snapshotLayout());
  if (error) throw new Error(error);
  return { actions, repairs, space };
}

function box(offers: ShopOffer[]) {
  const offer = offers.find((o) => o.id === BOX);
  const reward = offer?.rewards?.find((r) => r.itemId === 'piercer');
  if (!reward || !offer) throw new Error('未找到预期的早期破甲矢盒');
  return { offer, reward };
}
function trade(run: FpsRunController, paymentUid: string, offerId = BOX) {
  const offer = run.currentShopOffers.find((o) => o.id === offerId && !o.purchased);
  if (!offer) throw new Error('未找到预期的黑市商品 ' + offerId);
  const before = inventory(run);
  const result = run.barterForShopOffers([offer.id], [paymentUid]);
  if (!result.ok) throw new Error(result.reason);
  const after = inventory(run);
  if (offerId === BOX) {
    const reward = box([offer]).reward;
    if (
      quantity(before, 'encrypted_drive') - quantity(after, 'encrypted_drive') !== 1 ||
      quantity(after, 'piercer') - quantity(before, 'piercer') !== reward.count
    )
      throw new Error('黑市扣盘或发矢未对平');
    return {
      count: reward.count,
      paid: result.spentValue!,
      price: result.requiredValue!,
      forfeited: result.forfeitedValue!,
    };
  }
  const totalCount = (offer.rewards ?? []).reduce((n, r) => n + r.count, 0);
  for (const rw of offer.rewards ?? []) {
    if (quantity(after, rw.itemId) - quantity(before, rw.itemId) !== rw.count)
      throw new Error('黑市发放物资未对平 ' + rw.itemId);
  }
  return {
    offerId,
    count: totalCount,
    paid: result.spentValue!,
    price: result.requiredValue!,
    forfeited: result.forfeitedValue!,
  };
}

function applyShopPriceVariant(run: FpsRunController, variant?: Variant) {
  if (variant?.parameter.kind !== 'shop_price') return;
  const { offerId } = variant.parameter;
  const target = run.currentShopOffers.find((o) => o.id === offerId);
  if (!target) return;
  run.currentShopOffers = structuredClone(run.currentShopOffers);
  const cloned = run.currentShopOffers.find((o) => o.id === offerId)!;
  cloned.requiredValue = variant.value;
  cloned.markupRatio = Number((variant.value / Math.max(1, cloned.baseValue)).toFixed(1));
}

interface RewardLog {
  drafts: string[];
  draft: string;
  offers: string[];
  boxCount?: number;
  trade?: ReturnType<typeof trade>;
  route?: string;
  routes?: string[];
  drives: string[];
  beforeRoute: Inventory;
  after: Inventory;
}
function advance(
  run: FpsRunController,
  setup: Setup,
  room: number,
  variant: Variant | undefined,
  origins: Map<string, string>,
) {
  const targetRooms = setup.depth ?? 5;
  run.advanceFromReport();
  const drafts = run.currentDrafts.map((o) => o.id);
  const draft =
    room === 1
      ? setup.choice === 'direct'
        ? 'draft_piercer_pack'
        : setup.choice === 'direct_bundle'
          ? 'draft_survival_bundle'
          : 'draft_early_drive'
      : 'rest';
  if (draft === 'rest') run.skipDraftForRest();
  else if (!run.chooseDraft(draft)) throw new Error('无法领取 ' + draft);
  function drives() {
    return run.listBarterCandidates().filter((i) => i.id === 'encrypted_drive');
  }
  if (room === 5 && targetRooms === 10) {
    if (!run.continueDeeper()) throw new Error('第五房无法继续深入');
  }
  applyShopPriceVariant(run, variant);
  const balance: Omit<RewardLog, 'after' | 'drives' | 'beforeRoute'> = {
    drafts,
    draft,
    offers: run.currentShopOffers.map((o) => o.id),
  };
  if (room === 1) {
    const drive = drives()[0];
    if (drive) origins.set(drive.uid, '首房奖励');
    if (variant?.parameter.kind === 'box') {
      run.currentShopOffers = structuredClone(run.currentShopOffers);
      const { reward } = box(run.currentShopOffers);
      reward.count = variant.value;
    }
    balance.boxCount = box(run.currentShopOffers).reward.count;
    if (setup.choice === 'trade') balance.trade = trade(run, drive.uid, BOX);
    else if (setup.choice === 'trade_kit') balance.trade = trade(run, drive.uid, KIT_BUNDLE);
  }
  if (room === 2) {
    balance.boxCount = box(run.currentShopOffers).reward.count;
    const drive = drives().find((i) => origins.get(i.uid) === '第2房路线');
    if (setup.supply === 'refill' && drive && quantity(inventory(run), 'piercer') < 2) {
      balance.trade = trade(run, drive.uid, BOX);
    }
  }
  if (
    room >= 3 &&
    room < targetRooms &&
    run.phase === 'shop' &&
    setup.supply === 'refill' &&
    (setup.strategy === 'pistol_hybrid' || room >= 5)
  ) {
    const inv = inventory(run);
    const needPistol = setup.strategy === 'pistol_hybrid' && quantity(inv, 'pistol_round') < 4;
    const needHeal = run.hp <= 55 && quantity(inv, 'spray') === 0 && quantity(inv, 'green_herb') === 0;
    const targetOffer = needHeal
      ? run.currentShopOffers.find((o) => o.id === 'shop_med_spray' && !o.purchased)
      : needPistol
        ? run.currentShopOffers.find((o) => o.id === 'shop_pistol_ammo' && !o.purchased) ??
          run.currentShopOffers.find((o) => o.id === 'shop_extra_9mm' && !o.purchased)
        : undefined;
    if (targetOffer) {
      const contraband = run
        .listBarterCandidates()
        .filter((c) => c.lootTier === 'contraband' && !c.protectedReason && c.value >= targetOffer.requiredValue)
        .sort((a, b) => a.value - b.value)[0];
      if (contraband) {
        balance.trade = trade(run, contraband.uid, targetOffer.id);
      }
    }
  }
  const beforeRoute = inventory(run);
  if (room < targetRooms) {
    run.leaveShop();
    const route = DEEP_ROUTE[room - 1];
    balance.routes = run.currentRoutes.map((o) => o.id);
    if (!run.chooseRoute(route)) throw new Error('路线不可用 ' + route);
    balance.route = route;
  } else if (!run.extractNow()) throw new Error(`第 ${targetRooms} 房无法撤离`);
  const held = [...run.board.placed, ...run.board.tray]
    .filter((i) => i.id === 'encrypted_drive')
    .map((i) => {
      if (!origins.has(i.uid)) origins.set(i.uid, '第' + (room + 1) + '房路线');
      return origins.get(i.uid)!;
    });
  return { ...balance, drives: held, beforeRoute, after: inventory(run) };
}

function fight(run: FpsRunController, setup: Setup, room: number, variant?: Variant, plan?: Plan) {
  const { actions, repairs, space } = prepare(run, setup, room, plan);
  const p = variant?.parameter;
  if (p?.kind === 'enemy' && variant) {
    // Early room specs can be shared references. Replace only the local wave's matching entries.
    run.nextWave = {
      ...run.nextWave,
      enemies: run.nextWave.enemies.map((e) =>
        e.spec.id !== p.id ? e : { ...e, spec: { ...e.spec, [p.field]: variant.value } },
      ),
    };
  }
  const arena = run.startCombat('run');
  const before = inventory(run);
  const startHp = arena.hp;
  const enemies = arena.enemies.map((e) => ({
    id: e.spec.id,
    uid: e.uid,
    hp: e.hp,
    shield: e.shieldHp,
    distance: e.distance,
  }));
  const ammo = arena.slots.some((s) => s.key === 'crossbow')
    ? arena.activeSpecs.crossbow.caseAmmoId
    : undefined;
  const layout = plan && space ? inspectLayout(arena, plan, space) : undefined;
  const trace: ActionLog | undefined = plan ? { reloaded: [], canceled: [], healed: 0 } : undefined;
  const combat = playBattle(
    arena,
    setup.strategy,
    room,
    undefined,
    trace ? { log: trace, stopAfterTwo: plan?.stopAfterTwo } : undefined,
  );
  // Capture before completeCombat adds milestone rewards such as the four 9mm rounds.
  const after = inventory(run);
  const { net, wear } = inventoryDelta(before, after);
  if (combat.shots.length !== arena.stats.shotsFired) throw new Error('开火次数与战报不符');
  const result = combat.timeout ? null : run.completeCombat();
  if (!combat.timeout && !result) throw new Error('战斗未进入结算阶段');
  if (result && result.report.reactionSide.damageTaken !== arena.stats.damageTaken)
    throw new Error('战报受伤不一致');
  return {
    room,
    wave: run.nextWave.key,
    mutator: run.nextWave.mutator,
    enemies,
    actions,
    ...(trace ? { pack: { layout, repairs, trace } } : {}),
    startHp,
    hp: arena.hp,
    emergency: run.emergencyNote,
    before,
    after,
    ammo,
    net,
    wear,
    ...combat,
    damage: arena.stats.damageTaken,
    status: result ? result.report.outcome : 'timeout',
    injuries: arena.stats.injuries,
    parries: arena.stats.parries,
    executions: arena.stats.executions,
    rewards: undefined as RewardLog | undefined,
  };
}

export function runTrial(setup: Setup, variant?: Variant, plan?: Plan) {
  if (plan && (variant || setup.supply !== 'fixed'))
    throw new Error('背包试验不叠加数值候选或额外补给');
  const p = variant?.parameter;
  const weaponBases =
    p?.kind === 'weapon' && variant
      ? { [p.id]: { ...SPECTRUM_RUN_WEAPONS[p.id], [p.field]: variant.value } }
      : undefined;
  const targetRooms = setup.depth ?? 5;
  const profile = defaultMetaProfile();
  const meta = setup.meta ? { ...profile.upgrades, ...setup.meta } : profile.upgrades;
  const run = new FpsRunController(setup.seed, undefined, undefined, {
    mode: 'extraction',
    maxRooms: Math.max(10, targetRooms),
    meta,
    weaponBases,
  });
  const rooms: ReturnType<typeof fight>[] = [];
  const origins = new Map<string, string>();
  for (let room = 1; room <= targetRooms; room++) {
    const trace = fight(run, setup, room, variant, plan);
    rooms.push(trace);
    if (trace.status !== 'victory') break;
    trace.rewards = advance(run, setup, room, variant, origins);
  }
  const status = rooms.at(-1)!.timeout ? ('timeout' as const) : run.extractionStatus;
  if (
    status !== 'timeout' &&
    status !== 'extracted' &&
    status !== 'deep_extracted' &&
    status !== 'kia'
  )
    throw new Error('搜打撤试算未完成结算');
  const summary = status === 'timeout' ? null : run.buildRunSummary();
  const won = status === 'extracted' || status === 'deep_extracted';
  const settlement =
    won && summary ? planExtractionSettlement(summary.extractedItems, profile.stash.length) : null;
  if (won && summary && run.previewExtraction().total !== summary.extractedValue)
    throw new Error('撤离估值未对平');
  const end = inventory(run);
  return {
    setup,
    variant,
    rooms,
    status,
    won,
    end,
    points: settlement?.pointsGained ?? 0,
    stash: settlement?.stashedItems ?? [],
    value: summary?.extractedValue ?? 0,
    lost: summary?.lostValue ?? 0,
    hp: rooms.at(-1)!.hp,
  };
}
export type Trial = ReturnType<typeof runTrial>;
