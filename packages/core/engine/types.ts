import type { Component } from 'vue';

export type FlagPrimitive = boolean | number | string | null;
export type FlagTree = { [key: string]: FlagPrimitive | FlagTree };

export type ConditionExpr =
  | { flag: string }
  | { item: string | { id: string; count?: number } }
  | { eq: [string, FlagPrimitive] }
  | { gte: [string, number] }
  | { not: ConditionExpr }
  | { all: ConditionExpr[] }
  | { any: ConditionExpr[] };

export interface EvalContext {
  flags: FlagTree;
  inventory: Record<string, number>;
}

export interface GameManifest {
  id: string;
  title: string;
  subtitle?: string;
  theme?: string;
  modules?: string[];
}

export interface FogDef {
  color?: string;
  opacity?: number;
  exploredOpacity?: number;
  corridorWidth?: number;
  defaultRadius?: [number, number];
}

export interface MapDef {
  size: [number, number];
  image: string;
  initialZoom?: number;
  minZoom?: number;
  maxZoom?: number;
  fog?: FogDef;
}

export interface SpeakerDef {
  name: string;
  portrait: string;
}

export interface HudPillDef {
  id: string;
  type: 'boolean' | 'number';
  path: string;
  trueLabel?: string;
  falseLabel?: string;
  trueTone?: string;
  prefix?: string;
  suffix?: string;
}

export interface HudDef {
  areaLabel?: string;
  badge?: {
    default: string;
    alertFlag?: string;
    alertLabel?: string;
  };
  pills?: HudPillDef[];
}

export interface HotspotDef {
  id: string;
  text: string;
  hint?: string;
  kind?: 'inspect' | 'exit';
  exitTo?: string;
  action: string;
  when?: ConditionExpr;
  pin: [number, number];
}

export interface LocationVariantDef {
  id: string;
  when: ConditionExpr;
  sceneImage: string;
}

export interface DigestDef {
  default: string;
  revisit?: string;
  when?: { condition: ConditionExpr; text: string }[];
}

export interface LocationDef {
  id: string;
  name: string;
  sceneImage: string;
  pos: [number, number];
  fogRadius?: [number, number];
  critical?: boolean;
  pinStyle?: 'safe' | 'enemy' | 'treasure' | 'boss' | 'exit';
  visitedFlag?: string;
  mapVisibleWhen?: ConditionExpr;
  resolvedWhen?: ConditionExpr;
  digest?: string | DigestDef;
  variants?: LocationVariantDef[];
  hotspots: HotspotDef[];
}

export interface RoadDef {
  id: string;
  from: string;
  to: string;
  bidirectional?: boolean;
  shortcut?: boolean;
  default: 'open' | 'locked';
  when?: ConditionExpr;
  lockBadge?: {
    kind: string;
    label: string;
  };
  waypoints?: [number, number][];
  message?: string;
  reverseMessage?: string;
  travelMessage?: string;
  reverseTravelMessage?: string;
}

export interface RegionDef {
  startLocation: string;
  onStart?: string;
  map: MapDef;
  speakers?: Record<string, SpeakerDef>;
  hud?: HudDef;
  flags?: Record<string, FlagPrimitive>;
  locations: LocationDef[];
  roads: RoadDef[];
}

export interface ItemDef {
  name: string;
  description: string;
  icon: string;
  category?: string;
}

export interface CombineRecipe {
  id: string;
  inputs: [string, string];
  label?: string;
  action: string;
}

export interface ItemsCatalog {
  items: Record<string, ItemDef>;
  combines?: CombineRecipe[];
}

export interface QuestObjectiveDef {
  description: string;
  succeededDescription?: string;
}

export interface QuestDef {
  title: string;
  description: string;
  succeededDescription?: string;
  objectives: Record<string, QuestObjectiveDef>;
}

export interface QuestsCatalog {
  quests: Record<string, QuestDef>;
}

export interface GameBundle {
  manifest: GameManifest;
  region: RegionDef;
  items: ItemsCatalog;
  quests: QuestsCatalog;
  story: Record<string, unknown>;
}

export interface QuestProgress {
  started: boolean;
  completed: boolean;
  objectives: Record<string, { started: boolean; completed: boolean }>;
}

export interface LogEntry {
  id: number;
  speakerId: string;
  speakerName: string;
  text: string;
  locationId: string;
  locationName: string;
}

export interface ChoiceOption {
  index: number;
  text: string;
}

export interface PuzzleRequest {
  mode: 'symbols' | 'code' | 'safe';
  answer: string;
  options: string[];
  title: string;
  hint?: string;
  okKnot: string;
  failKnot: string;
  resolve: (ok: boolean) => void;
}

export interface SaveStateData {
  currentLocation: string;
  visited: Record<string, boolean>;
  flags: FlagTree;
  inventory: Record<string, number>;
  quests: Record<string, QuestProgress>;
  log: LogEntry[];
  nextLogId: number;
  inkStateJson: string;
}

export interface SaveSnapshot {
  schemaVersion: 1;
  gameId: string;
  slotId: string;
  savedAt: string;
  locationName: string;
  summary: string;
  data: SaveStateData;
}

export interface SaveSlotSummary {
  slotId: string;
  savedAt: string;
  locationName: string;
  summary: string;
}

export interface ExplorerModule {
  id: string;
  label: string;
  modalComponent?: Component;
}
