import { z } from 'zod';
import { CorridorFpsCatalogSchema } from './corridor-fps.ts';
import { DepthCombatCatalogSchema } from './combat.ts';
import { ConditionExprSchema, FlagPrimitiveSchema } from './conditions.ts';
import { FilesCatalogSchema } from './files.ts';
import { GridCaseCatalogSchema } from './grid-case.ts';

const CoordTupleSchema = z.tuple([z.number(), z.number()]);
const PinTupleSchema = z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]);

export const GameManifestSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  theme: z.string().min(1).optional(),
  modules: z.array(z.string().min(1)).optional(),
  strictAssets: z.boolean().optional(),
});

export const FogDefSchema = z.object({
  revealAdjacentOnly: z.boolean().optional(),
  color: z.string().optional(),
  opacity: z.number().min(0).max(1).optional(),
  blueprintFlag: z.string().min(1).optional(),
  blueprintOpacity: z.number().min(0).max(1).optional(),
  exploredOpacity: z.number().min(0).max(1).optional(),
  corridorWidth: z.number().positive().optional(),
  defaultRadius: CoordTupleSchema.optional(),
});

export const MapDefSchema = z.object({
  size: z.tuple([z.number().positive(), z.number().positive()]),
  image: z.string().min(1),
  initialZoom: z.number().positive().optional(),
  minZoom: z.number().positive().optional(),
  maxZoom: z.number().positive().optional(),
  fog: FogDefSchema.optional(),
});

export const FloorMapDefSchema = MapDefSchema.extend({
  id: z.string().min(1),
  label: z.string().min(1),
  shortLabel: z.string().min(1).optional(),
  order: z.number().int().optional(),
});

export const SpeakerDefSchema = z.object({
  name: z.string().min(1),
  portrait: z.string().min(1),
  portraits: z.record(z.string().min(1), z.string().min(1)).optional(),
});

export const HudPillDefSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['boolean', 'number']),
  path: z.string().min(1),
  trueLabel: z.string().optional(),
  falseLabel: z.string().optional(),
  trueTone: z.string().optional(),
  prefix: z.string().optional(),
  suffix: z.string().optional(),
});

export const HudDefSchema = z.object({
  areaLabel: z.string().optional(),
  badge: z
    .object({
      default: z.string().min(1),
      alertFlag: z.string().min(1).optional(),
      alertLabel: z.string().min(1).optional(),
    })
    .optional(),
  pills: z.array(HudPillDefSchema).optional(),
});

export const HotspotDefSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  hint: z.string().optional(),
  kind: z.enum(['inspect', 'exit', 'ambient']).optional(),
  exitTo: z.string().min(1).optional(),
  repeatable: z.boolean().optional(),
  action: z.string().min(1),
  closeupImage: z.string().min(1).optional(),
  closeupCaption: z.string().min(1).optional(),
  when: ConditionExprSchema.optional(),
  pin: PinTupleSchema,
});

export const LocationVariantDefSchema = z.object({
  id: z.string().min(1),
  when: ConditionExprSchema,
  sceneImage: z.string().min(1),
});

export const DigestDefSchema = z.object({
  default: z.string().min(1),
  revisit: z.string().optional(),
  when: z
    .array(
      z.object({
        condition: ConditionExprSchema,
        text: z.string().min(1),
      }),
    )
    .optional(),
});

export const LocationDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  floor: z.string().min(1).optional(),
  sceneImage: z.string().min(1),
  allowReuseImage: z.boolean().optional(),
  motion: z.enum(['still', 'pan', 'zoom']).optional(),
  vignette: z.number().min(0).max(1).optional(),
  atmosphere: z.enum(['rain', 'dark', 'flicker', 'safe']).optional(),
  pos: CoordTupleSchema,
  mapRoomSize: z.tuple([z.number().positive(), z.number().positive()]).optional(),
  fogRadius: CoordTupleSchema.optional(),
  critical: z.boolean().optional(),
  pinStyle: z.enum(['safe', 'enemy', 'treasure', 'boss', 'exit']).optional(),
  visitedFlag: z.string().min(1).optional(),
  onEnter: z.string().min(1).optional(),
  mapVisibleWhen: ConditionExprSchema.optional(),
  resolvedWhen: ConditionExprSchema.optional(),
  digest: z.union([z.string().min(1), DigestDefSchema]).optional(),
  variants: z.array(LocationVariantDefSchema).optional(),
  hotspots: z.array(HotspotDefSchema),
});

export const RoadDefSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  kind: z.enum(['door', 'stairs', 'ladder', 'drop']).optional(),
  bidirectional: z.boolean().optional(),
  shortcut: z.boolean().optional(),
  default: z.enum(['open', 'locked']),
  when: ConditionExprSchema.optional(),
  lockBadge: z
    .object({
      kind: z.string().min(1),
      label: z.string().min(1),
    })
    .optional(),
  hazardTag: z
    .object({
      label: z.string().min(1),
      tone: z.enum(['danger', 'warn', 'info']).optional(),
    })
    .optional(),
  waypoints: z.array(CoordTupleSchema).optional(),
  message: z.string().optional(),
  reverseMessage: z.string().optional(),
  travelMessage: z.string().optional(),
  reverseTravelMessage: z.string().optional(),
});

export const PuzzlePresetDefSchema = z.object({
  mode: z.enum(['symbols', 'code', 'keypad', 'safe']),
  answer: z.string().min(1),
  options: z.array(z.string()).optional(),
  title: z.string().min(1),
  hint: z.string().optional(),
  image: z.string().min(1).optional(),
  imageHint: z.string().optional(),
  okKnot: z.string().min(1),
  failKnot: z.string().min(1),
});

export const RegionDefSchema = z
  .object({
    startLocation: z.string().min(1),
    onStart: z.string().min(1).optional(),
    map: MapDefSchema.optional(),
    maps: z.array(FloorMapDefSchema).min(1).optional(),
    speakers: z.record(z.string(), SpeakerDefSchema).optional(),
    hud: HudDefSchema.optional(),
    flags: z.record(z.string(), FlagPrimitiveSchema).optional(),
    puzzles: z.record(z.string(), PuzzlePresetDefSchema).optional(),
    locations: z.array(LocationDefSchema).min(1),
    roads: z.array(RoadDefSchema),
  })
  .refine((r) => Boolean(r.map || (r.maps && r.maps.length > 0)), {
    message: 'region.yaml 必须提供 map 或至少一层 maps',
  })
  .refine(
    (r) => {
      if (!r.maps) return true;
      const ids = r.maps.map((m) => m.id);
      return new Set(ids).size === ids.length;
    },
    { message: 'region.yaml -> maps 中的楼层 id 不能重复' },
  );

export const ItemDefSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  icon: z.string().min(1),
  category: z.string().optional(),
  kind: z.enum(['key', 'consumable', 'component', 'quest', 'tool']).optional(),
  acquireMode: z.enum(['modal', 'toast']).optional(),
  useAction: z.string().min(1).optional(),
  exhaustedWhen: ConditionExprSchema.optional(),
  discardable: z.boolean().optional(),
});

export const CombineRecipeSchema = z.object({
  id: z.string().min(1),
  inputs: z.tuple([z.string().min(1), z.string().min(1)]),
  label: z.string().optional(),
  action: z.string().min(1),
});

export const ItemsCatalogSchema = z.object({
  items: z.record(z.string(), ItemDefSchema),
  combines: z.array(CombineRecipeSchema).optional(),
});

export const QuestObjectiveDefSchema = z.object({
  description: z.string().min(1),
  succeededDescription: z.string().optional(),
});

export const QuestDefSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  succeededDescription: z.string().optional(),
  objectives: z.record(z.string(), QuestObjectiveDefSchema),
});

export const QuestsCatalogSchema = z.object({
  quests: z.record(z.string(), QuestDefSchema).refine((obj) => Object.keys(obj).length > 0, {
    message: 'quests.yaml 至少需要定义一个任务',
  }),
});

export const GameBundleSchema = z.object({
  manifest: GameManifestSchema,
  region: RegionDefSchema,
  items: ItemsCatalogSchema,
  quests: QuestsCatalogSchema,
  files: FilesCatalogSchema.optional(),
  corridorFps: CorridorFpsCatalogSchema.optional(),
  combat: DepthCombatCatalogSchema.optional(),
  gridCase: GridCaseCatalogSchema.optional(),
  story: z.record(z.string(), z.unknown()),
});

export type GameManifest = z.infer<typeof GameManifestSchema>;
export type FogDef = z.infer<typeof FogDefSchema>;
export type MapDef = z.infer<typeof MapDefSchema>;
export type FloorMapDef = z.infer<typeof FloorMapDefSchema>;
export type SpeakerDef = z.infer<typeof SpeakerDefSchema>;
export type HudPillDef = z.infer<typeof HudPillDefSchema>;
export type HudDef = z.infer<typeof HudDefSchema>;
export type HotspotDef = z.infer<typeof HotspotDefSchema>;
export type LocationVariantDef = z.infer<typeof LocationVariantDefSchema>;
export type DigestDef = z.infer<typeof DigestDefSchema>;
export type LocationDef = z.infer<typeof LocationDefSchema>;
export type RoadDef = z.infer<typeof RoadDefSchema>;
export type PuzzlePresetDef = z.infer<typeof PuzzlePresetDefSchema>;
export type RegionDef = z.infer<typeof RegionDefSchema>;
export type ItemDef = z.infer<typeof ItemDefSchema>;
export type CombineRecipe = z.infer<typeof CombineRecipeSchema>;
export type ItemsCatalog = z.infer<typeof ItemsCatalogSchema>;
export type QuestObjectiveDef = z.infer<typeof QuestObjectiveDefSchema>;
export type QuestDef = z.infer<typeof QuestDefSchema>;
export type QuestsCatalog = z.infer<typeof QuestsCatalogSchema>;
export type GameBundle = z.infer<typeof GameBundleSchema>;
