import type { AttacheCaseBoard, CaseInstance } from '../../../../shared/case/engine/case-board.ts';
import { kitRecipes, planCombineKit, planKitRepair, storagePage, type Formula } from '../../engine/field-kit.ts';
import { draftRewards, type FpsRunController, type RunDraftOption } from '../../engine/fps-run.ts';
import { SURVIVAL_CRAFT_OUTPUTS, SURVIVAL_REPAIR_SPEC } from '../../engine/fps-run-catalog.ts';

type Recipe = ReturnType<typeof kitRecipes>[number];

function stock(board: AttacheCaseBoard, locked?: ReadonlySet<string>) {
  const counts = new Map<string, number>();
  for (const i of [...board.bags, ...board.placed, ...board.tray]) {
    if (!locked?.has(i.uid)) counts.set(i.id, (counts.get(i.id) ?? 0) + (i.count ?? 1));
  }
  return counts;
}

export function outputName(board: AttacheCaseBoard, recipeId: string, result: string) {
  const count = SURVIVAL_CRAFT_OUTPUTS[recipeId]?.count ?? 1;
  return board.getDef(result)!.name + (count > 1 ? ' ×' + count : '');
}

export interface DepartureNotice {
  message: string;
  action: string;
  target?: CaseInstance;
}

/** Only the equipped grid supplies ammunition. Craft locks never prevent firing. */
export function departureNotices(board: AttacheCaseBoard, locked: ReadonlySet<string>) {
  const notices: DepartureNotice[] = [];
  const seen = new Set<string>();
  for (const item of board.placed) {
    // In a regular run each weapon ID has one slot, bound to its first instance.
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const name = board.getDef(item)!.name;
    const repair = item.durability === 0 && planKitRepair(board, item, locked);
    if (repair) {
      const material = repair.material ? '可用' + repair.matName + '修理' : '需要未锁定的' + repair.matName;
      notices.push({ message: name + '已损坏，' + material, action: '查看武器', target: item });
      continue;
    }
    if (item.id !== 'bow' && item.id !== 'crossbow') continue;
    const matches = (i: CaseInstance) =>
      (i.count ?? 1) > 0 && (item.id === 'bow' ? i.id === 'arrow' : i.id === 'bolt' || i.id === 'piercer');
    if (board.placed.some(matches)) continue;
    const stored = board.tray.find(matches);
    if (stored) {
      notices.push({
        message: board.getDef(stored)!.name + '在主背包，双击放入装备栏',
        action: '定位弹药',
        target: stored,
      });
    } else {
      notices.push({
        message: name + (item.id === 'bow' ? '缺木箭' : '缺弩矢'),
        action: '查看配方',
      });
    }
  }
  return notices;
}

/** Describe competing uses. The recipe book still checks layout, adjacency and space. */
export function lastMaterialHint(board: AttacheCaseBoard, locked: ReadonlySet<string>) {
  const counts = stock(board, locked);
  const sticks = counts.get('sticks');
  const scrap = counts.get('scrap');
  if (sticks !== 1 && scrap !== 1) return '';
  const woodUses: string[] = [];
  const ironUses = new Set<string>();
  for (const r of kitRecipes(board)) {
    if (!r.ingredients.includes('sticks') || !r.ingredients.every(id => counts.get(id))) continue;
    const result = outputName(board, r.id, r.resultId);
    if (!r.ingredients.includes('scrap')) woodUses.push('制' + result);
    else if (scrap === 1) ironUses.add('配木条束制' + result);
    else woodUses.push('加铁片制' + result);
  }
  if (scrap === 1) {
    for (const item of [...board.placed, ...board.tray]) {
      const repair = planKitRepair(board, item, locked);
      if (repair?.mat === 'scrap' && repair.after > repair.cur) {
        ironUses.add(`修${board.getDef(item)!.name}（耐久 +${repair.after - repair.cur}）`);
      }
    }
  }
  const hints: string[] = [];
  if (sticks === 1 && woodUses.length) hints.push('可用木条束剩 1 份，' + woodUses.join(' / '));
  if (ironUses.size) hints.push('可用铁片剩 1 份，' + [...ironUses].join(' / '));
  return hints.join('　·　');
}

/** Only describe uses of this reward. Placement is checked later, after the player picks a route. */
export function draftPreview(run: FpsRunController, option: RunDraftOption) {
  const { board } = run;
  const held = stock(board);
  const next = board.fork();
  const received = new Set<string>();
  const items = draftRewards(option).map(({ itemId, count }) => {
    const before = held.get(itemId) ?? 0;
    // Adding to an existing locked stack does not unlock its new units.
    for (const stack of next.addItemToTray(itemId, count)) received.add(stack.uid);
    return { id: itemId, name: board.getDef(itemId)!.name, before, count };
  });
  // The market takes entire stacks, including existing units merged into a reward.
  const stacks = run.listBarterCandidates(next).filter((c) => received.has(c.uid));
  const barterValue = stacks.reduce((sum, c) => sum + (c.protectedReason ? 0 : c.value), 0);
  const merged = [...board.placed, ...board.tray].some((i) => received.has(i.uid));
  const protectedStack = stacks.some((c) => c.protectedReason);
  const counts = stock(next, run.lockedIngredients);
  const gained = new Set(items.map((i) => i.id));
  const uses = new Set<string>();
  for (const recipe of run.extractionRecipesAt(run.stageIndex + 1)) {
    if (!recipe.ingredients.some((id) => gained.has(id))) continue;
    const missing = recipe.ingredients.filter((id) => !counts.get(id));
    const need = missing.map((id) => (held.has(id) ? '先解锁' : '缺') + board.getDef(id)!.name).join('、');
    uses.add(outputName(board, recipe.id, recipe.resultId) + (need ? '（' + need + '）' : ''));
  }
  for (const i of [...board.placed, ...board.tray]) {
    const spec = SURVIVAL_REPAIR_SPEC[i.id];
    if (spec && gained.has(spec.mat) && (i.durability ?? spec.max) < spec.max) {
      const need = counts.get(spec.mat) ? '' : '（先解锁' + spec.matName + '）';
      uses.add('修' + board.getDef(i)!.name + need);
    }
  }
  return {
    items, uses: [...uses], barterValue, merged, protectedStack,
    shapeLabel: option.shapeLabel.replace('◆', '标价 ◆'),
  };
}

export function weaponCondition(run: FpsRunController) {
  if (!run.isExtractionMode) return '刀耐久 ' + run.knife + '/' + run.maxKnife;
  const conditions: string[] = [];
  for (const item of [...run.board.placed, ...run.board.tray]) {
    const spec = SURVIVAL_REPAIR_SPEC[item.id];
    const name = run.board.getDef(item)?.name ?? item.id;
    if (item.id === 'combat_knife') conditions.push(name + ' ' + run.knife + '/' + run.maxKnife);
    else if (spec) conditions.push(name + ' ' + (item.durability ?? spec.max) + '/' + spec.max);
  }
  return conditions.length ? '耐久 · ' + conditions.join('、') : '';
}

function recoveryGains(run: FpsRunController, recovery: ReturnType<FpsRunController['planRecovery']>) {
  const gains: string[] = [];
  if (recovery.hp > run.hp) gains.push('生命 +' + (recovery.hp - run.hp));
  if (recovery.knife > run.knife) {
    const name = run.board.getDef('combat_knife')?.name ?? '刀';
    gains.push(name + '耐久 +' + (recovery.knife - run.knife));
  }
  for (const { item, before, after } of recovery.repairs) {
    if (after > before) gains.push(run.board.getDef(item)!.name + '耐久 +' + (after - before));
  }
  return gains;
}

export function restPreview(run: FpsRunController) {
  return recoveryGains(run, run.planRest()).join(' / ') || '当前无收益';
}

/** Payment consumes whole stacks. The same item can also be in one or more offers. */
export function barterPreview(run: FpsRunController, offers: string[], payments: string[]) {
  const plan = run.planBarter(offers, payments);
  if (!plan.ok) return { error: plan.reason };
  const counts = stock(run.board);
  const deltas = new Map<string, number>();
  const add = (id: string, n: number) => deltas.set(id, (deltas.get(id) ?? 0) + n);
  const services: string[] = [];
  for (const payment of plan.payments) add(payment.id, -payment.count);
  for (const offer of plan.offers) {
    for (const reward of offer.rewards ?? []) add(reward.itemId, reward.count);
    if (!offer.healHp && !offer.repairKnife && !offer.repairMelee) continue;
    const gains = recoveryGains(run, run.planRecovery(offer, plan.payments));
    services.push(...(gains.length ? gains : ['当前无需整修']));
  }
  const changes = [...deltas].map(([id, delta]) => ({
    id,
    name: run.board.getDef(id)!.name,
    delta,
    after: (counts.get(id) ?? 0) + delta,
  }));
  return { changes, services };
}

/** A craft or repair uses one unit per input. Another stack can keep a use available. */
export function consumptionHint(
  board: AttacheCaseBoard,
  locked: ReadonlySet<string>,
  inputs: CaseInstance[],
  recipeId?: string,
) {
  const before = stock(board, locked);
  const after = new Map(before);
  for (const i of inputs) after.set(i.id, after.get(i.id)! - 1);
  const spent = inputs.map((i) => board.getDef(i)!.name + ' −1（余' + after.get(i.id) + '）');
  const lost = new Set<string>();
  for (const recipe of kitRecipes(board)) {
    if (recipe.id === recipeId || !recipe.ingredients.every((id) => before.get(id))) continue;
    if (recipe.ingredients.some((id) => !after.get(id)))
      lost.add('制' + board.getDef(recipe.resultId)!.name);
  }
  if (recipeId) {
    for (const i of [...board.placed, ...board.tray]) {
      const spec = SURVIVAL_REPAIR_SPEC[i.id];
      if (
        spec &&
        before.get(spec.mat) &&
        !after.get(spec.mat) &&
        (i.durability ?? spec.max) < spec.max
      ) {
        lost.add('修' + board.getDef(i)!.name);
      }
    }
  }
  const hint = '可用材料 · ' + spent.join('、');
  return lost.size ? hint + ' · 余料不足以' + [...lost].join('、') : hint;
}

/** Explain missing buttons without independently deciding whether a craft can commit. */
export function recipeObstacle(
  board: AttacheCaseBoard,
  locked: ReadonlySet<string>,
  recipe: Recipe,
  visible: Formula[],
  page: number,
): string {
  const matches = visible.filter((f) => f.id === recipe.id);
  if (matches.length) {
    let error = '';
    for (const match of matches) {
      const plan = planCombineKit(board, match, locked);
      if (plan.ok) return '';
      error = plan.error;
    }
    return error;
  }
  const items = [...board.bags, ...board.placed, ...board.tray];
  const needs: string[] = [];
  const pages = recipe.ingredients.map((id) => {
    const all = items.filter((i) => i.id === id);
    const free = all.filter((i) => !locked.has(i.uid));
    if (!free.length) needs.push((all.length ? '已锁定' : '缺少') + board.getDef(id)!.name);
    return new Set(free.map((i) => (board.tray.includes(i) ? storagePage(board, i) : -1)));
  });
  if (needs.length) return needs.join('、');
  if (board.directCraft) return '';
  const shared = [...pages[0]].filter((p) => pages.every((set) => set.has(p)));
  if (!shared.length) return '请把材料移到同一区域、同一页并贴边';
  if (!shared.includes(-1) && !shared.includes(page))
    return '请查看主背包第 ' + (shared[0] + 1) + ' 页';
  return '请将材料贴边相邻';
}
