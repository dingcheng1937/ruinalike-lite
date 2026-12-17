import type { FlagTree } from '../../schema/index.ts';

export type {
  CaseAdjacencyMod,
  CaseItemDef,
  CaseItemType,
  CasePlacement,
  CaseRecipeDef,
  ChoiceOption,
  CombineRecipe,
  ConditionExpr,
  DepthCombatCatalog,
  DepthCombatRunDefaults,
  DepthEncounterDef,
  DepthEnemyArchetypeDef,
  DepthHitboxRect,
  DepthTuning,
  DepthWaveUnit,
  DepthWeaponDef,
  DepthWeaponId,
  DigestDef,
  FileDef,
  FilePageDef,
  FilesCatalog,
  FlagPrimitive,
  FlagTree,
  FloorMapDef,
  FogDef,
  GameBundle,
  GameManifest,
  GridCaseCatalog,
  GridCaseConfig,
  GridCaseLoadout,
  HotspotDef,
  HudDef,
  HudPillDef,
  ItemDef,
  ItemsCatalog,
  LocationDef,
  LocationVariantDef,
  LogEntry,
  MapDef,
  PuzzlePresetDef,
  QuestDef,
  QuestObjectiveDef,
  QuestProgress,
  QuestsCatalog,
  RegionDef,
  RoadDef,
  SaveSlotSummary,
  SaveSnapshot,
  SaveStateData,
  SpeakerDef,
  WalkthroughAssert,
  WalkthroughDef,
  WalkthroughInitialState,
  WalkthroughSegment,
  WalkthroughStep,
} from '../../schema/index.ts';

export interface EvalContext {
  flags: FlagTree;
  inventory: Record<string, number>;
}

export interface PuzzleRequest {
  mode: 'symbols' | 'code' | 'keypad' | 'safe';
  answer: string;
  options: string[];
  title: string;
  hint?: string;
  image?: string;
  imageHint?: string;
  okKnot: string;
  failKnot: string;
  resolve: (ok: boolean) => void;
}
