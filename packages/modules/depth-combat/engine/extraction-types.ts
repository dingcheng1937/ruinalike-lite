import type {
  ArenaBattleReport,
  ArenaWaveDef,
  CorridorMutatorId,
  FpsArenaOptions,
} from './fps-arena-engine.ts';

export type FpsRunPhase =
  | 'prep'
  | 'combat'
  | 'report'
  | 'draft'
  | 'shop'
  | 'extract'
  | 'route'
  | 'ended';

export type FpsRunMode = 'classic' | 'extraction';

export type LockdownLevel = 0 | 1 | 2 | 3;

export type AgentContractId = 'standard' | 'stalker' | 'gunsmith' | 'smuggler';

export type RunRiskEventId =
  | 'blackmarket_rush'
  | 'lockdown_surge'
  | 'power_outage'
  | 'med_airdrop';

export interface RunRiskEvent {
  id: RunRiskEventId;
  title: string;
  badge: string;
  desc: string;
}

export interface FpsRunMetaBonuses {
  packTier?: number;
  safePocketTier?: number;
  barterTier?: number;
  bladeTier?: number;
}

export interface FpsRunOptions {
  mode?: FpsRunMode;
  weaponBases?: FpsArenaOptions['weaponBases'];
  maxRooms?: number;
  extractionInterval?: number;
  meta?: FpsRunMetaBonuses;
  meleeFeatures?: Readonly<import('./drill-corridor.ts').MeleeFeatureFlags>;
  finiteCarry?: boolean;
  directCraft?: boolean;
  lockdownLevel?: LockdownLevel;
  contractId?: AgentContractId;
}

export interface ExtractedItemRecord {
  id: string;
  name: string;
  count: number;
  durability?: number;
  value: number;
  lootTier?: 'contraband' | 'relic' | 'gear';
}

export interface ShopOffer {
  id: string;
  title: string;
  tag: string;
  desc: string;
  baseValue: number;
  requiredValue: number;
  markupRatio: number;
  rewards?: Array<{ itemId: string; count: number; label: string }>;
  healHp?: number;
  repairKnife?: number;
  repairMelee?: number;
  purchased: boolean;
}

export interface BarterCandidate {
  uid: string;
  id: string;
  name: string;
  zone: 'gear' | 'store';
  count: number;
  value: number;
  cells: number;
  lootTier?: 'contraband' | 'relic' | 'gear';
  locked: boolean;
  protectedReason?: string;
}

export type RunRouteSceneKey = 'armory' | 'arcane' | 'safehouse';

export const BENCHMARK_SEEDS = [17, 8, 42, 9, 91, 106] as const;

export interface RunDraftOption {
  id: string;
  itemId: string;
  extraItemId?: string;
  extraCount?: number;
  title: string;
  tag: string;
  shapeLabel: string;
  desc: string;
  rarity: 'relic' | 'weapon' | 'mod' | 'supply' | 'contraband';
}

export function draftRewards(option: RunDraftOption) {
  const items = [{ itemId: option.itemId, count: 1 }];
  if (option.extraItemId) items.push({ itemId: option.extraItemId, count: option.extraCount ?? 1 });
  return items;
}

export interface RunRouteChoice {
  id: 'armory' | 'arcane' | 'blackmarket' | 'safehouse' | 'wild';
  sceneKey: RunRouteSceneKey;
  title: string;
  tag: string;
  desc: string;
  tradeoffNote: string;
  mutator?: CorridorMutatorId;
  riskEvent?: RunRiskEvent;
  rewards: Array<{ itemId: string; count: number; label: string }>;
  repairKnife?: number;
  repairMelee?: number;
  healHp?: number;
  nextWave: ArenaWaveDef;
}

export interface StageRunReport {
  stageIndex: number;
  stageLabel: string;
  report: ArenaBattleReport;
  routeTitle?: string;
  riskEventTitle?: string;
  weapons: string[];
  draftTitle?: string;
  barterNotes?: string[];
}

export interface RunSummary {
  outcome: 'victory' | 'defeated';
  extractionStatus: 'extracted' | 'deep_extracted' | 'kia' | 'classic_win';
  seed: number;
  lockdownLevel: LockdownLevel;
  contractId: AgentContractId;
  stagesCleared: number;
  totalStages: number;
  grade: 'S' | 'A' | 'B' | 'C';
  accuracyPct: number;
  totalModTriggers: number;
  totalCombos: number;
  totalPropsTriggered: number;
  totalDamageTaken: number;
  finalHp: number;
  finalKnife: number;
  medals: string[];
  extractionMultiplier: number;
  extractedValue: number;
  extractedItems: ExtractedItemRecord[];
  rescuedItems: ExtractedItemRecord[];
  lostValue: number;
}
