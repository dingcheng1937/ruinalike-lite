import type { ExtractedItemRecord, FpsRunMetaBonuses, RunSummary } from '../../engine/fps-run';
import { loadSavedCorridorStyle, type CorridorStylePresetId } from '../hud/corridor-postfx';

export const STYLE_OPTIONS: readonly CorridorStylePresetId[] = ['realistic', 'comic_ink'];

export function loadSpectrumStyle() {
  const { preset, ps1Tier } = loadSavedCorridorStyle();
  return { preset: STYLE_OPTIONS.includes(preset) ? preset : STYLE_OPTIONS[0], ps1Tier };
}

export interface SavedRunRecord {
  bestGrade: RunSummary['grade'];
  wins: number;
  runs: number;
}

export interface StashItemEntry {
  stashUid: string;
  id: string;
  name: string;
  count: number;
  durability?: number;
  value: number;
  lootTier?: 'contraband' | 'relic' | 'gear';
}

export type MetaUpgradeKey = keyof Required<FpsRunMetaBonuses>;

export interface SpectrumMetaProfile {
  supplyPoints: number;
  extractions: number;
  deepExtractions: number;
  stash: StashItemEntry[];
  upgrades: Required<FpsRunMetaBonuses>;
}

export interface MetaUpgradeDef {
  key: MetaUpgradeKey;
  title: string;
  costs: readonly number[];
  tiers: readonly string[];
}

export const STASH_CAPACITY = 24;

export const META_UPGRADE_DEFS: readonly MetaUpgradeDef[] = [
  {
    key: 'packTier',
    title: '战术扩容包具',
    costs: [45, 95],
    tiers: ['基础双包（12格）', '上包升级战术宽包（14格）', '双战术宽包（16格）'],
  },
  {
    key: 'safePocketTier',
    title: '阵亡保险安全箱',
    costs: [50, 110],
    tiers: ['无保险（阵亡全损）', '自动抢救 1 件最高值遗物/战利品', '自动抢救 2 件最高值遗物/战利品'],
  },
  {
    key: 'barterTier',
    title: '黑市议价渠道',
    costs: [40, 80, 130],
    tiers: ['标准黑市溢价', '黑市要价 −10%', '黑市要价 −18%', '黑市要价 −25%'],
  },
  {
    key: 'bladeTier',
    title: '军工锻造与体魄',
    costs: [45, 90],
    tiers: ['100 HP / 60 刀耐久', '110 HP / 80 刀耐久', '120 HP / 100 刀耐久'],
  },
];

const RECORD_KEY = 'ruinalike_fps_run_record_v1';
const META_KEY = 'ruinalike_spectrum_meta_v2';
const GRADE_RANK: Record<SavedRunRecord['bestGrade'], number> = { C: 1, B: 2, A: 3, S: 4 };

function defaultMetaProfile(): SpectrumMetaProfile {
  return {
    supplyPoints: 60,
    extractions: 0,
    deepExtractions: 0,
    stash: [
      {
        stashUid: 'init_stash_1',
        id: 'cryo_catalyst',
        name: '冷凝触媒',
        count: 1,
        value: 36,
      },
      {
        stashUid: 'init_stash_2',
        id: 'spray',
        name: '急救喷雾',
        count: 1,
        value: 26,
      },
    ],
    upgrades: {
      packTier: 0,
      safePocketTier: 0,
      barterTier: 0,
      bladeTier: 0,
    },
  };
}

export function loadMetaProfile(): SpectrumMetaProfile {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return defaultMetaProfile();
    const parsed = JSON.parse(raw) as Partial<SpectrumMetaProfile>;
    const up = (parsed.upgrades ?? {}) as Partial<Required<FpsRunMetaBonuses>>;
    return {
      supplyPoints: Math.max(0, Math.floor(Number(parsed.supplyPoints) || 0)),
      extractions: Math.max(0, Math.floor(Number(parsed.extractions) || 0)),
      deepExtractions: Math.max(0, Math.floor(Number(parsed.deepExtractions) || 0)),
      stash: Array.isArray(parsed.stash) ? parsed.stash.slice(0, STASH_CAPACITY) : [],
      upgrades: {
        packTier: Math.max(0, Math.min(2, Math.floor(Number(up.packTier) || 0))),
        safePocketTier: Math.max(0, Math.min(2, Math.floor(Number(up.safePocketTier) || 0))),
        barterTier: Math.max(0, Math.min(3, Math.floor(Number(up.barterTier) || 0))),
        bladeTier: Math.max(0, Math.min(2, Math.floor(Number(up.bladeTier) || 0))),
      },
    };
  } catch {
    return defaultMetaProfile();
  }
}

export function saveMetaProfile(profile: SpectrumMetaProfile): SpectrumMetaProfile {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(profile));
  } catch {
    /* ignore storage errors */
  }
  return profile;
}

export function buyMetaUpgrade(key: MetaUpgradeKey): {
  ok: boolean;
  reason?: string;
  profile: SpectrumMetaProfile;
} {
  const profile = loadMetaProfile();
  const def = META_UPGRADE_DEFS.find((d) => d.key === key);
  if (!def) return { ok: false, reason: '未知升级项', profile };
  const tier = profile.upgrades[key];
  if (tier >= def.costs.length) return { ok: false, reason: '已达最高等级', profile };
  const cost = def.costs[tier];
  if (profile.supplyPoints < cost) {
    return { ok: false, reason: `配给点不足（需 ◆${cost}）`, profile };
  }
  profile.supplyPoints -= cost;
  profile.upgrades[key] = tier + 1;
  saveMetaProfile(profile);
  return { ok: true, profile };
}

export function sellStashItem(stashUid: string): {
  ok: boolean;
  gained: number;
  profile: SpectrumMetaProfile;
} {
  const profile = loadMetaProfile();
  const idx = profile.stash.findIndex((s) => s.stashUid === stashUid);
  if (idx < 0) return { ok: false, gained: 0, profile };
  const [removed] = profile.stash.splice(idx, 1);
  profile.supplyPoints += removed.value;
  saveMetaProfile(profile);
  return { ok: true, gained: removed.value, profile };
}

export function withdrawStashItem(stashUid: string): {
  ok: boolean;
  entry?: StashItemEntry;
  profile: SpectrumMetaProfile;
} {
  const profile = loadMetaProfile();
  const idx = profile.stash.findIndex((s) => s.stashUid === stashUid);
  if (idx < 0) return { ok: false, profile };
  const [entry] = profile.stash.splice(idx, 1);
  saveMetaProfile(profile);
  return { ok: true, entry, profile };
}

export function depositSingleItemToStash(item: ExtractedItemRecord): {
  ok: boolean;
  liquidatedValue: number;
  profile: SpectrumMetaProfile;
} {
  const profile = loadMetaProfile();
  if (profile.stash.length >= STASH_CAPACITY) {
    profile.supplyPoints += item.value;
    saveMetaProfile(profile);
    return { ok: true, liquidatedValue: item.value, profile };
  }
  profile.stash.push({
    stashUid: `stash_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ...item,
  });
  saveMetaProfile(profile);
  return { ok: true, liquidatedValue: 0, profile };
}

export function settleRunExtractionToMeta(summary: RunSummary): {
  profile: SpectrumMetaProfile;
  pointsGained: number;
  stashedItems: ExtractedItemRecord[];
} {
  const profile = loadMetaProfile();
  let pointsGained = 0;
  const stashedItems: ExtractedItemRecord[] = [];

  if (summary.outcome === 'victory') {
    profile.extractions += 1;
    if (summary.extractionStatus === 'deep_extracted') profile.deepExtractions += 1;

    // Contraband automatically cashes out at extraction; high-tier relics, extra weapons, and meds enter stash (or liquidate if stash is full).
    const starterFreeSet = new Set(['sls_pistol', 'combat_knife']);
    let keptPistol = false;
    let keptKnife = false;

    for (const item of summary.extractedItems) {
      if (item.id === 'sls_pistol' && !keptPistol) {
        keptPistol = true;
        pointsGained += Math.round(item.value * 0.35);
        continue;
      }
      if (item.id === 'combat_knife' && !keptKnife) {
        keptKnife = true;
        pointsGained += Math.round(item.value * 0.35);
        continue;
      }
      if (item.lootTier === 'contraband' || starterFreeSet.has(item.id)) {
        pointsGained += item.value;
      } else if (profile.stash.length < STASH_CAPACITY) {
        profile.stash.push({
          stashUid: `ext_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ...item,
        });
        stashedItems.push(item);
      } else {
        pointsGained += item.value;
      }
    }
  } else if (summary.rescuedItems.length > 0) {
    for (const item of summary.rescuedItems) {
      if (item.lootTier === 'contraband' || profile.stash.length >= STASH_CAPACITY) {
        pointsGained += item.value;
      } else {
        profile.stash.push({
          stashUid: `safe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ...item,
        });
        stashedItems.push(item);
      }
    }
  }

  profile.supplyPoints += pointsGained;
  saveMetaProfile(profile);
  return { profile, pointsGained, stashedItems };
}

export function loadRecord(): SavedRunRecord {
  try {
    const raw = localStorage.getItem(RECORD_KEY);
    if (!raw) return { bestGrade: 'C', wins: 0, runs: 0 };
    const parsed = JSON.parse(raw) as Partial<SavedRunRecord>;
    return {
      bestGrade: parsed.bestGrade && Object.hasOwn(GRADE_RANK, parsed.bestGrade) ? parsed.bestGrade : 'C',
      wins: Number(parsed.wins) || 0,
      runs: Number(parsed.runs) || 0,
    };
  } catch {
    return { bestGrade: 'C', wins: 0, runs: 0 };
  }
}

export function saveRunResult(grade: SavedRunRecord['bestGrade'], won: boolean): SavedRunRecord {
  const cur = loadRecord();
  const next: SavedRunRecord = {
    bestGrade: GRADE_RANK[grade] > GRADE_RANK[cur.bestGrade] ? grade : cur.bestGrade,
    wins: cur.wins + (won ? 1 : 0),
    runs: cur.runs + 1,
  };
  try {
    localStorage.setItem(RECORD_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  return next;
}
