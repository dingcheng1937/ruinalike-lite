import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import { carriedTray } from './field-kit.ts';
import { estimateCaseInstanceValue } from './fps-run-catalog.ts';
import type {
  AgentContractId,
  ExtractedItemRecord,
  LockdownLevel,
  RunSummary,
  StageRunReport,
} from './extraction-types.ts';

export function collectBoardInventoryRecords(board: AttacheCaseBoard): ExtractedItemRecord[] {
  const all = [...board.placed, ...carriedTray(board)];
  return all.map((inst) => {
    const def = board.getDef(inst);
    return {
      id: inst.id,
      name: def?.name ?? inst.id,
      count: inst.count ?? 1,
      durability: inst.durability,
      value: estimateCaseInstanceValue(board, inst),
      lootTier: def?.lootTier,
    };
  });
}

/** Each item is rounded once, including items later sold or sent to the stash. */
export function previewExtraction(board: AttacheCaseBoard, multiplier: number) {
  const items = collectBoardInventoryRecords(board).map((item) => ({
    ...item,
    value: Math.round(item.value * multiplier),
  }));
  return { items, total: items.reduce((sum, item) => sum + item.value, 0) };
}

export function buildRunSummary(params: {
  board: AttacheCaseBoard;
  seed: number;
  lockdownLevel: LockdownLevel;
  contractId: AgentContractId;
  outcome: 'victory' | 'defeated' | null;
  extractionStatus: RunSummary['extractionStatus'] | null;
  isExtractionMode: boolean;
  totalStages: number;
  hp: number;
  knife: number;
  extractionMultiplier: number;
  safePocketTier: number;
  lockedIngredients: ReadonlySet<string>;
  reports: readonly StageRunReport[];
}): RunSummary {
  const {
    board,
    seed,
    lockdownLevel,
    contractId,
    outcome,
    extractionStatus,
    isExtractionMode,
    totalStages,
    hp,
    knife,
    extractionMultiplier,
    safePocketTier,
    lockedIngredients,
    reports,
  } = params;

  let fired = 0;
  let hit = 0;
  let modTriggers = 0;
  let combos = 0;
  let props = 0;
  let dmgTaken = 0;
  let axes = 0;
  let parries = 0;
  let headshots = 0;

  for (const st of reports) {
    fired += st.report.reactionSide.shotsFired;
    hit += st.report.reactionSide.shotsHit;
    modTriggers += st.report.buildSide.modTriggers;
    combos += st.report.buildSide.elementalCombos;
    props += st.report.buildSide.propsTriggered;
    dmgTaken += st.report.reactionSide.damageTaken;
    axes += st.report.reactionSide.axesShotDown;
    parries += st.report.reactionSide.parries;
    headshots += st.report.reactionSide.headshots;
  }

  const accuracyPct = fired > 0 ? Math.round((hit / fired) * 100) : 0;
  const score =
    (outcome === 'victory' ? 50 : 0) +
    Math.round(accuracyPct * 0.25) +
    Math.min(20, modTriggers * 2 + combos * 4 + props * 3) +
    (dmgTaken === 0 ? 15 : dmgTaken <= 30 ? 8 : 0);
  const grade: RunSummary['grade'] =
    outcome !== 'victory'
      ? 'C'
      : score >= 88
        ? 'S'
        : score >= 70
          ? 'A'
          : score >= 52
            ? 'B'
            : 'C';

  const medals: string[] = [];
  if (outcome === 'victory' && dmgTaken === 0) medals.push('零伤突围');
  if (combos >= 2) medals.push('元素炼金');
  if (axes >= 1 || parries >= 1) medals.push('弹反大师');
  if (headshots >= 4 && accuracyPct >= 65) medals.push('精准死神');
  if (props >= 2) medals.push('爆破专家');

  let extractedItems: ExtractedItemRecord[] = [];
  let rescuedItems: ExtractedItemRecord[] = [];
  let extractedValue = 0;
  let lostValue = 0;

  if (outcome === 'victory') {
    const extraction = previewExtraction(board, extractionMultiplier);
    extractedItems = extraction.items;
    extractedValue = extraction.total;
    if (extractionStatus === 'deep_extracted') medals.push('深层满载撤离');
    else if (isExtractionMode) medals.push('安全撤离');
    if (isExtractionMode && lockdownLevel >= 2) medals.push(`封锁 Lv.${lockdownLevel} 突围`);
  } else if (isExtractionMode) {
    const carried = [...board.placed, ...carriedTray(board)];
    const sorted = [...carried].sort((a, b) => {
      const lockA = lockedIngredients.has(a.uid) ? 1 : 0;
      const lockB = lockedIngredients.has(b.uid) ? 1 : 0;
      if (lockA !== lockB) return lockB - lockA;
      return estimateCaseInstanceValue(board, b) - estimateCaseInstanceValue(board, a);
    });
    const nonWeapons = sorted.filter((i) => board.getDef(i)?.type !== 'weapon');
    const rescuedSet = new Set(nonWeapons.slice(0, safePocketTier).map((i) => i.uid));
    for (const inst of carried) {
      const def = board.getDef(inst);
      const val = estimateCaseInstanceValue(board, inst);
      const rec: ExtractedItemRecord = {
        id: inst.id,
        name: def?.name ?? inst.id,
        count: inst.count ?? 1,
        durability: inst.durability,
        value: val,
        lootTier: def?.lootTier,
      };
      if (rescuedSet.has(inst.uid)) {
        rescuedItems.push(rec);
        extractedValue += val;
      } else {
        lostValue += val;
      }
    }
  }

  return {
    outcome: outcome ?? 'defeated',
    extractionStatus:
      extractionStatus ?? (outcome === 'victory' ? 'classic_win' : 'kia'),
    seed,
    lockdownLevel,
    contractId,
    stagesCleared: reports.filter((stage) => stage.report.outcome === 'victory').length,
    totalStages,
    grade,
    accuracyPct,
    totalModTriggers: modTriggers,
    totalCombos: combos,
    totalPropsTriggered: props,
    totalDamageTaken: dmgTaken,
    finalHp: hp,
    finalKnife: knife,
    medals,
    extractionMultiplier,
    extractedValue,
    extractedItems,
    rescuedItems,
    lostValue,
  };
}
