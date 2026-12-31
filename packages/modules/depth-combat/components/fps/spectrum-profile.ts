import type {
  ExtractedItemRecord,
  FpsRunController,
  FpsRunMetaBonuses,
  LockdownLevel,
  RunSummary,
} from '../../engine/fps-run.ts';
import { loadSavedCorridorStyle, type CorridorStylePresetId } from '../hud/corridor-postfx.ts';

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
  unlocked: boolean;
  supplyPoints: number;
  extractions: number;
  deepExtractions: number;
  maxLockdownUnlocked: LockdownLevel;
  bestLockdownCleared: number;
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

export type ProfileStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Start demos from the same two save records, but keep all subsequent writes
 * (including legacy migration) private to this instance. Never swap global storage. */
export function createDemoProfileStorage(): ProfileStorage {
  const snapshot = new Map<string, string>();
  try {
    for (const key of [META_KEY, RECORD_KEY]) {
      const value = localStorage.getItem(key);
      if (value !== null) snapshot.set(key, value);
    }
  } catch {
    // With browser storage blocked, start from the same defaults as a new player.
    snapshot.clear();
  }
  return {
    getItem: key => snapshot.get(key) ?? null,
    setItem(key, value) { snapshot.set(key, value); },
  };
}
const GRADE_RANK: Record<SavedRunRecord['bestGrade'], number> = { C: 1, B: 2, A: 3, S: 4 };

export function defaultMetaProfile(): SpectrumMetaProfile {
  return {
    unlocked: false,
    supplyPoints: 60,
    extractions: 0,
    deepExtractions: 0,
    maxLockdownUnlocked: 0,
    bestLockdownCleared: -1,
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

// The old game also saved the untouched starter inventory on defeat. A v2 key
// alone is not evidence of warehouse use. A return creates a new stashUid.
function hasLegacyProgress(profile: SpectrumMetaProfile, saved: Partial<SpectrumMetaProfile>) {
  const initial = defaultMetaProfile();
  if (
    profile.extractions > 0 ||
    profile.deepExtractions > 0 ||
    Object.values(profile.upgrades).some((tier) => tier > 0) ||
    (typeof saved.supplyPoints === 'number' && profile.supplyPoints !== initial.supplyPoints)
  ) return true;
  if (!Array.isArray(saved.stash)) return false;
  if (profile.stash.length !== initial.stash.length) return true;
  return initial.stash.some((starter) => {
    const item = profile.stash.find((entry) => entry.stashUid === starter.stashUid);
    return !item || item.id !== starter.id || item.count !== starter.count ||
      item.value !== starter.value || item.durability !== starter.durability;
  });
}

export function loadMetaProfile(storage?: ProfileStorage): SpectrumMetaProfile {
  try {
    const raw = (storage ?? localStorage).getItem(META_KEY);
    if (!raw) return defaultMetaProfile();
    const parsed = JSON.parse(raw) as Partial<SpectrumMetaProfile>;
    const up = (parsed.upgrades ?? {}) as Partial<Required<FpsRunMetaBonuses>>;
    const extractions = Math.max(0, Math.floor(Number(parsed.extractions) || 0));
    const maxLockdownUnlocked = Math.max(
      0,
      Math.min(
        3,
        typeof parsed.maxLockdownUnlocked === 'number'
          ? Math.floor(parsed.maxLockdownUnlocked)
          : extractions > 0
            ? 1
            : 0,
      ),
    ) as LockdownLevel;
    const bestLockdownCleared =
      typeof parsed.bestLockdownCleared === 'number'
        ? Math.max(-1, Math.min(3, Math.floor(parsed.bestLockdownCleared)))
        : extractions > 0
          ? 0
          : -1;
    const profile: SpectrumMetaProfile = {
      unlocked: parsed.unlocked === true,
      supplyPoints: Math.max(0, Math.floor(Number(parsed.supplyPoints) || 0)),
      extractions,
      deepExtractions: Math.max(0, Math.floor(Number(parsed.deepExtractions) || 0)),
      maxLockdownUnlocked,
      bestLockdownCleared,
      stash: Array.isArray(parsed.stash) ? parsed.stash.slice(0, STASH_CAPACITY) : [],
      upgrades: {
        packTier: Math.max(0, Math.min(2, Math.floor(Number(up.packTier) || 0))),
        safePocketTier: Math.max(0, Math.min(2, Math.floor(Number(up.safePocketTier) || 0))),
        barterTier: Math.max(0, Math.min(3, Math.floor(Number(up.barterTier) || 0))),
        bladeTier: Math.max(0, Math.min(2, Math.floor(Number(up.bladeTier) || 0))),
      },
    };
    if (typeof parsed.unlocked !== 'boolean') {
      profile.unlocked = hasLegacyProgress(profile, parsed);
      saveMetaProfile(profile, storage);
    }
    return profile;
  } catch {
    return defaultMetaProfile();
  }
}

export function saveMetaProfile(profile: SpectrumMetaProfile, storage?: ProfileStorage): SpectrumMetaProfile | null {
  try {
    (storage ?? localStorage).setItem(META_KEY, JSON.stringify(profile));
  } catch {
    return null;
  }
  return profile;
}

interface MetaChange {
  ok: boolean;
  reason?: string;
  profile: SpectrumMetaProfile;
}

const LOCKED = '首次从搜打撤主线成功撤离后解锁局外仓库与养成';

function saveFailed(storage?: ProfileStorage): MetaChange {
  return { ok: false, reason: '局外档案保存失败，请检查浏览器存储空间', profile: loadMetaProfile(storage) };
}

export function buyMetaUpgrade(key: MetaUpgradeKey, storage?: ProfileStorage): MetaChange {
  const profile = loadMetaProfile(storage);
  if (!profile.unlocked) return { ok: false, reason: LOCKED, profile };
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
  if (!saveMetaProfile(profile, storage)) return saveFailed(storage);
  return { ok: true, profile };
}

type Pending = FpsRunController['pendingWithdrawals'];

/** Prep is provisional. Until departure, the saved stash still owns every reserved unit. */
export function availableStash(profile: SpectrumMetaProfile, pending?: Pending): StashItemEntry[] {
  if (!profile.unlocked) return [];
  if (!pending?.size) return profile.stash;
  return profile.stash.flatMap((entry) => {
    const held = pending.get(entry.stashUid);
    if (!held) return [entry];
    if (held.count >= entry.count || held.value > entry.value) return [];
    return [{ ...entry, count: entry.count - held.count, value: entry.value - held.value }];
  });
}

export function sellStashItem(stashUid: string, pending?: Pending, storage?: ProfileStorage): MetaChange & { gained: number } {
  const profile = loadMetaProfile(storage);
  if (!profile.unlocked) return { ok: false, reason: LOCKED, gained: 0, profile };
  const sale = availableStash(profile, pending).find((s) => s.stashUid === stashUid);
  if (!sale) return { ok: false, gained: 0, profile };
  const held = pending?.get(stashUid);
  const idx = profile.stash.findIndex((s) => s.stashUid === stashUid);
  if (held) profile.stash[idx] = { ...sale, ...held };
  else profile.stash.splice(idx, 1);
  profile.supplyPoints += sale.value;
  if (!saveMetaProfile(profile, storage)) return { ...saveFailed(storage), gained: 0 };
  return { ok: true, gained: sale.value, profile };
}

/** Check the latest save again, so two open tabs cannot both depart with the same item. */
export function commitStashWithdrawals(pending: Pending, storage?: ProfileStorage): MetaChange {
  const profile = loadMetaProfile(storage);
  if (!pending.size) return { ok: true, profile };
  if (!profile.unlocked) return { ok: false, reason: LOCKED, profile };
  for (const [uid, held] of pending) {
    const entry = profile.stash.find((item) => item.stashUid === uid);
    if (!entry || entry.id !== held.id || entry.count < held.count || entry.value < held.value ||
        (entry.count === held.count && entry.value !== held.value)) {
      return { ok: false, reason: '局外仓库已变动，请返回标题重新整备', profile };
    }
  }
  profile.stash = availableStash(profile, pending);
  if (!saveMetaProfile(profile, storage)) return saveFailed(storage);
  pending.clear();
  return { ok: true, profile };
}

interface SettlementPlan {
  pointsGained: number;
  stashedItems: ExtractedItemRecord[];
}

/** Values already include the run multiplier. Preserve the order when the stash is nearly full. */
export function planExtractionSettlement(
  items: readonly ExtractedItemRecord[],
  stashCount: number,
  source: 'extraction' | 'insurance' = 'extraction',
): SettlementPlan {
  let pointsGained = 0;
  const stashedItems: ExtractedItemRecord[] = [];
  const discounted = new Set<string>();
  for (const item of items) {
    if (source === 'extraction' && (item.id === 'sls_pistol' || item.id === 'combat_knife')) {
      pointsGained += discounted.has(item.id) ? item.value : Math.round(item.value * 0.35);
      discounted.add(item.id);
    } else if (item.lootTier === 'contraband' || stashCount + stashedItems.length >= STASH_CAPACITY) {
      pointsGained += item.value;
    } else {
      stashedItems.push(item);
    }
  }
  return { pointsGained, stashedItems };
}

export function settleRunExtractionToMeta(summary: RunSummary, storage?: ProfileStorage): MetaChange & SettlementPlan {
  const profile = loadMetaProfile(storage);
  const extracted = summary.outcome === 'victory' &&
    (summary.extractionStatus === 'extracted' || summary.extractionStatus === 'deep_extracted');
  if (extracted) {
    profile.unlocked = true;
    profile.extractions += 1;
    if (summary.extractionStatus === 'deep_extracted') profile.deepExtractions += 1;
    const clearedLevel = summary.lockdownLevel ?? 0;
    if (clearedLevel > profile.bestLockdownCleared) profile.bestLockdownCleared = clearedLevel;
    if (clearedLevel >= profile.maxLockdownUnlocked && profile.maxLockdownUnlocked < 3) {
      profile.maxLockdownUnlocked = (profile.maxLockdownUnlocked + 1) as LockdownLevel;
    }
  } else if (summary.outcome === 'defeated' && summary.extractionStatus === 'kia') {
    if (!profile.unlocked || !summary.rescuedItems.length) {
      return { ok: true, profile, pointsGained: 0, stashedItems: [] };
    }
  } else {
    return { ok: false, reason: '只有搜打撤主线可以结算局外物资', profile, pointsGained: 0, stashedItems: [] };
  }

  const { pointsGained, stashedItems } = planExtractionSettlement(
    extracted ? summary.extractedItems : summary.rescuedItems,
    profile.stash.length,
    extracted ? 'extraction' : 'insurance',
  );
  for (const item of stashedItems) {
    profile.stash.push({
      stashUid: `${extracted ? 'ext' : 'safe'}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ...item,
    });
  }
  profile.supplyPoints += pointsGained;
  if (!saveMetaProfile(profile, storage)) return { ...saveFailed(storage), pointsGained: 0, stashedItems: [] };
  return { ok: true, profile, pointsGained, stashedItems };
}

export function loadRecord(storage?: ProfileStorage): SavedRunRecord {
  try {
    const raw = (storage ?? localStorage).getItem(RECORD_KEY);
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

export function saveRunResult(grade: SavedRunRecord['bestGrade'], won: boolean, storage?: ProfileStorage): SavedRunRecord {
  const cur = loadRecord(storage);
  const next: SavedRunRecord = {
    bestGrade: GRADE_RANK[grade] > GRADE_RANK[cur.bestGrade] ? grade : cur.bestGrade,
    wins: cur.wins + (won ? 1 : 0),
    runs: cur.runs + 1,
  };
  try {
    (storage ?? localStorage).setItem(RECORD_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  return next;
}
