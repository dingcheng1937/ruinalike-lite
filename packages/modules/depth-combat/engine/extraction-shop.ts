import type { AttacheCaseBoard, CaseInstance } from '../../../shared/case/engine/case-board.ts';
import { makeSeededRng } from './corridor-adapter.ts';
import { carriedTray } from './field-kit.ts';
import {
  estimateCaseInstanceValue,
  SURVIVAL_REPAIR_SPEC,
} from './fps-run-catalog.ts';
import type {
  AgentContractId,
  BarterCandidate,
  FpsRunPhase,
  LockdownLevel,
  ShopOffer,
} from './extraction-types.ts';
import {
  buildRushShopOffer,
  getAgentContractDef,
  getLockdownDef,
} from './extraction-replay.ts';

/**
 * Builds the high-markup black-market barter shop after each cleared room in extraction mode.
 * Low-intrinsic-value survival essentials carry a steep 2.2x-2.8x markup, forcing players to
 * sacrifice high-value contraband, spare weapons, or relics with zero change returned.
 */
export function buildShopOffers(params: {
  board: AttacheCaseBoard;
  seed: number;
  stageIndex: number;
  barterTier: number;
  lockdownLevel?: LockdownLevel;
  contractId?: AgentContractId;
  includeRushOrder?: boolean;
}): ShopOffer[] {
  const {
    board,
    seed,
    stageIndex,
    barterTier,
    lockdownLevel = 0,
    contractId = 'standard',
    includeRushOrder = false,
  } = params;
  const discountMult =
    ([1, 0.9, 0.82, 0.75][barterTier] ?? 1) * getAgentContractDef(contractId).shopDiscountMult;
  const lockdownMarkup = getLockdownDef(lockdownLevel).shopMarkupMult;
  const roomInflation = 1 + stageIndex * 0.06;
  const price = (rawMarkup: number) =>
    Math.max(16, Math.round(rawMarkup * roomInflation * lockdownMarkup * discountMult));

  const allIds = new Set([...board.placed, ...board.tray].map((i) => i.id));
  const usesHeavy =
    allIds.has('m24_sniper') || allIds.has('m79_launcher') || allIds.has('m14_dmr');
  const usesShell = allIds.has('m870_shotgun');
  const shopRng = makeSeededRng(seed ^ (0x77b1 + stageIndex * 31));

  const secondaryAmmo: ShopOffer = usesHeavy
    ? {
        id: 'shop_heavy_ammo',
        title: '黑市穿甲弹包（AP ×6）',
        tag: '急需弹药 · 高溢价',
        desc: '基础估值 ◆14，黑市趁火打劫高价兜售。适合拿战利品或闲置副武器折价换取。',
        baseValue: 14,
        requiredValue: price(38),
        markupRatio: Number((price(38) / 14).toFixed(1)),
        rewards: [{ itemId: 'heavy_round', count: 6, label: '重型穿甲弹 ×6' }],
        purchased: false,
      }
    : usesShell
      ? {
          id: 'shop_shell_ammo',
          title: '黑市鹿弹盒（12G ×5）',
          tag: '急需弹药 · 高溢价',
          desc: '基础估值 ◆16，黑市高溢价供应，换取近距破势与清场火力。',
          baseValue: 16,
          requiredValue: price(36),
          markupRatio: Number((price(36) / 16).toFixed(1)),
          rewards: [{ itemId: 'shell_round', count: 5, label: '12G 霰弹 ×5' }],
          purchased: false,
        }
      : {
          id: 'shop_extra_9mm',
          title: '军规扩容手枪弹（9mm ×12 + 闪光弹）',
          tag: '弹药与控场 · 高溢价',
          desc: '基础估值 ◆24，补充主力备弹并附带一枚致盲救命闪光弹。',
          baseValue: 24,
          requiredValue: price(52),
          markupRatio: Number((price(52) / 24).toFixed(1)),
          rewards: [
            { itemId: 'pistol_round', count: 12, label: '9mm 弹药 ×12' },
            { itemId: 'flare', count: 1, label: '闪光弹 ×1' },
          ],
          purchased: false,
        };

  const componentPool = [
    { id: 'gunsmith_kit', name: '枪械保养组', desc: '可二选一合成快速装弹器或霰弹收束器。' },
    { id: 'cryo_catalyst', name: '冷凝触媒', desc: '可二选一合成 L 型寒霜弹匣或寒冰棱镜。' },
    { id: 'arc_relay', name: '电弧继电器', desc: '可二选一合成 T 型聚能转接环或 L 型连锁电容。' },
    { id: 'precision_parts', name: '精密零件', desc: '可合成破势枪口、耐用刀柄或改造快拔包。' },
  ];
  const pickedComp = componentPool[Math.floor(shopRng() * componentPool.length)];

  const primaryOffer: ShopOffer =
    stageIndex < 1
      ? {
          id: 'shop_survival_kit',
          title: '求生修补捆（铁片 + 绳子 + 木条束）',
          tag: '原始补给 · 高溢价',
          desc: '基础估值 ◆28，含修刀铁片、修弓弦绳与削箭木条束，与军用盘等值换取前期弓刀续航。',
          baseValue: 28,
          requiredValue: price(48),
          markupRatio: Number((price(48) / 28).toFixed(1)),
          rewards: [
            { itemId: 'scrap', count: 1, label: '铁片 ×1' },
            { itemId: 'string', count: 1, label: '绳子 ×1' },
            { itemId: 'sticks', count: 1, label: '木条束 ×1' },
          ],
          purchased: false,
        }
      : {
          id: 'shop_pistol_ammo',
          title: '应急手枪弹匣（9mm ×6）',
          tag: '稀缺枪弹 · 高溢价',
          desc: '基础估值仅 ◆10，黑市趁火打劫高价兜售。溢出差额概不找零。',
          baseValue: 10,
          requiredValue: price(30),
          markupRatio: Number((price(30) / 10).toFixed(1)),
          rewards: [{ itemId: 'pistol_round', count: 6, label: '9mm 弹药 ×6' }],
          purchased: false,
        };

  const earlyPiercerOffer: ShopOffer = {
    id: 'shop_piercer_bolts',
    title: '黑市破甲弩矢盒（破甲矢 ×4）',
    tag: '破盾穿甲 · 高溢价',
    desc: '基础估值 ◆18，专治能量盾卫与重甲精英，节省铁片与稀缺枪弹。',
    baseValue: 18,
    requiredValue: price(36),
    markupRatio: Number((price(36) / 18).toFixed(1)),
    rewards: [{ itemId: 'piercer', count: 4, label: '破甲弩矢 ×4' }],
    purchased: false,
  };

  const offers: ShopOffer[] = [
    primaryOffer,
    stageIndex < 2 ? earlyPiercerOffer : secondaryAmmo,
    {
      id: 'shop_med_spray',
      title: '战地急救喷雾（+60 HP 医疗罐）',
      tag: '救命医疗 · 高溢价',
      desc: '基础估值 ◆26，入箱仅占 1 格，战中可随时恢复 +60 生命。',
      baseValue: 26,
      requiredValue: price(56),
      markupRatio: Number((price(56) / 26).toFixed(1)),
      rewards: [{ itemId: 'spray', count: 1, label: '急救喷雾 ×1' }],
      purchased: false,
    },
    {
      id: 'shop_blade_service',
      title: '黑市砂轮整修（修刀/修弓弩，包扎最多 +15 HP）',
      tag: '即刻整修 · 不占格',
      desc: '当场修复全部随身冷兵器与弓弩耐久并简单包扎，不占用背包格位。',
      baseValue: 18,
      requiredValue: price(40),
      markupRatio: Number((price(40) / 18).toFixed(1)),
      healHp: 15,
      repairKnife: 35,
      repairMelee: 25,
      purchased: false,
    },
    {
      id: 'shop_special_comp',
      title: `黑市私货：${pickedComp.name} + 绿草`,
      tag: '稀缺原料 · 高溢价',
      desc: `${pickedComp.desc} 附赠一株绿色草药（+35 HP）。`,
      baseValue: 36,
      requiredValue: price(68),
      markupRatio: Number((price(68) / 36).toFixed(1)),
      rewards: [
        { itemId: pickedComp.id, count: 1, label: pickedComp.name },
        { itemId: 'green_herb', count: 1, label: '绿色草药 ×1' },
      ],
      purchased: false,
    },
  ];
  if (includeRushOrder) {
    offers.push(buildRushShopOffer({ seed, stageIndex, discountMult }));
  }
  return offers;
}

export function listBarterCandidates(
  board: AttacheCaseBoard,
  lockedIngredients: ReadonlySet<string>,
): BarterCandidate[] {
  const allItems: Array<{ inst: CaseInstance; zone: 'gear' | 'store' }> = [
    ...carriedTray(board).map((inst) => ({ inst, zone: 'store' as const })),
    ...board.placed.map((inst) => ({ inst, zone: 'gear' as const })),
  ];
  const weaponInstances = allItems.filter(({ inst }) => {
    const def = board.getDef(inst);
    return def?.type === 'weapon' || inst.id === 'combat_knife';
  });

  return allItems.map(({ inst, zone }) => {
    const def = board.getDef(inst);
    const locked = lockedIngredients.has(inst.uid);
    const isWeapon = def?.type === 'weapon' || inst.id === 'combat_knife';
    let protectedReason: string | undefined;
    if (locked) protectedReason = '已锁定保护';
    else if (isWeapon && weaponInstances.length <= 1) {
      protectedReason = '最后一件防身武器，不可抵扣';
    }
    return {
      uid: inst.uid,
      id: inst.id,
      name: def?.name ?? inst.id,
      zone,
      count: inst.count ?? 1,
      value: estimateCaseInstanceValue(board, inst),
      cells: board.cells(inst).length,
      lootTier: def?.lootTier,
      locked,
      protectedReason,
    };
  });
}

/** The legacy knife reserve is separate from the crafted knife's per-item durability. */
export function planRecovery(params: {
  board: AttacheCaseBoard;
  isExtractionMode: boolean;
  hp: number;
  maxHp: number;
  knife: number;
  maxKnife: number;
  effect: Pick<ShopOffer, 'healHp' | 'repairKnife' | 'repairMelee'>;
  payments?: readonly BarterCandidate[];
}) {
  const { board, isExtractionMode, hp, maxHp, knife, maxKnife, effect, payments = [] } = params;
  const retained = [...board.placed, ...carriedTray(board)].filter(
    (item) => !payments.some((p) => p.uid === item.uid),
  );
  const hasKnife = !isExtractionMode || retained.some((i) => i.id === 'combat_knife');
  const repairs = [];
  if (effect.repairMelee) {
    for (const item of retained) {
      const spec = SURVIVAL_REPAIR_SPEC[item.id];
      if (!spec) continue;
      const before = item.durability ?? spec.max;
      repairs.push({ item, before, after: Math.min(spec.max, before + effect.repairMelee) });
    }
  }
  return {
    hp: effect.healHp ? Math.min(maxHp, hp + effect.healHp) : hp,
    knife:
      hasKnife && effect.repairKnife ? Math.min(maxKnife, knife + effect.repairKnife) : knife,
    repairs,
  };
}

export function planBarter(params: {
  phase: FpsRunPhase;
  board: AttacheCaseBoard;
  currentShopOffers: readonly ShopOffer[];
  lockedIngredients: ReadonlySet<string>;
  offerIds: readonly string[];
  paymentUids: readonly string[];
}):
  | { ok: false; reason: string; spentValue?: number; requiredValue?: number }
  | {
      ok: true;
      offers: ShopOffer[];
      payments: BarterCandidate[];
      spentValue: number;
      requiredValue: number;
    } {
  const { phase, board, currentShopOffers, lockedIngredients, offerIds, paymentUids } = params;
  if (phase !== 'shop') return { ok: false, reason: '当前不在黑市商店阶段' };
  const uniqueOffers = [...new Set(offerIds)]
    .map((id) => currentShopOffers.find((o) => o.id === id && !o.purchased))
    .filter((o): o is ShopOffer => Boolean(o));
  if (uniqueOffers.length === 0) return { ok: false, reason: '请至少选择一件待购补给' };

  const candidates = new Map(
    listBarterCandidates(board, lockedIngredients).map((c) => [c.uid, c]),
  );
  const uniquePayments = [...new Set(paymentUids)];
  if (uniquePayments.length === 0) return { ok: false, reason: '请从背包勾选用于抵扣的物品' };

  const totalWeapons = [...board.placed, ...carriedTray(board)].filter((inst) => {
    const def = board.getDef(inst);
    return def?.type === 'weapon' || inst.id === 'combat_knife';
  });
  let weaponsSold = 0;
  let spentValue = 0;

  for (const uid of uniquePayments) {
    const cand = candidates.get(uid);
    if (!cand) return { ok: false, reason: '所选抵扣物品不存在' };
    if (cand.protectedReason) return { ok: false, reason: `「${cand.name}」${cand.protectedReason}` };
    const def = board.getDef(cand.id);
    if (def?.type === 'weapon' || cand.id === 'combat_knife') weaponsSold++;
    spentValue += cand.value;
  }
  if (weaponsSold >= totalWeapons.length) {
    return { ok: false, reason: '必须至少保留一件可用武器防身' };
  }

  const requiredValue = uniqueOffers.reduce((sum, o) => sum + o.requiredValue, 0);
  if (spentValue < requiredValue) {
    return {
      ok: false,
      reason: `抵扣估值不足（已选 ◆${spentValue} / 需 ◆${requiredValue}）`,
      spentValue,
      requiredValue,
    };
  }

  return {
    ok: true,
    offers: uniqueOffers,
    payments: uniquePayments.map((uid) => candidates.get(uid)!),
    spentValue,
    requiredValue,
  };
}
