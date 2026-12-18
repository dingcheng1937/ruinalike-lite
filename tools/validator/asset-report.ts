import fs from 'node:fs';
import path from 'node:path';
import { ItemsCatalogSchema, RegionDefSchema } from '../../packages/schema/index.ts';
import { readImageDimensions } from './image-dimensions.ts';
import { formatDiagnostic, loadYamlDoc, validateSingleGame } from './core.ts';

export function generateAssetGapReport(
  gamesRoot: string,
  modulesRoot: string,
  gameDirName: string,
): string {
  const res = validateSingleGame(gamesRoot, modulesRoot, gameDirName, { strictAssets: true });
  const gameDir = path.join(gamesRoot, gameDirName);
  const itemsDoc = loadYamlDoc(path.join(gameDir, 'items.yaml'));
  const regionDoc = loadYamlDoc(path.join(gameDir, 'region.yaml'));
  const items = ItemsCatalogSchema.safeParse(itemsDoc.data);
  const region = RegionDefSchema.safeParse(regionDoc.data);

  const lines: string[] = [
    `# 资产缺口与严格校验清单：\`games/${gameDirName}\``,
    '',
    `- 严格错误（Errors）：**${res.errors.length}**`,
    `- 严格警告（Warnings）：**${res.warnings.length}**`,
    `- 房间总数：${res.locationsCount} | 道路总数：${res.roadsCount} | Ink 节点数：${res.knotsCount}`,
    '',
  ];

  if (items.success) {
    lines.push('## 1. 物品图标与分级（`items.yaml`）', '');
    lines.push('| 物品 ID | 名称 | 图标路径 | 大小 / 格式 | `acquireMode` | 状态 |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const [id, item] of Object.entries(items.data.items)) {
      const fullPath = path.join(gameDir, 'public', item.icon.replace(/^\.?\//, ''));
      const exists = fs.existsSync(fullPath);
      const dims = exists ? readImageDimensions(fullPath) : null;
      const bytes = exists ? fs.statSync(fullPath).size : 0;
      const isPlaceholder = Boolean(dims?.format === 'svg' && bytes < 1024);
      const dimLabel = dims ? `${dims.width}×${dims.height} (${dims.format}, ${bytes} B)` : '缺失/无效';
      const issues: string[] = [];
      if (!exists || !dims) issues.push('缺图');
      else if (isPlaceholder) issues.push('占位SVG');
      if (!item.acquireMode) issues.push('缺acquireMode');
      lines.push(
        `| \`${id}\` | ${item.name} | \`${item.icon}\` | ${dimLabel} | ${item.acquireMode ?? '—'} | ${issues.length === 0 ? '✅ 就绪' : `❌ ${issues.join(' / ')}`} |`,
      );
    }
    lines.push('');
  }

  if (region.success) {
    lines.push('## 2. 房间场景图与状态差分（`region.yaml -> locations`）', '');
    lines.push('| 房间 ID | 名称 | 场景图 | 变体数 | 状态 |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const loc of region.data.locations) {
      const fullPath = path.join(gameDir, 'public', loc.sceneImage.replace(/^\.?\//, ''));
      const dims = fs.existsSync(fullPath) ? readImageDimensions(fullPath) : null;
      const variantsCount = loc.variants?.length ?? 0;
      lines.push(
        `| \`${loc.id}\` | ${loc.name} | \`${loc.sceneImage}\` (${dims ? `${dims.width}×${dims.height}` : '缺失'}) | ${variantsCount} | ${dims ? '✅ 基础图就绪' : '❌ 缺图'} |`,
      );
    }
    lines.push('');

    lines.push('## 3. 机关特写图（`region.yaml -> puzzles`）', '');
    lines.push('| 机关 ID | 标题 | 特写图 | 状态 |');
    lines.push('| --- | --- | --- | --- |');
    for (const [pId, preset] of Object.entries(region.data.puzzles ?? {})) {
      if (!preset.image) {
        lines.push(`| \`${pId}\` | ${preset.title} | — | ❌ 缺图 |`);
        continue;
      }
      const fullPath = path.join(gameDir, 'public', preset.image.replace(/^\.?\//, ''));
      const dims = fs.existsSync(fullPath) ? readImageDimensions(fullPath) : null;
      const status = !dims
        ? '❌ 缺失/无效'
        : dims.format === 'svg'
          ? '❌ 占位SVG'
          : '✅ 就绪';
      lines.push(
        `| \`${pId}\` | ${preset.title} | \`${preset.image}\` (${dims ? `${dims.width}×${dims.height} ${dims.format}` : '缺失'}) | ${status} |`,
      );
    }
    lines.push('');

    lines.push('## 4. 角色立绘与情绪差分（`region.yaml -> speakers`）', '');
    lines.push('| 发言人 ID | 名称 | 默认立绘 | 已声明情绪差分 | 状态 |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const [sId, sp] of Object.entries(region.data.speakers ?? {})) {
      const fullPath = path.join(gameDir, 'public', sp.portrait.replace(/^\.?\//, ''));
      const dims = fs.existsSync(fullPath) ? readImageDimensions(fullPath) : null;
      const bytes = fs.existsSync(fullPath) ? fs.statSync(fullPath).size : 0;
      const moods = Object.keys(sp.portraits ?? {});
      const isPlaceholder = Boolean(dims?.format === 'svg' && bytes < 1024);
      lines.push(
        `| \`${sId}\` | ${sp.name} | \`${sp.portrait}\` (${bytes} B) | ${moods.length > 0 ? moods.join(', ') : '无'} | ${!dims ? '❌ 缺图' : isPlaceholder ? '❌ 占位SVG' : '✅ 就绪'} |`,
      );
    }
    lines.push('');
  }

  lines.push('## 5. 严格校验诊断明细', '');
  if (res.diagnostics.length === 0) {
    lines.push('- ✅ 无严格校验错误或警告。');
  } else {
    for (const d of res.diagnostics) {
      lines.push(`- [${d.severity.toUpperCase()}] ${formatDiagnostic(d)}`);
    }
  }
  lines.push('');

  return lines.join('\n');
}
