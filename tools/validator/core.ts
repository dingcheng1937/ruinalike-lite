import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import type { z } from 'zod';
import {
  CorridorFpsCatalogSchema,
  type CorridorFpsCatalog,
  DepthCombatCatalogSchema,
  FilesCatalogSchema,
  GameManifestSchema,
  GridCaseCatalogSchema,
  ItemsCatalogSchema,
  QuestsCatalogSchema,
  RegionDefSchema,
  type ConditionExpr,
  type DepthCombatCatalog,
  type FilesCatalog,
  type GridCaseCatalog,
  type RegionDef,
} from '../../packages/schema/index.ts';
import { analyzePuzzleGraph } from '../puzzle-graph/analyze-graph.ts';
import { getRegionFloors } from '../../packages/core/engine/routes.ts';
import { compileInkEntry } from '../shared/ink-loader.ts';
import { readImageDimensions } from './image-dimensions.ts';
import { analyzeInkProject } from './ink-analyzer.ts';
import { parseYamlWithLocations, type ParsedYamlDoc } from './yaml-locator.ts';

export interface DiagnosticContext {
  locationId?: string;
  hotspotId?: string;
  roadId?: string;
  knot?: string;
}

export interface ValidationDiagnostic {
  severity: 'error' | 'warning';
  code: string;
  file: string;
  line?: number;
  column?: number;
  message: string;
  context?: DiagnosticContext;
}

export interface ValidateGameOptions {
  regionOverride?: unknown;
  strictAssets?: boolean;
}

export interface GameValidationResult {
  errors: string[];
  warnings: string[];
  diagnostics: ValidationDiagnostic[];
  locationsCount: number;
  roadsCount: number;
  knotsCount: number;
  knots: string[];
}

export function formatDiagnostic(d: ValidationDiagnostic): string {
  const loc =
    d.line != null ? `:${d.line}${d.column != null ? `:${d.column}` : ''}` : '';
  return `${d.file}${loc} [${d.code}] ${d.message}`;
}

function listFilesRecursive(dir: string, relBase = ''): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(path.join(dir, entry.name), rel));
    } else {
      results.push(rel);
    }
  }
  return results;
}

export function loadYamlDoc(filePath: string): ParsedYamlDoc {
  const raw = fs.readFileSync(filePath, 'utf8');
  return parseYamlWithLocations(raw);
}

function pushZodDiagnostics(
  diagnostics: ValidationDiagnostic[],
  file: string,
  error: z.ZodError,
  doc: ParsedYamlDoc | null,
): void {
  for (const issue of error.issues) {
    const pathSegments = issue.path.filter(
      (seg): seg is string | number => typeof seg === 'string' || typeof seg === 'number',
    );
    const pos = doc?.locate(pathSegments) ?? null;
    const fieldPath = pathSegments.length > 0 ? `.${pathSegments.join('.')}` : '';
    diagnostics.push({
      severity: 'error',
      code: 'SCHEMA_INVALID',
      file,
      line: pos?.line,
      column: pos?.column,
      message: `${file}${fieldPath}: ${issue.message}`,
    });
  }
}

export function validateSingleGame(
  gamesRoot: string,
  modulesRoot: string,
  gameDirName: string,
  options?: ValidateGameOptions,
): GameValidationResult {
  const diagnostics: ValidationDiagnostic[] = [];
  const gameDir = path.join(gamesRoot, gameDirName);
  const publicDir = path.join(gameDir, 'public');

  const finalize = (
    locationsCount = 0,
    roadsCount = 0,
    knotsCount = 0,
    knots: string[] = [],
  ): GameValidationResult => ({
    errors: diagnostics.filter((d) => d.severity === 'error').map(formatDiagnostic),
    warnings: diagnostics.filter((d) => d.severity === 'warning').map(formatDiagnostic),
    diagnostics,
    locationsCount,
    roadsCount,
    knotsCount,
    knots,
  });

  const addDiag = (diag: ValidationDiagnostic) => {
    diagnostics.push(diag);
  };

  for (const reqFile of ['game.yaml', 'region.yaml', 'items.yaml', 'quests.yaml', 'story.ink']) {
    if (!fs.existsSync(path.join(gameDir, reqFile))) {
      addDiag({
        severity: 'error',
        code: 'MISSING_FILE',
        file: reqFile,
        message: `[${gameDirName}] 缺少必需文件: ${reqFile}`,
      });
    }
  }
  if (diagnostics.length > 0) {
    return finalize();
  }

  // Stage 1: Parse YAML + locate positions + Zod Schema validation
  const manifestDoc = loadYamlDoc(path.join(gameDir, 'game.yaml'));
  const itemsDoc = loadYamlDoc(path.join(gameDir, 'items.yaml'));
  const questsDoc = loadYamlDoc(path.join(gameDir, 'quests.yaml'));
  const filesYamlPath = path.join(gameDir, 'files.yaml');
  const filesDoc = fs.existsSync(filesYamlPath) ? loadYamlDoc(filesYamlPath) : null;
  const fpsPath = path.join(gameDir, 'corridor-fps.yaml');
  const fpsDoc = fs.existsSync(fpsPath) ? loadYamlDoc(fpsPath) : null;
  const combatYamlPath = path.join(gameDir, 'combat.yaml');
  const combatDoc = fs.existsSync(combatYamlPath) ? loadYamlDoc(combatYamlPath) : null;
  const gridCaseYamlPath = path.join(gameDir, 'grid-case.yaml');
  const gridCaseDoc = fs.existsSync(gridCaseYamlPath) ? loadYamlDoc(gridCaseYamlPath) : null;
  const regionDoc =
    options?.regionOverride !== undefined
      ? parseYamlWithLocations(yaml.dump(options.regionOverride, { lineWidth: -1 }))
      : loadYamlDoc(path.join(gameDir, 'region.yaml'));

  const yamlPairs: Array<readonly [string, ParsedYamlDoc]> = [
    ['game.yaml', manifestDoc],
    ['region.yaml', regionDoc],
    ['items.yaml', itemsDoc],
    ['quests.yaml', questsDoc],
  ];
  if (filesDoc) {
    yamlPairs.push(['files.yaml', filesDoc]);
  }
  if (fpsDoc) yamlPairs.push(['corridor-fps.yaml',fpsDoc]);
  if (combatDoc) {
    yamlPairs.push(['combat.yaml', combatDoc]);
  }
  if (gridCaseDoc) {
    yamlPairs.push(['grid-case.yaml', gridCaseDoc]);
  }

  for (const [fileName, doc] of yamlPairs) {
    for (const err of doc.errors) {
      addDiag({
        severity: 'error',
        code: 'YAML_SYNTAX_ERROR',
        file: fileName,
        line: err.line,
        column: err.column,
        message: err.message,
      });
    }
  }
  if (diagnostics.length > 0) {
    return finalize();
  }

  const manifestRes = GameManifestSchema.safeParse(manifestDoc.data);
  if (!manifestRes.success) pushZodDiagnostics(diagnostics, 'game.yaml', manifestRes.error, manifestDoc);

  const regionRes = RegionDefSchema.safeParse(regionDoc.data);
  if (!regionRes.success) pushZodDiagnostics(diagnostics, 'region.yaml', regionRes.error, regionDoc);

  const itemsRes = ItemsCatalogSchema.safeParse(itemsDoc.data);
  if (!itemsRes.success) pushZodDiagnostics(diagnostics, 'items.yaml', itemsRes.error, itemsDoc);

  const questsRes = QuestsCatalogSchema.safeParse(questsDoc.data);
  if (!questsRes.success) pushZodDiagnostics(diagnostics, 'quests.yaml', questsRes.error, questsDoc);

  let filesData: FilesCatalog = { files: {} };
  if (filesDoc) {
    const filesRes = FilesCatalogSchema.safeParse(filesDoc.data);
    if (!filesRes.success) {
      pushZodDiagnostics(diagnostics, 'files.yaml', filesRes.error, filesDoc);
    } else {
      filesData = filesRes.data;
    }
  }

  let fps: CorridorFpsCatalog | undefined;
  if (fpsDoc) {
    const parsed = CorridorFpsCatalogSchema.safeParse(fpsDoc.data);
    if (!parsed.success) pushZodDiagnostics(diagnostics,'corridor-fps.yaml',parsed.error,fpsDoc);
    else fps = parsed.data;
  }
  let combatData: DepthCombatCatalog | null = null;
  if (combatDoc) {
    const combatRes = DepthCombatCatalogSchema.safeParse(combatDoc.data);
    if (!combatRes.success) {
      pushZodDiagnostics(diagnostics, 'combat.yaml', combatRes.error, combatDoc);
    } else {
      combatData = combatRes.data;
    }
  }

  let gridCaseData: GridCaseCatalog | null = null;
  if (gridCaseDoc) {
    const gcRes = GridCaseCatalogSchema.safeParse(gridCaseDoc.data);
    if (!gcRes.success) {
      pushZodDiagnostics(diagnostics, 'grid-case.yaml', gcRes.error, gridCaseDoc);
    } else {
      gridCaseData = gcRes.data;
    }
  }

  if (
    !manifestRes.success ||
    !regionRes.success ||
    !itemsRes.success ||
    !questsRes.success ||
    diagnostics.length > 0
  ) {
    return finalize();
  }

  const manifest = manifestRes.data;
  const region: RegionDef = regionRes.data;
  const items = itemsRes.data;
  const quests = questsRes.data;
  const strictAssets = Boolean(options?.strictAssets || manifest.strictAssets);
  const inkEntryPath = path.join(gameDir, 'story.ink');

  // Stage 2: Module declarations
  const enabledModules = new Set(manifest.modules ?? []);
  for (let i = 0; i < (manifest.modules ?? []).length; i++) {
    const modId = manifest.modules![i];
    const modEntry = path.join(modulesRoot, modId, 'index.ts');
    if (!fs.existsSync(modEntry)) {
      const pos = manifestDoc.locate(['modules', i]);
      addDiag({
        severity: 'error',
        code: 'MODULE_NOT_FOUND',
        file: 'game.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `game.yaml 声明了不存在的可选模块: "${modId}" (期望存在 packages/modules/${modId}/index.ts)`,
      });
    }
  }

  // Stage 3: Compile Ink story (with INCLUDE support) + static cross-reference scan
  const inkAnalysis = analyzeInkProject(inkEntryPath);
  for (const incErr of inkAnalysis.includeErrors ?? []) {
    addDiag({
      severity: 'error',
      code: incErr.code,
      file: incErr.file,
      line: incErr.line,
      message: incErr.message,
    });
  }

  let story: ReturnType<typeof compileInkEntry>['story'] = null;
  if ((inkAnalysis.includeErrors ?? []).length === 0) {
    const compiled = compileInkEntry(inkEntryPath);
    story = compiled.story;
    for (const err of compiled.errors) {
      addDiag({
        severity: 'error',
        code: 'INK_COMPILE_ERROR',
        file: err.file,
        line: err.line,
        message: err.message,
      });
    }
  }

  const knots = story
    ? Array.from(story.mainContentContainer.namedContent.keys(), (k) => String(k))
        .filter((k) => !k.startsWith('global decl'))
        .sort()
    : [];

  const hasKnot = (knot: string): boolean => {
    if (!story) return false;
    return Boolean(story.mainContentContainer.namedContent.get(knot));
  };

  const declaredFlags = new Set(Object.keys(region.flags ?? {}));
  const declaredItems = new Set(Object.keys(items.items));
  const declaredFiles = new Set(Object.keys(filesData.files));
  const locationIds = new Set(region.locations.map((l) => l.id));
  const declaredSpeakers = new Set(Object.keys(region.speakers ?? {}));
  const referencedKnots = new Set<string>();
  const referencedAssets = new Set<string>();

  for (const endRef of inkAnalysis.forbiddenEnds) {
    addDiag({
      severity: 'error',
      code: 'INK_FORBIDDEN_END',
      file: endRef.file ?? 'story.ink',
      line: endRef.line,
      column: endRef.column,
      message: 'Ink 节点禁止使用 -> END，请改为 -> DONE',
      context: endRef.knot ? { knot: endRef.knot } : undefined,
    });
  }

  for (const call of inkAnalysis.calls) {
    const ctx = call.knot ? { knot: call.knot } : undefined;
    const callFile = call.file ?? 'story.ink';
    if (call.fn === 'has_item' || call.fn === 'add_item' || call.fn === 'remove_item') {
      const itemId = call.args[0];
      if (!itemId || !declaredItems.has(itemId)) {
        addDiag({
          severity: 'error',
          code: 'INK_UNKNOWN_ITEM',
          file: callFile,
          line: call.line,
          column: call.column,
          message: `${call.fn}() 引用了未定义物品 "${itemId ?? ''}"（未在 items.yaml 中声明）`,
          context: ctx,
        });
      }
    } else if (call.fn === 'has_flag' || call.fn === 'set_flag' || call.fn === 'add_flag') {
      const flagPath = call.args[0];
      if (!flagPath || !declaredFlags.has(flagPath)) {
        addDiag({
          severity: 'error',
          code: 'INK_UNKNOWN_FLAG',
          file: callFile,
          line: call.line,
          column: call.column,
          message: `${call.fn}() 引用了未声明旗标 "${flagPath ?? ''}"（未在 region.yaml -> flags 中声明）`,
          context: ctx,
        });
      }
    } else if (call.fn === 'start_quest' || call.fn === 'complete_quest') {
      const questId = call.args[0];
      if (!questId || !quests.quests[questId]) {
        addDiag({
          severity: 'error',
          code: 'INK_UNKNOWN_QUEST',
          file: callFile,
          line: call.line,
          column: call.column,
          message: `${call.fn}() 引用了未定义任务 "${questId ?? ''}"（未在 quests.yaml 中声明）`,
          context: ctx,
        });
      }
    } else if (call.fn === 'start_objective' || call.fn === 'complete_objective') {
      const questId = call.args[0];
      const objId = call.args[1];
      const questDef = questId ? quests.quests[questId] : undefined;
      if (!questDef) {
        addDiag({
          severity: 'error',
          code: 'INK_UNKNOWN_QUEST',
          file: callFile,
          line: call.line,
          column: call.column,
          message: `${call.fn}() 引用了未定义任务 "${questId ?? ''}"`,
          context: ctx,
        });
      } else if (!objId || !questDef.objectives[objId]) {
        addDiag({
          severity: 'error',
          code: 'INK_UNKNOWN_OBJECTIVE',
          file: callFile,
          line: call.line,
          column: call.column,
          message: `${call.fn}() 引用了未知子目标 "${questId}.${objId ?? ''}"（未在 quests.yaml 中声明）`,
          context: ctx,
        });
      }
    } else if (call.fn === 'has_file' || call.fn === 'unlock_file') {
      const fileId = call.args[0];
      if (!fileId || !declaredFiles.has(fileId)) {
        addDiag({
          severity: 'error',
          code: 'INK_UNKNOWN_FILE',
          file: callFile,
          line: call.line,
          column: call.column,
          message: `${call.fn}() 引用了未定义档案 "${fileId ?? ''}"（未在 files.yaml 中声明）`,
          context: ctx,
        });
      }
    } else if (call.fn === 'get_hp' || call.fn === 'damage_hp' || call.fn === 'heal_hp') {
      if (!enabledModules.has('status-resource')) {
        addDiag({
          severity: 'error',
          code: 'MODULE_REQUIRED',
          file: callFile,
          line: call.line,
          column: call.column,
          message: `Ink 调用了 ${call.fn}()，但 game.yaml -> modules 未启用 "status-resource"`,
          context: ctx,
        });
      }
      if (!declaredFlags.has('status.hp')) {
        addDiag({
          severity: 'error',
          code: 'INK_UNKNOWN_FLAG',
          file: callFile,
          line: call.line,
          column: call.column,
          message: `${call.fn}() 需要在 region.yaml -> flags 中声明 "status.hp" 初值`,
          context: ctx,
        });
      }
    } else if (
      call.fn === 'has_case_item' ||
      call.fn === 'grant_case_item' ||
      call.fn === 'unlock_case_cells'
    ) {
      if (!enabledModules.has('grid-case')) {
        addDiag({
          severity: 'error',
          code: 'MODULE_REQUIRED',
          file: callFile,
          line: call.line,
          column: call.column,
          message: `Ink 调用了 ${call.fn}()，但 game.yaml -> modules 未启用 "grid-case"`,
          context: ctx,
        });
      }
    } else if (call.fn.startsWith('combat_')) {
      if (!enabledModules.has('depth-combat')) {
        addDiag({
          severity: 'error',
          code: 'MODULE_REQUIRED',
          file: callFile,
          line: call.line,
          column: call.column,
          message: `Ink 调用了 ${call.fn}()，但 game.yaml -> modules 未启用 "depth-combat"`,
          context: ctx,
        });
      }
    }
  }

  type AssetKind = 'scene' | 'puzzle' | 'closeup' | 'icon' | 'portrait' | 'other';

  const validateImageSpec = (
    fullAssetPath: string,
    clean: string,
    label: string,
    file: string,
    line: number | undefined,
    column: number | undefined,
    ctx: DiagnosticContext | undefined,
    assetKind: AssetKind,
  ) => {
    if (assetKind === 'other') return;
    if ((assetKind === 'icon' || assetKind === 'portrait') && !strictAssets) return;

    const dims = readImageDimensions(fullAssetPath);
    const kindLabel =
      assetKind === 'scene'
        ? '场景图'
        : assetKind === 'puzzle'
          ? '机关特写图'
          : assetKind === 'closeup'
            ? '互动特写图'
            : assetKind === 'icon'
              ? '道具图标'
              : '角色立绘';

    if (!dims) {
      addDiag({
        severity: 'error',
        code: 'ASSET_IMAGE_INVALID',
        file,
        line,
        column,
        message: `${label} ${kindLabel}无法解析有效图片尺寸: public/${clean}`,
        context: ctx,
      });
      return;
    }

    const byteSize = fs.statSync(fullAssetPath).size;
    const ratio = dims.width / dims.height;

    if (assetKind === 'icon' || assetKind === 'portrait') {
      const tolerance = assetKind === 'icon' ? 0.05 : 0.08;
      if (Math.abs(ratio - 1) > tolerance) {
        addDiag({
          severity: 'error',
          code: 'ASSET_ASPECT_RATIO_INVALID',
          file,
          line,
          column,
          message: `${label} ${kindLabel}宽高比须为 1:1（允许误差 ±${tolerance}），当前为 ${dims.width}×${dims.height}（ratio=${ratio.toFixed(4)}）: public/${clean}`,
          context: ctx,
        });
      }
      if (dims.format === 'svg' && byteSize < 1024) {
        addDiag({
          severity: 'error',
          code: assetKind === 'icon' ? 'STRICT_ICON_PLACEHOLDER' : 'STRICT_PORTRAIT_PLACEHOLDER',
          file,
          line,
          column,
          message: `${label} 严格资产模式禁止使用极简占位 SVG（${byteSize} B < 1024 B）: public/${clean}`,
          context: ctx,
        });
      }
      const minSize = assetKind === 'icon' ? 64 : 128;
      if (dims.format !== 'svg' && (dims.width < minSize || dims.height < minSize)) {
        addDiag({
          severity: 'error',
          code: 'ASSET_RESOLUTION_TOO_LOW',
          file,
          line,
          column,
          message: `${label} ${kindLabel}分辨率低于下限 ${minSize}×${minSize}，当前为 ${dims.width}×${dims.height}: public/${clean}`,
          context: ctx,
        });
      }
      const maxBytes = assetKind === 'icon' ? 128 * 1024 : 256 * 1024;
      if (byteSize > maxBytes) {
        addDiag({
          severity: 'warning',
          code: 'ASSET_FILE_TOO_LARGE',
          file,
          line,
          column,
          message: `${label} ${kindLabel}体积超过 ${Math.round(maxBytes / 1024)} KB（${Math.round(byteSize / 1024)} KB），建议压缩: public/${clean}`,
          context: ctx,
        });
      }
      return;
    }

    const ratioOk =
      assetKind === 'scene'
        ? Math.abs(ratio - 16 / 9) <= 0.02
        : Math.abs(ratio - 16 / 9) <= 0.02 || Math.abs(ratio - 4 / 3) <= 0.02;
    if (!ratioOk) {
      addDiag({
        severity: 'error',
        code: 'ASSET_ASPECT_RATIO_INVALID',
        file,
        line,
        column,
        message:
          assetKind === 'scene'
            ? `${label} 场景图宽高比须为 16:9（允许误差 ±0.02），当前为 ${dims.width}×${dims.height}（ratio=${ratio.toFixed(4)}）: public/${clean}`
            : `${label} ${kindLabel}宽高比须为 16:9 或 4:3（允许误差 ±0.02），当前为 ${dims.width}×${dims.height}（ratio=${ratio.toFixed(4)}）: public/${clean}`,
        context: ctx,
      });
    }
    if (strictAssets && assetKind === 'puzzle' && dims.format === 'svg') {
      addDiag({
        severity: 'error',
        code: 'STRICT_PUZZLE_PLACEHOLDER',
        file,
        line,
        column,
        message: `${label} 严格资产模式要求机关特写图使用光栅写实图片，禁止使用 SVG 占位: public/${clean}`,
        context: ctx,
      });
    }
    if (dims.format !== 'svg') {
      const minW = assetKind === 'scene' ? 640 : 480;
      const minH = 360;
      if (dims.width < minW || dims.height < minH) {
        addDiag({
          severity: 'warning',
          code: 'ASSET_RESOLUTION_TOO_LOW',
          file,
          line,
          column,
          message: `${label} ${kindLabel}光栅图分辨率低于推荐下限 ${minW}×${minH}，当前为 ${dims.width}×${dims.height}: public/${clean}`,
          context: ctx,
        });
      }
      if (byteSize > 512 * 1024) {
        addDiag({
          severity: 'warning',
          code: 'ASSET_FILE_TOO_LARGE',
          file,
          line,
          column,
          message: `${label} ${kindLabel}光栅图体积超过 512 KB（${Math.round(byteSize / 1024)} KB），建议压缩: public/${clean}`,
          context: ctx,
        });
      }
    }
  };

  // Group contiguous tag lines within the same file/knot so # speaker + # mood pairs validate accurately
  const tagClusters: Array<typeof inkAnalysis.tags> = [];
  for (const tag of inkAnalysis.tags) {
    const prevCluster = tagClusters[tagClusters.length - 1];
    const prevTag = prevCluster?.[prevCluster.length - 1];
    if (
      prevTag &&
      prevTag.file === tag.file &&
      prevTag.knot === tag.knot &&
      tag.line === prevTag.line + 1
    ) {
      prevCluster.push(tag);
    } else {
      tagClusters.push([tag]);
    }
  }

  for (const cluster of tagClusters) {
    const speakerInCluster = cluster.find((t) => t.key === 'speaker')?.value;
    for (const tag of cluster) {
      const ctx = tag.knot ? { knot: tag.knot } : undefined;
      const tagFile = tag.file ?? 'story.ink';
      if (tag.key === 'speaker') {
        if (tag.value && tag.value !== 'narrator' && !declaredSpeakers.has(tag.value)) {
          addDiag({
            severity: 'error',
            code: 'INK_UNKNOWN_SPEAKER',
            file: tagFile,
            line: tag.line,
            column: tag.column,
            message: `# speaker 引用了未定义发言人 "${tag.value}"（未在 region.yaml -> speakers 中声明）`,
            context: ctx,
          });
        }
      } else if (tag.key === 'mood') {
        if (!tag.value) {
          addDiag({
            severity: 'error',
            code: 'INK_INVALID_MOOD',
            file: tagFile,
            line: tag.line,
            column: tag.column,
            message: '# mood 标签缺少表情名称（格式: # mood: <expression>）',
            context: ctx,
          });
        } else if (tag.value !== 'default') {
          const moodSeverity = strictAssets ? 'error' : 'warning';
          if (!speakerInCluster || speakerInCluster === 'narrator') {
            addDiag({
              severity: moodSeverity,
              code: 'INK_UNKNOWN_MOOD',
              file: tagFile,
              line: tag.line,
              column: tag.column,
              message: `# mood "${tag.value}" 建议搭配已声明发言人的 # speaker 标签使用`,
              context: ctx,
            });
          } else if (declaredSpeakers.has(speakerInCluster)) {
            const portraits = region.speakers?.[speakerInCluster]?.portraits;
            if (!portraits || !portraits[tag.value]) {
              addDiag({
                severity: moodSeverity,
                code: 'INK_UNKNOWN_MOOD',
                file: tagFile,
                line: tag.line,
                column: tag.column,
                message: `# mood "${tag.value}" 未在 speakers.${speakerInCluster}.portraits 中声明`,
                context: ctx,
              });
            }
          }
        }
      } else if (tag.key === 'closeup') {
        const rawVal = tag.value.trim();
        if (!rawVal) {
          addDiag({
            severity: 'error',
            code: 'INK_INVALID_CLOSEUP',
            file: tagFile,
            line: tag.line,
            column: tag.column,
            message: '# closeup 标签缺少资源路径或 clear（格式: # closeup: <path> [;; <caption>]）',
            context: ctx,
          });
        } else if (rawVal !== 'clear') {
          const relPath = rawVal.split(';;')[0]?.trim() ?? '';
          if (!relPath) {
            addDiag({
              severity: 'error',
              code: 'INK_INVALID_CLOSEUP',
              file: tagFile,
              line: tag.line,
              column: tag.column,
              message: '# closeup 标签缺少图片路径',
              context: ctx,
            });
          } else {
            const clean = relPath.replace(/^\.?\//, '');
            referencedAssets.add(clean);
            const fullAssetPath = path.join(publicDir, clean);
            if (!fs.existsSync(fullAssetPath)) {
              addDiag({
                severity: 'error',
                code: 'INK_UNKNOWN_CLOSEUP',
                file: tagFile,
                line: tag.line,
                column: tag.column,
                message: `# closeup 引用的特写图不存在: public/${clean}`,
                context: ctx,
              });
            } else {
              validateImageSpec(
                fullAssetPath,
                clean,
                '# closeup',
                tagFile,
                tag.line,
                tag.column,
                ctx,
                'closeup',
              );
            }
          }
        }
      } else if (tag.key === 'returnToMap') {
      if (tag.value && !locationIds.has(tag.value)) {
        addDiag({
          severity: 'error',
          code: 'INK_UNKNOWN_RETURN_LOCATION',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: `# returnToMap 引用了未知房间 "${tag.value}"`,
          context: ctx,
        });
      }
    } else if (tag.key === 'flash') {
      if (tag.value && !['white', 'red', 'blue', 'amber'].includes(tag.value)) {
        addDiag({
          severity: 'error',
          code: 'INK_INVALID_FLASH',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: `# flash 不支持色调 "${tag.value}"（仅支持 white|red|blue|amber）`,
          context: ctx,
        });
      }
    } else if (tag.key === 'shake') {
      if (tag.value && !['light', 'heavy'].includes(tag.value)) {
        addDiag({
          severity: 'error',
          code: 'INK_INVALID_SHAKE',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: `# shake 不支持强度 "${tag.value}"（仅支持 light|heavy）`,
          context: ctx,
        });
      }
    } else if (tag.key === 'beat') {
      // Valid multi-beat staging directive (# beat or # beat: <label>)
    } else if (tag.key === 'openSave') {
      // Valid UI directive: opens multi-slot save dialog when knot drains without choices
    } else if (tag.key === 'puzzle') {
      if (!enabledModules.has('puzzle-lock')) {
        addDiag({
          severity: 'error',
          code: 'MODULE_REQUIRED',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: 'story.ink 使用了 # puzzle 指令，但 game.yaml -> modules 未启用 "puzzle-lock"',
          context: ctx,
        });
      }
      if (tag.value.trim().startsWith('preset:')) {
        const presetId = tag.value.trim().slice('preset:'.length).trim();
        const preset = presetId ? region.puzzles?.[presetId] : undefined;
        if (!preset) {
          addDiag({
            severity: 'error',
            code: 'INK_PUZZLE_INVALID',
            file: tagFile,
            line: tag.line,
            column: tag.column,
            message: `# puzzle preset 引用了未定义机关预设 "${presetId}"（未在 region.yaml -> puzzles 中声明）`,
            context: ctx,
          });
          continue;
        }
        referencedKnots.add(preset.okKnot);
        referencedKnots.add(preset.failKnot);
        continue;
      }
      const parts = tag.value.split(';;').map((s) => s.trim());
      if (parts.length < 7) {
        addDiag({
          severity: 'error',
          code: 'INK_PUZZLE_INVALID',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: `# puzzle 标签字段不足（需要 7 段 ;; 分隔）: ${tag.value}`,
          context: ctx,
        });
        continue;
      }
      const mode = parts[0];
      if (!['symbols', 'code', 'keypad', 'safe'].includes(mode)) {
        addDiag({
          severity: 'error',
          code: 'INK_PUZZLE_INVALID',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: `# puzzle 模式无效 "${mode}"（仅支持 symbols|code|keypad|safe）`,
          context: ctx,
        });
      }
      const okKnot = parts[parts.length - 2];
      const failKnot = parts[parts.length - 1];
      referencedKnots.add(okKnot);
      referencedKnots.add(failKnot);
      if (!hasKnot(okKnot)) {
        addDiag({
          severity: 'error',
          code: 'INK_PUZZLE_UNKNOWN_KNOT',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: `# puzzle okKnot 不存在: "${okKnot}"`,
          context: ctx,
        });
      }
      if (!hasKnot(failKnot)) {
        addDiag({
          severity: 'error',
          code: 'INK_PUZZLE_UNKNOWN_KNOT',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: `# puzzle failKnot 不存在: "${failKnot}"`,
          context: ctx,
        });
      }
    } else if (tag.key === 'fpsCombat') {
      if (!enabledModules.has('corridor-fps') || !fps || !Object.hasOwn(fps.encounters,tag.value)) {
        addDiag({severity:'error',code:'FPS_UNKNOWN_ENCOUNTER',file:tagFile,line:tag.line,
          column:tag.column,context:ctx,message:'未启用走廊模块或遭遇不存在 '+tag.value});
      }
    } else if (tag.key === 'combat') {
      if (!enabledModules.has('depth-combat')) {
        addDiag({
          severity: 'error',
          code: 'MODULE_REQUIRED',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: 'story.ink 使用了 # combat 指令，但 game.yaml -> modules 未启用 "depth-combat"',
          context: ctx,
        });
      }
      if (!declaredFlags.has('status.hp')) {
        addDiag({
          severity: 'error',
          code: 'INK_UNKNOWN_FLAG',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: '# combat 指令需要在 region.yaml -> flags 中声明 "status.hp"',
          context: ctx,
        });
      }
      const val = tag.value.trim();
      if (!val.startsWith('preset:')) {
        addDiag({
          severity: 'error',
          code: 'INK_COMBAT_INVALID',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: `# combat 标签格式应为 # combat: preset:<encounterId>（当前: ${tag.value}）`,
          context: ctx,
        });
        continue;
      }
      const encId = val.slice('preset:'.length).trim();
      const enc = encId ? combatData?.encounters?.[encId] : undefined;
      if (!enc) {
        addDiag({
          severity: 'error',
          code: 'INK_COMBAT_UNKNOWN_PRESET',
          file: tagFile,
          line: tag.line,
          column: tag.column,
          message: `# combat preset 引用了未定义遭遇 "${encId}"（未在 combat.yaml -> encounters 中声明）`,
          context: ctx,
        });
        continue;
      }
      referencedKnots.add(enc.winKnot);
      referencedKnots.add(enc.loseKnot);
      if (enc.fleeKnot) referencedKnots.add(enc.fleeKnot);
      for (const k of [enc.winKnot, enc.fleeKnot, enc.loseKnot].filter((x): x is string => Boolean(x))) {
        if (!hasKnot(k)) {
          addDiag({
            severity: 'error',
            code: 'INK_COMBAT_UNKNOWN_KNOT',
            file: tagFile,
            line: tag.line,
            column: tag.column,
            message: `# combat preset:${encId} 引用的结局节点不存在: "${k}"`,
            context: ctx,
          });
        }
      }
    }
  }
  }

  for (const div of inkAnalysis.diverts) {
    referencedKnots.add(div.target);
  }

  // Stage 4: YAML <-> YAML / Ink / Assets cross checks
  const checkAsset = (
    relPath: string | undefined,
    label: string,
    yamlFile: 'region.yaml' | 'items.yaml' | 'files.yaml' | 'combat.yaml' | 'grid-case.yaml',
    doc: ParsedYamlDoc,
    yamlPath: ReadonlyArray<string | number>,
    ctx?: DiagnosticContext,
    assetKind: AssetKind = 'other',
  ) => {
    const pos = doc.locate(yamlPath);
    if (!relPath) {
      addDiag({
        severity: 'error',
        code: 'ASSET_MISSING',
        file: yamlFile,
        line: pos?.line,
        column: pos?.column,
        message: `${label} 缺少资源路径`,
        context: ctx,
      });
      return;
    }
    const clean = relPath.replace(/^\.?\//, '');
    referencedAssets.add(clean);
    const fullAssetPath = path.join(publicDir, clean);
    if (!fs.existsSync(fullAssetPath)) {
      addDiag({
        severity: 'error',
        code: 'ASSET_MISSING',
        file: yamlFile,
        line: pos?.line,
        column: pos?.column,
        message: `${label} 引用的资源不存在: public/${clean}`,
        context: ctx,
      });
      return;
    }
    validateImageSpec(
      fullAssetPath,
      clean,
      label,
      yamlFile,
      pos?.line,
      pos?.column,
      ctx,
      assetKind,
    );
  };

  const checkConditionExpr = (
    expr: ConditionExpr | undefined,
    yamlPath: ReadonlyArray<string | number>,
    label: string,
    ctx?: DiagnosticContext,
    yamlFile: 'region.yaml' | 'items.yaml' = 'region.yaml',
    doc: ParsedYamlDoc = regionDoc,
  ): void => {
    if (!expr) return;
    if ('flag' in expr) {
      if (!declaredFlags.has(expr.flag)) {
        const pos = doc.locate([...yamlPath, 'flag']);
        addDiag({
          severity: 'error',
          code: 'YAML_UNKNOWN_FLAG',
          file: yamlFile,
          line: pos?.line,
          column: pos?.column,
          message: `${label} 引用了未声明旗标 "${expr.flag}"`,
          context: ctx,
        });
      }
      return;
    }
    if ('item' in expr) {
      const itemId = typeof expr.item === 'string' ? expr.item : expr.item.id;
      if (!declaredItems.has(itemId)) {
        const subPath =
          typeof expr.item === 'string' ? [...yamlPath, 'item'] : [...yamlPath, 'item', 'id'];
        const pos = doc.locate(subPath);
        addDiag({
          severity: 'error',
          code: 'YAML_UNKNOWN_ITEM',
          file: yamlFile,
          line: pos?.line,
          column: pos?.column,
          message: `${label} 引用了未定义物品 "${itemId}"`,
          context: ctx,
        });
      }
      return;
    }
    if ('eq' in expr) {
      if (!declaredFlags.has(expr.eq[0])) {
        const pos = doc.locate([...yamlPath, 'eq', 0]);
        addDiag({
          severity: 'error',
          code: 'YAML_UNKNOWN_FLAG',
          file: yamlFile,
          line: pos?.line,
          column: pos?.column,
          message: `${label} eq 引用了未声明旗标 "${expr.eq[0]}"`,
          context: ctx,
        });
      }
      return;
    }
    if ('gte' in expr) {
      if (!declaredFlags.has(expr.gte[0])) {
        const pos = doc.locate([...yamlPath, 'gte', 0]);
        addDiag({
          severity: 'error',
          code: 'YAML_UNKNOWN_FLAG',
          file: yamlFile,
          line: pos?.line,
          column: pos?.column,
          message: `${label} gte 引用了未声明旗标 "${expr.gte[0]}"`,
          context: ctx,
        });
      }
      return;
    }
    if ('not' in expr) {
      checkConditionExpr(expr.not, [...yamlPath, 'not'], label, ctx, yamlFile, doc);
      return;
    }
    if ('all' in expr) {
      expr.all.forEach((sub, idx) =>
        checkConditionExpr(sub, [...yamlPath, 'all', idx], label, ctx, yamlFile, doc),
      );
      return;
    }
    if ('any' in expr) {
      expr.any.forEach((sub, idx) =>
        checkConditionExpr(sub, [...yamlPath, 'any', idx], label, ctx, yamlFile, doc),
      );
    }
  };

  // Map, speakers, HUD
  if (region.map) {
    checkAsset(region.map.image, 'region.map.image', 'region.yaml', regionDoc, ['map', 'image']);
    const bpFlag = region.map.fog?.blueprintFlag;
    if (bpFlag && !declaredFlags.has(bpFlag)) {
      const pos = regionDoc.locate(['map', 'fog', 'blueprintFlag']);
      addDiag({
        severity: 'error',
        code: 'YAML_UNKNOWN_FLAG',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `map.fog.blueprintFlag 引用了未声明旗标 "${bpFlag}"`,
      });
    }
  }
  (region.maps ?? []).forEach((floorMap, floorIdx) => {
    checkAsset(
      floorMap.image,
      `region.maps[${floorIdx}].image`,
      'region.yaml',
      regionDoc,
      ['maps', floorIdx, 'image'],
    );
    const bpFlag = floorMap.fog?.blueprintFlag;
    if (bpFlag && !declaredFlags.has(bpFlag)) {
      const pos = regionDoc.locate(['maps', floorIdx, 'fog', 'blueprintFlag']);
      addDiag({
        severity: 'error',
        code: 'YAML_UNKNOWN_FLAG',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `maps[${floorIdx}].fog.blueprintFlag 引用了未声明旗标 "${bpFlag}"`,
      });
    }
  });
  for (const [speakerId, speaker] of Object.entries(region.speakers ?? {})) {
    checkAsset(
      speaker.portrait,
      `speakers.${speakerId}.portrait`,
      'region.yaml',
      regionDoc,
      ['speakers', speakerId, 'portrait'],
      undefined,
      'portrait',
    );
    for (const [moodId, moodPath] of Object.entries(speaker.portraits ?? {})) {
      checkAsset(
        moodPath,
        `speakers.${speakerId}.portraits.${moodId}`,
        'region.yaml',
        regionDoc,
        ['speakers', speakerId, 'portraits', moodId],
        undefined,
        'portrait',
      );
    }
  }
  if (region.hud?.badge?.alertFlag && !declaredFlags.has(region.hud.badge.alertFlag)) {
    const pos = regionDoc.locate(['hud', 'badge', 'alertFlag']);
    addDiag({
      severity: 'error',
      code: 'YAML_UNKNOWN_FLAG',
      file: 'region.yaml',
      line: pos?.line,
      column: pos?.column,
      message: `hud.badge.alertFlag 引用了未声明旗标 "${region.hud.badge.alertFlag}"`,
    });
  }
  (region.hud?.pills ?? []).forEach((pill, idx) => {
    if (!declaredFlags.has(pill.path)) {
      const pos = regionDoc.locate(['hud', 'pills', idx, 'path']);
      addDiag({
        severity: 'error',
        code: 'YAML_UNKNOWN_FLAG',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `hud.pills[${idx}] (${pill.id}) 引用了未声明旗标 "${pill.path}"`,
      });
    }
  });

  // Items & combines
  for (const [itemId, item] of Object.entries(items.items)) {
    checkAsset(
      item.icon,
      `items.${itemId}.icon`,
      'items.yaml',
      itemsDoc,
      ['items', itemId, 'icon'],
      undefined,
      'icon',
    );
    if (strictAssets && !item.acquireMode) {
      const pos = itemsDoc.locate(['items', itemId]);
      addDiag({
        severity: 'error',
        code: 'STRICT_ACQUIRE_MODE_MISSING',
        file: 'items.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `items.${itemId} 在严格资产模式下必须显式声明 acquireMode（modal | toast）`,
      });
    }
    if (item.useAction) {
      referencedKnots.add(item.useAction);
      if (!hasKnot(item.useAction)) {
        const pos = itemsDoc.locate(['items', itemId, 'useAction']);
        addDiag({
          severity: 'error',
          code: 'UNKNOWN_KNOT',
          file: 'items.yaml',
          line: pos?.line,
          column: pos?.column,
          message: `items.${itemId}.useAction 引用了不存在的 Ink 节点: "${item.useAction}"`,
        });
      }
    }
    checkConditionExpr(
      item.exhaustedWhen,
      ['items', itemId, 'exhaustedWhen'],
      `items.${itemId}.exhaustedWhen`,
      undefined,
      'items.yaml',
      itemsDoc,
    );
  }
  if (Object.keys(region.puzzles ?? {}).length > 0 && !enabledModules.has('puzzle-lock')) {
    const pos = regionDoc.locate(['puzzles']);
    addDiag({
      severity: 'error',
      code: 'MODULE_REQUIRED',
      file: 'region.yaml',
      line: pos?.line,
      column: pos?.column,
      message: 'region.yaml 定义了 puzzles 预设，但 game.yaml -> modules 未启用 "puzzle-lock"',
    });
  }
  for (const [puzzleId, preset] of Object.entries(region.puzzles ?? {})) {
    if (preset.image) {
      checkAsset(
        preset.image,
        `puzzles.${puzzleId}.image`,
        'region.yaml',
        regionDoc,
        ['puzzles', puzzleId, 'image'],
        undefined,
        'puzzle',
      );
    } else if (strictAssets) {
      const pos = regionDoc.locate(['puzzles', puzzleId]);
      addDiag({
        severity: 'error',
        code: 'STRICT_PUZZLE_IMAGE_MISSING',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `puzzles.${puzzleId} 在严格资产模式下必须配置机关特写图 image`,
      });
    }
    referencedKnots.add(preset.okKnot);
    referencedKnots.add(preset.failKnot);
    if (!hasKnot(preset.okKnot)) {
      const pos = regionDoc.locate(['puzzles', puzzleId, 'okKnot']);
      addDiag({
        severity: 'error',
        code: 'INK_PUZZLE_UNKNOWN_KNOT',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `puzzles.${puzzleId}.okKnot 不存在: "${preset.okKnot}"`,
      });
    }
    if (!hasKnot(preset.failKnot)) {
      const pos = regionDoc.locate(['puzzles', puzzleId, 'failKnot']);
      addDiag({
        severity: 'error',
        code: 'INK_PUZZLE_UNKNOWN_KNOT',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `puzzles.${puzzleId}.failKnot 不存在: "${preset.failKnot}"`,
      });
    }
  }
  if (filesDoc) {
    for (const [fileId, fileDef] of Object.entries(filesData.files)) {
      fileDef.pages.forEach((page, pageIdx) => {
        if (page.diagram) {
          checkAsset(
            page.diagram,
            `files.${fileId}.pages[${pageIdx}].diagram`,
            'files.yaml',
            filesDoc,
            ['files', fileId, 'pages', pageIdx, 'diagram'],
          );
        }
      });
    }
  }

  if (enabledModules.has('corridor-fps') && !fps) {
    addDiag({
      severity: 'error',
      code: 'FPS_CATALOG_REQUIRED',
      file: 'game.yaml',
      message: '缺少 corridor-fps.yaml',
    });
  }
  if (fps && fpsDoc) {
    const fail = (code: string, field: (string | number)[], message: string) => {
      const pos = fpsDoc.locate(field);
      addDiag({
        severity: 'error',
        code,
        file: 'corridor-fps.yaml',
        line: pos?.line,
        column: pos?.column,
        message,
      });
    };
    if (!enabledModules.has('corridor-fps') || !enabledModules.has('grid-case') || !gridCaseData)
      fail('MODULE_REQUIRED', ['weapons'], '走廊战斗需要启用 corridor-fps、grid-case 和手提箱目录');
    const hp = region.flags?.['status.hp'];
    if (typeof hp !== 'number' || !Number.isInteger(hp) || hp <= 0 || hp > 100)
      fail('FPS_HP_REQUIRED', ['encounters'], '须在 region.yaml 声明 1–100 的 status.hp');
    const items = gridCaseData?.items ?? {};
    for (const [id, w] of Object.entries(fps.weapons)) {
      if (!Object.hasOwn(items, id))
        fail('FPS_GRID_ITEM', ['weapons', id, 'caseItemId'], '缺少网格物品 ' + id);
      // Spectrum uses stackable components for rounds; old grid catalogs use ammo.
      if (w.caseAmmoId && !['ammo', 'component'].includes(items[w.caseAmmoId]?.type))
        fail('FPS_GRID_AMMO', ['weapons', id, 'caseAmmoId'], '缺少网格弹药 ' + w.caseAmmoId);
    }
    for (const [id, enc] of Object.entries(fps.encounters)) {
      const at = ['encounters', id];
      for (const exit of ['victoryKnot', 'evacuatedKnot', 'defeatedKnot'] as const) {
        referencedKnots.add(enc[exit]);
        if (!hasKnot(enc[exit])) fail('UNKNOWN_KNOT', [...at, exit], '走廊出口不存在 ' + enc[exit]);
      }
      enc.supplies?.forEach((s, i) => {
        if (!Object.hasOwn(items, s.item))
          fail('FPS_GRID_ITEM', [...at, 'supplies', i, 'item'], '补给不存在 ' + s.item);
      });
      if (!enc.clueRules?.length || !story) continue;
      // A clue behind this very victory cannot help the player win it. Retreat remains possible.
      const reachable = new Set(
        analyzePuzzleGraph(gamesRoot, gameDirName, id, region)
          .nodes.filter((n) => n.reachable)
          .map((n) => n.id),
      );
      enc.clueRules.forEach(({ when }, i) => {
        const [field, ref] = Object.entries(when)[0];
        const [kind, defined] =
          field === 'requireFile'
            ? ['file', declaredFiles.has(ref)]
            : field === 'requireFlag'
              ? ['flag', declaredFlags.has(ref)]
              : ['item', declaredItems.has(ref)];
        const loc = [...at, 'clueRules', i, 'when', field];
        if (!defined) fail('FPS_UNKNOWN_CLUE', loc, '线索未声明 ' + ref);
        else if (!reachable.has(kind + ':' + ref))
          fail('FPS_UNREACHABLE_CLUE', loc, '胜利前不可达的线索 ' + ref);
      });
    }
  }

  if (combatData && combatDoc) {
    if (!enabledModules.has('depth-combat')) {
      addDiag({
        severity: 'error',
        code: 'MODULE_REQUIRED',
        file: 'combat.yaml',
        message: '存在 combat.yaml，但 game.yaml -> modules 未启用 "depth-combat"',
      });
    }
    for (const [encId, enc] of Object.entries(combatData.encounters)) {
      if (enc.track) {
        if (!gridCaseData || !enabledModules.has('grid-case')) {
          addDiag({ severity:'error', code:'MODULE_REQUIRED', file:'combat.yaml',
            message: `战术遭遇 ${encId} 需要启用背包模块 grid-case` });
        }
        for (const [kind, spec] of Object.entries(enc.track.enemies)) {
          if (spec.intelFile && !declaredFiles.has(spec.intelFile)) {
            addDiag({ severity:'error', code:'INVALID_TRACK_FILE', file:'combat.yaml',
              message: `战术遭遇 ${encId} 的 ${kind} 引用了不存在的档案 ${spec.intelFile}` });
          }
          if (spec.hidden && (!spec.anatomy?.some(a=>a.part==='body') || !spec.anatomy.some(a=>a.part==='weak'))) {
            addDiag({ severity:'error', code:'INVALID_TRACK_ANATOMY', file:'combat.yaml',
              message: `战术遭遇 ${encId} 的 ${kind} 解锁后需要躯干和弱点` });
          }
        }
        for (const unit of enc.wave) {
          if (!enc.track.enemies[unit.archetypeId] || unit.distance === undefined) {
            addDiag({ severity:'error', code:'INVALID_TRACK_WAVE', file:'combat.yaml',
              message: `战术遭遇 ${encId} 缺少 ${unit.archetypeId} 的战斗参数或入场距离` });
          }
        }
      }
      if (enc.backdrop) {
        checkAsset(
          enc.backdrop,
          `combat.encounters.${encId}.backdrop`,
          'combat.yaml',
          combatDoc,
          ['encounters', encId, 'backdrop'],
          undefined,
          'scene',
        );
      }
      referencedKnots.add(enc.winKnot);
      referencedKnots.add(enc.loseKnot);
      if (enc.fleeKnot) referencedKnots.add(enc.fleeKnot);
      for (const k of [enc.winKnot, enc.fleeKnot, enc.loseKnot].filter((x): x is string => Boolean(x))) {
        if (!hasKnot(k)) {
          addDiag({
            severity: 'error',
            code: 'UNKNOWN_KNOT',
            file: 'combat.yaml',
            message: `combat.encounters.${encId} 引用的 Ink 节点不存在: "${k}"`,
          });
        }
      }
    }
  }

  if (gridCaseData && gridCaseDoc) {
    if (!enabledModules.has('grid-case')) {
      addDiag({
        severity: 'error',
        code: 'MODULE_REQUIRED',
        file: 'grid-case.yaml',
        message: '存在 grid-case.yaml，但 game.yaml -> modules 未启用 "grid-case"',
      });
    }
    for (const [cId, cDef] of Object.entries(gridCaseData.items)) {
      if (cDef.icon) {
        checkAsset(
          cDef.icon,
          `gridCase.items.${cId}.icon`,
          'grid-case.yaml',
          gridCaseDoc,
          ['items', cId, 'icon'],
          undefined,
          'icon',
        );
      }
      if (cDef.exploreItemId && !declaredItems.has(cDef.exploreItemId)) {
        const pos = gridCaseDoc.locate(['items', cId, 'exploreItemId']);
        addDiag({
          severity: 'error',
          code: 'YAML_UNKNOWN_ITEM',
          file: 'grid-case.yaml',
          line: pos?.line,
          column: pos?.column,
          message: `gridCase.items.${cId}.exploreItemId 引用了未定义物品 "${cDef.exploreItemId}"`,
        });
      }
    }
  }

  if ((items.combines?.length ?? 0) > 0 && !enabledModules.has('item-combine')) {
    const pos = itemsDoc.locate(['combines']);
    addDiag({
      severity: 'error',
      code: 'MODULE_REQUIRED',
      file: 'items.yaml',
      line: pos?.line,
      column: pos?.column,
      message: 'items.yaml 定义了 combines 配方，但 game.yaml -> modules 未启用 "item-combine"',
    });
  }
  const seenCombineIds = new Set<string>();
  (items.combines ?? []).forEach((combine, idx) => {
    if (seenCombineIds.has(combine.id)) {
      const pos = itemsDoc.locate(['combines', idx, 'id']);
      addDiag({
        severity: 'error',
        code: 'DUPLICATE_ID',
        file: 'items.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `重复的合成配方 ID: "${combine.id}"`,
      });
    }
    seenCombineIds.add(combine.id);
    combine.inputs.forEach((inputId, inputIdx) => {
      if (!declaredItems.has(inputId)) {
        const pos = itemsDoc.locate(['combines', idx, 'inputs', inputIdx]);
        addDiag({
          severity: 'error',
          code: 'YAML_UNKNOWN_ITEM',
          file: 'items.yaml',
          line: pos?.line,
          column: pos?.column,
          message: `combines.${combine.id} 引用了未定义物品: "${inputId}"`,
        });
      }
    });
    referencedKnots.add(combine.action);
    if (!hasKnot(combine.action)) {
      const pos = itemsDoc.locate(['combines', idx, 'action']);
      addDiag({
        severity: 'error',
        code: 'UNKNOWN_KNOT',
        file: 'items.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `combines.${combine.id} 引用了不存在的 Ink 节点: "${combine.action}"`,
      });
    }
  });

  // StartLocation & onStart
  if (!locationIds.has(region.startLocation)) {
    const pos = regionDoc.locate(['startLocation']);
    addDiag({
      severity: 'error',
      code: 'UNKNOWN_LOCATION',
      file: 'region.yaml',
      line: pos?.line,
      column: pos?.column,
      message: `startLocation "${region.startLocation}" 不在 locations 列表中`,
    });
  }
  if (region.onStart) {
    referencedKnots.add(region.onStart);
    if (!hasKnot(region.onStart)) {
      const pos = regionDoc.locate(['onStart']);
      addDiag({
        severity: 'error',
        code: 'UNKNOWN_KNOT',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `onStart 引用的 Ink 节点不存在: "${region.onStart}"`,
      });
    }
  }

  // Locations & hotspots
  const floors = getRegionFloors(region);
  const floorIds = new Set(floors.map((f) => f.id));
  const seenLocationIds = new Set<string>();
  const seenHotspotIds = new Set<string>();
  const sceneImageCounts = new Map<string, number>();
  for (const loc of region.locations) {
    const clean = loc.sceneImage.replace(/^\.?\//, '');
    sceneImageCounts.set(clean, (sceneImageCounts.get(clean) ?? 0) + 1);
  }

  region.locations.forEach((loc, locIdx) => {
    const locCtx: DiagnosticContext = { locationId: loc.id };
    if (seenLocationIds.has(loc.id)) {
      const pos = regionDoc.locate(['locations', locIdx, 'id']);
      addDiag({
        severity: 'error',
        code: 'DUPLICATE_ID',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `重复的房间 ID: "${loc.id}"`,
        context: locCtx,
      });
    }
    seenLocationIds.add(loc.id);

    if (loc.floor && !floorIds.has(loc.floor)) {
      const pos = regionDoc.locate(['locations', locIdx, 'floor']);
      addDiag({
        severity: 'error',
        code: 'UNKNOWN_FLOOR',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `location.${loc.id}.floor 引用了未定义楼层 "${loc.floor}"`,
        context: locCtx,
      });
    } else if (floors.length > 1 && !loc.floor) {
      const pos = regionDoc.locate(['locations', locIdx, 'id']);
      addDiag({
        severity: 'error',
        code: 'UNKNOWN_FLOOR',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `多层地图模式下，房间 "${loc.id}" 必须声明 floor 字段`,
        context: locCtx,
      });
    }

    checkAsset(
      loc.sceneImage,
      `location.${loc.id}.sceneImage`,
      'region.yaml',
      regionDoc,
      ['locations', locIdx, 'sceneImage'],
      locCtx,
      'scene',
    );
    if (
      strictAssets &&
      !loc.allowReuseImage &&
      (sceneImageCounts.get(loc.sceneImage.replace(/^\.?\//, '')) ?? 0) > 1
    ) {
      const pos = regionDoc.locate(['locations', locIdx, 'sceneImage']);
      addDiag({
        severity: 'error',
        code: 'STRICT_SCENE_IMAGE_REUSED',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `location.${loc.id}.sceneImage 与其他房间复用同一场景图 "${loc.sceneImage}"，请补齐独立场景图或显式声明 allowReuseImage: true`,
        context: locCtx,
      });
    }

    if (loc.visitedFlag && !declaredFlags.has(loc.visitedFlag)) {
      const pos = regionDoc.locate(['locations', locIdx, 'visitedFlag']);
      addDiag({
        severity: 'error',
        code: 'YAML_UNKNOWN_FLAG',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `location.${loc.id}.visitedFlag 引用了未声明旗标 "${loc.visitedFlag}"`,
        context: locCtx,
      });
    }

    if (loc.onEnter) {
      referencedKnots.add(loc.onEnter);
      if (!hasKnot(loc.onEnter)) {
        const pos = regionDoc.locate(['locations', locIdx, 'onEnter']);
        addDiag({
          severity: 'error',
          code: 'UNKNOWN_KNOT',
          file: 'region.yaml',
          line: pos?.line,
          column: pos?.column,
          message: `location.${loc.id}.onEnter 引用的 Ink 节点不存在: "${loc.onEnter}"`,
          context: locCtx,
        });
      }
    }

    checkConditionExpr(
      loc.mapVisibleWhen,
      ['locations', locIdx, 'mapVisibleWhen'],
      `location.${loc.id}.mapVisibleWhen`,
      locCtx,
    );
    checkConditionExpr(
      loc.resolvedWhen,
      ['locations', locIdx, 'resolvedWhen'],
      `location.${loc.id}.resolvedWhen`,
      locCtx,
    );

    if (loc.digest && typeof loc.digest === 'object' && loc.digest.when) {
      loc.digest.when.forEach((rule, wIdx) => {
        checkConditionExpr(
          rule.condition,
          ['locations', locIdx, 'digest', 'when', wIdx, 'condition'],
          `location.${loc.id}.digest.when[${wIdx}]`,
          locCtx,
        );
      });
    }

    (loc.variants ?? []).forEach((variant, varIdx) => {
      checkAsset(
        variant.sceneImage,
        `location.${loc.id}.variants.${variant.id}.sceneImage`,
        'region.yaml',
        regionDoc,
        ['locations', locIdx, 'variants', varIdx, 'sceneImage'],
        locCtx,
        'scene',
      );
      checkConditionExpr(
        variant.when,
        ['locations', locIdx, 'variants', varIdx, 'when'],
        `location.${loc.id}.variants.${variant.id}.when`,
        locCtx,
      );
    });

    loc.hotspots.forEach((spot, spotIdx) => {
      const spotCtx: DiagnosticContext = { locationId: loc.id, hotspotId: spot.id };
      if (seenHotspotIds.has(spot.id)) {
        const pos = regionDoc.locate(['locations', locIdx, 'hotspots', spotIdx, 'id']);
        addDiag({
          severity: 'error',
          code: 'DUPLICATE_ID',
          file: 'region.yaml',
          line: pos?.line,
          column: pos?.column,
          message: `重复的热点 ID: "${spot.id}"`,
          context: spotCtx,
        });
      }
      seenHotspotIds.add(spot.id);

      if (spot.exitTo && !locationIds.has(spot.exitTo)) {
        const pos = regionDoc.locate(['locations', locIdx, 'hotspots', spotIdx, 'exitTo']);
        addDiag({
          severity: 'error',
          code: 'UNKNOWN_LOCATION',
          file: 'region.yaml',
          line: pos?.line,
          column: pos?.column,
          message: `hotspot.${spot.id}.exitTo 引用了未知房间: "${spot.exitTo}"`,
          context: spotCtx,
        });
      }
      referencedKnots.add(spot.action);
      if (!hasKnot(spot.action)) {
        const pos = regionDoc.locate(['locations', locIdx, 'hotspots', spotIdx, 'action']);
        addDiag({
          severity: 'error',
          code: 'UNKNOWN_KNOT',
          file: 'region.yaml',
          line: pos?.line,
          column: pos?.column,
          message: `hotspot.${spot.id}.action 引用了不存在的 Ink 节点: "${spot.action}"`,
          context: spotCtx,
        });
      }
      checkConditionExpr(
        spot.when,
        ['locations', locIdx, 'hotspots', spotIdx, 'when'],
        `hotspot.${spot.id}.when`,
        spotCtx,
      );
      if (spot.closeupImage) {
        checkAsset(
          spot.closeupImage,
          `hotspot.${spot.id}.closeupImage`,
          'region.yaml',
          regionDoc,
          ['locations', locIdx, 'hotspots', spotIdx, 'closeupImage'],
          spotCtx,
          'closeup',
        );
      }
    });
  });

  // Roads & connectivity
  const seenRoadIds = new Set<string>();
  region.roads.forEach((road, roadIdx) => {
    const roadCtx: DiagnosticContext = { roadId: road.id };
    if (seenRoadIds.has(road.id)) {
      const pos = regionDoc.locate(['roads', roadIdx, 'id']);
      addDiag({
        severity: 'error',
        code: 'DUPLICATE_ID',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `重复的道路 ID: "${road.id}"`,
        context: roadCtx,
      });
    }
    seenRoadIds.add(road.id);

    if (!locationIds.has(road.from)) {
      const pos = regionDoc.locate(['roads', roadIdx, 'from']);
      addDiag({
        severity: 'error',
        code: 'UNKNOWN_LOCATION',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `road.${road.id}.from 不存在: "${road.from}"`,
        context: roadCtx,
      });
    }
    if (!locationIds.has(road.to)) {
      const pos = regionDoc.locate(['roads', roadIdx, 'to']);
      addDiag({
        severity: 'error',
        code: 'UNKNOWN_LOCATION',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `road.${road.id}.to 不存在: "${road.to}"`,
        context: roadCtx,
      });
    }
    checkConditionExpr(road.when, ['roads', roadIdx, 'when'], `road.${road.id}.when`, roadCtx);
  });

  const visited = new Set<string>([region.startLocation]);
  const queue = [region.startLocation];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const road of region.roads) {
      let next: string | null = null;
      if (road.from === cur) next = road.to;
      else if (road.bidirectional !== false && road.to === cur) next = road.from;
      if (next && locationIds.has(next) && !visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  region.locations.forEach((loc, locIdx) => {
    if (!visited.has(loc.id)) {
      const pos = regionDoc.locate(['locations', locIdx, 'id']);
      addDiag({
        severity: 'error',
        code: 'UNREACHABLE_LOCATION',
        file: 'region.yaml',
        line: pos?.line,
        column: pos?.column,
        message: `房间 "${loc.id}" 从起点 "${region.startLocation}" 无法连通（孤立房间）`,
        context: { locationId: loc.id },
      });
    }
  });

  // Non-blocking warnings: unreferenced knots & unused public assets
  for (const knotName of knots) {
    if (!referencedKnots.has(knotName)) {
      const decl = inkAnalysis.knots.get(knotName);
      addDiag({
        severity: 'warning',
        code: 'UNREFERENCED_KNOT',
        file: decl?.file ?? 'story.ink',
        line: decl?.line,
        column: decl?.column,
        message: `Ink 节点 "${knotName}" 未被 region.yaml / items.yaml / # puzzle 或其他节点跳转引用`,
        context: { knot: knotName },
      });
    }
  }

  for (const relAsset of listFilesRecursive(publicDir)) {
    if (!referencedAssets.has(relAsset)) {
      addDiag({
        severity: 'warning',
        code: 'UNUSED_ASSET',
        file: `public/${relAsset}`,
        message: `资源文件未被配置引用: public/${relAsset}`,
      });
    }
  }

  const knotsCount = story ? story.mainContentContainer.namedContent.size : 0;
  return finalize(region.locations.length, region.roads.length, knotsCount, knots);
}
