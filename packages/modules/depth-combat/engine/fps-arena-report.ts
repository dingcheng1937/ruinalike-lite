import type {
  ArenaBattleReport,
  ArenaEnemy,
  ArenaSlotEntry,
  ArenaStats,
  CorridorMutatorDef,
} from './fps-arena-types.ts';

export function createEmptyArenaStats(): ArenaStats {
  return {
    shotsFired: 0,
    shotsHit: 0,
    misses: 0,
    headshots: 0,
    legHits: 0,
    parries: 0,
    blocks: 0,
    executions: 0,
    axesShotDown: 0,
    shatters: 0,
    elementalCombos: 0,
    modTriggers: 0,
    modBreakdown: {},
    propsTriggered: 0,
    ricochets: 0,
    damageDealt: 0,
    damageTaken: 0,
    interrupts: 0,
    dodges: 0,
    crouchEvades: 0,
    safeAvoids: 0,
    counterHits: 0,
    guardBreaks: 0,
    injuries: [],
  };
}

export function resolveEnemyLaneSide(
  livingEnemies: readonly ArenaEnemy[],
  uid?: string,
): 'left' | 'center' | 'right' {
  if (!uid) return 'center';
  const idx = livingEnemies.findIndex((e) => e.uid === uid);
  if (livingEnemies.length <= 1 || idx < 0) return 'center';
  if (livingEnemies.length === 2) return idx === 0 ? 'left' : 'right';
  return idx === 0 ? 'left' : idx === 1 ? 'center' : 'right';
}

export interface BuildArenaReportParams {
  outcome: 'victory' | 'defeated' | 'evacuated' | null;
  elapsedMs: number;
  mutator: CorridorMutatorDef | null;
  slots: readonly ArenaSlotEntry[];
  activeModLinks: readonly string[];
  stats: ArenaStats;
  remainingAmmo: Record<string, number>;
  hp: number;
  knife: number;
  shieldConsumed: boolean;
}

export function buildArenaBattleReport(params: BuildArenaReportParams): ArenaBattleReport {
  const { stats } = params;
  const notes: string[] = [];
  const topMod = Object.entries(stats.modBreakdown).sort((a, b) => b[1] - a[1])[0];
  if (topMod) {
    notes.push(`配件「${topMod[0]}」本战共触发 ${topMod[1]} 次。`);
  }
  if (stats.propsTriggered > 0) {
    notes.push(`本战引爆/触发走廊机关 ${stats.propsTriggered} 次，联动爆发 ${stats.elementalCombos} 次。`);
  }
  if (stats.axesShotDown > 0) {
    notes.push(`凌空击落飞斧 ${stats.axesShotDown} 次，成功化解远程施压。`);
  }
  if (stats.counterHits > 0) {
    notes.push(`精准防御后打出反击暴击 ${stats.counterHits} 次。`);
  }
  if (stats.guardBreaks > 0) {
    notes.push(`持续格挡导致耐力耗尽破防 ${stats.guardBreaks} 次。`);
  }
  if (stats.injuries.length > 0) {
    const worst = [...stats.injuries].sort((a, b) => b.dmg - a.dmg)[0];
    notes.push(`${worst.timeSec}s 因「${worst.note}」承受 ${worst.source} −${worst.dmg} HP。`);
  } else if (stats.misses >= 4) {
    notes.push(`本战零受伤，但脱靶消耗了 ${stats.misses} 发资源。`);
  } else {
    notes.push(params.outcome === 'evacuated' ? '本战零受伤撤离。' : '本战零受伤完成清场。');
  }

  return {
    outcome: params.outcome ?? 'victory',
    durationSec: Number((params.elapsedMs / 1000).toFixed(1)),
    mutator: params.mutator ?? undefined,
    buildSide: {
      activeWeapons: params.slots.filter((s) => s.kind === 'weapon').map((s) => s.label),
      activeModLinks: [...params.activeModLinks],
      modTriggers: stats.modTriggers,
      modBreakdown: { ...stats.modBreakdown },
      elementalCombos: stats.elementalCombos,
      shatters: stats.shatters,
      propsTriggered: stats.propsTriggered,
      remainingAmmo: { ...params.remainingAmmo },
      remainingHp: params.hp,
      remainingKnife: params.knife,
      shieldConsumed: params.shieldConsumed,
    },
    reactionSide: {
      shotsFired: stats.shotsFired,
      shotsHit: stats.shotsHit,
      misses: stats.misses,
      accuracyPct:
        stats.shotsFired > 0 ? Math.round((stats.shotsHit / stats.shotsFired) * 100) : 0,
      headshots: stats.headshots,
      legHits: stats.legHits,
      parries: stats.parries,
      blocks: stats.blocks,
      executions: stats.executions,
      axesShotDown: stats.axesShotDown,
      interrupts: stats.interrupts,
      dodges: stats.dodges,
      crouchEvades: stats.crouchEvades,
      safeAvoids: stats.safeAvoids,
      counterHits: stats.counterHits,
      guardBreaks: stats.guardBreaks,
      ricochets: stats.ricochets,
      damageDealt: stats.damageDealt,
      damageTaken: stats.damageTaken,
      injuries: [...stats.injuries],
    },
    tacticalNotes: notes.slice(0, 4),
  };
}
