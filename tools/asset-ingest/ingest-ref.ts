import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

export type RefAssetKind = 'scene' | 'closeup' | 'puzzle';
export type RefAssetStatus = 'ref' | 'final';
export type RefCropAnchor = 'center' | 'top' | 'bottom';

export interface RefManifestEntry {
  target: string;
  kind: RefAssetKind;
  status: RefAssetStatus;
  source: string;
  referer?: string;
  crop?: RefCropAnchor;
  note?: string;
}

export interface RefManifest {
  game: string;
  entries: RefManifestEntry[];
}

export interface TargetImageSpec {
  width: number;
  height: number;
  maxBytes: number;
}

export interface StatusSummaryItem {
  target: string;
  kind: RefAssetKind;
  status: RefAssetStatus;
  exists: boolean;
  bytes: number | null;
  note?: string;
}

export interface RefStatusSummary {
  game: string;
  total: number;
  refCount: number;
  finalCount: number;
  missingCount: number;
  byKind: Record<RefAssetKind, { total: number; ref: number; final: number; missing: number }>;
  items: StatusSummaryItem[];
}

const VALID_KINDS = new Set<RefAssetKind>(['scene', 'closeup', 'puzzle']);
const VALID_STATUSES = new Set<RefAssetStatus>(['ref', 'final']);
const VALID_CROPS = new Set<RefCropAnchor>(['center', 'top', 'bottom']);

export function getTargetSpec(kind: RefAssetKind): TargetImageSpec {
  if (kind === 'scene') {
    return { width: 1280, height: 720, maxBytes: 150 * 1024 };
  }
  return { width: 960, height: 540, maxBytes: 120 * 1024 };
}

export function buildFfmpegFilter(kind: RefAssetKind, crop: RefCropAnchor = 'center'): string {
  const { width, height } = getTargetSpec(kind);
  const yExpr =
    crop === 'top' ? '0' : crop === 'bottom' ? `ih-${height}` : `(ih-${height})/2`;
  return `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}:(iw-${width})/2:${yExpr}`;
}

export function normalizeTargetPath(rawTarget: string): string {
  return rawTarget.replace(/\\/g, '/').replace(/^\.?\//, '');
}

export function parseRefManifest(rawYaml: string): RefManifest {
  const parsed = yaml.load(rawYaml);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('ref-manifest.yaml 必须是对象');
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.game !== 'string' || !obj.game.trim()) {
    throw new Error('ref-manifest.yaml 缺少有效的 game 字段');
  }
  if (!Array.isArray(obj.entries)) {
    throw new Error('ref-manifest.yaml 缺少 entries 数组');
  }

  const seenTargets = new Set<string>();
  const entries: RefManifestEntry[] = obj.entries.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`entries[${idx}] 必须是对象`);
    }
    const row = item as Record<string, unknown>;
    const rawTarget = typeof row.target === 'string' ? normalizeTargetPath(row.target.trim()) : '';
    if (!rawTarget) {
      throw new Error(`entries[${idx}] 缺少 target 路径`);
    }
    if (seenTargets.has(rawTarget)) {
      throw new Error(`entries[${idx}] 存在重复的 target: ${rawTarget}`);
    }
    seenTargets.add(rawTarget);

    const kind = row.kind as RefAssetKind;
    if (!VALID_KINDS.has(kind)) {
      throw new Error(`entries[${idx}] (${rawTarget}) 的 kind 无效: ${String(row.kind)}`);
    }

    const status = (row.status ?? 'ref') as RefAssetStatus;
    if (!VALID_STATUSES.has(status)) {
      throw new Error(`entries[${idx}] (${rawTarget}) 的 status 无效: ${String(row.status)}`);
    }

    const source = typeof row.source === 'string' ? row.source.trim() : '';
    if (!source) {
      throw new Error(`entries[${idx}] (${rawTarget}) 缺少 source`);
    }

    let crop: RefCropAnchor | undefined;
    if (row.crop !== undefined) {
      if (typeof row.crop !== 'string' || !VALID_CROPS.has(row.crop as RefCropAnchor)) {
        throw new Error(`entries[${idx}] (${rawTarget}) 的 crop 无效: ${String(row.crop)}`);
      }
      crop = row.crop as RefCropAnchor;
    }

    return {
      target: rawTarget,
      kind,
      status,
      source,
      ...(typeof row.referer === 'string' && row.referer.trim() ? { referer: row.referer.trim() } : {}),
      ...(crop ? { crop } : {}),
      ...(typeof row.note === 'string' && row.note.trim() ? { note: row.note.trim() } : {}),
    };
  });

  return {
    game: obj.game.trim(),
    entries,
  };
}

export function summarizeRefStatus(manifest: RefManifest, publicDir: string): RefStatusSummary {
  const byKind: RefStatusSummary['byKind'] = {
    scene: { total: 0, ref: 0, final: 0, missing: 0 },
    closeup: { total: 0, ref: 0, final: 0, missing: 0 },
    puzzle: { total: 0, ref: 0, final: 0, missing: 0 },
  };
  let refCount = 0;
  let finalCount = 0;
  let missingCount = 0;

  const items: StatusSummaryItem[] = manifest.entries.map((entry) => {
    const absPath = path.join(publicDir, entry.target);
    const exists = fs.existsSync(absPath);
    const bytes = exists ? fs.statSync(absPath).size : null;

    byKind[entry.kind].total += 1;
    if (!exists) {
      missingCount += 1;
      byKind[entry.kind].missing += 1;
    }
    if (entry.status === 'final') {
      finalCount += 1;
      byKind[entry.kind].final += 1;
    } else {
      refCount += 1;
      byKind[entry.kind].ref += 1;
    }

    return {
      target: entry.target,
      kind: entry.kind,
      status: entry.status,
      exists,
      bytes,
      ...(entry.note ? { note: entry.note } : {}),
    };
  });

  return {
    game: manifest.game,
    total: manifest.entries.length,
    refCount,
    finalCount,
    missingCount,
    byKind,
    items,
  };
}

function guessExtFromUrlOrType(url: string, contentType: string | null): string {
  if (contentType) {
    if (contentType.includes('png')) return '.png';
    if (contentType.includes('webp')) return '.webp';
    if (contentType.includes('jpeg') || contentType.includes('jpg')) return '.jpg';
  }
  const clean = url.split('?')[0].split('#')[0];
  const ext = path.extname(clean).toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    return ext === '.jpeg' ? '.jpg' : ext;
  }
  return '.jpg';
}

export async function resolveSourceToLocalFile(
  entry: RefManifestEntry,
  rawCacheDir: string,
  manifestDir: string,
  force = false,
): Promise<string> {
  if (!/^https?:\/\//i.test(entry.source)) {
    const candidate = path.isAbsolute(entry.source)
      ? entry.source
      : path.resolve(manifestDir, entry.source);
    if (!fs.existsSync(candidate)) {
      throw new Error(`本地参考图不存在: ${candidate}`);
    }
    return candidate;
  }

  fs.mkdirSync(rawCacheDir, { recursive: true });
  const hash = crypto.createHash('sha256').update(entry.source).digest('hex').slice(0, 16);
  const cachedMatch = fs
    .readdirSync(rawCacheDir)
    .find((name) => name.startsWith(`${hash}.`) && !name.endsWith('.part'));
  if (cachedMatch && !force) {
    return path.join(rawCacheDir, cachedMatch);
  }

  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
  };
  if (entry.referer) {
    headers.Referer = entry.referer;
  }

  const res = await fetch(entry.source, { headers, redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`下载失败 (${res.status} ${res.statusText}): ${entry.source}`);
  }
  const contentType = res.headers.get('content-type');
  if (contentType && !contentType.startsWith('image/')) {
    throw new Error(`响应不是图片 (${contentType}): ${entry.source}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 512) {
    throw new Error(`下载文件过小 (${buf.length} B)，疑似异常响应: ${entry.source}`);
  }

  const ext = guessExtFromUrlOrType(entry.source, contentType);
  const cachedPath = path.join(rawCacheDir, `${hash}${ext}`);
  fs.writeFileSync(cachedPath, buf);
  return cachedPath;
}

export function normalizeImageWithFfmpeg(
  inputPath: string,
  outputPath: string,
  kind: RefAssetKind,
  crop: RefCropAnchor = 'center',
): { bytes: number; quality: number } {
  const spec = getTargetSpec(kind);
  const filter = buildFfmpegFilter(kind, crop);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const qualities = [4, 6, 8, 10, 12, 15, 18];
  let lastBytes = 0;
  let lastQuality = qualities[0];

  for (const q of qualities) {
    const tmpPath = `${outputPath}.tmp-${process.pid}.jpg`;
    const proc = spawnSync(
      'ffmpeg',
      ['-y', '-v', 'error', '-i', inputPath, '-vf', filter, '-frames:v', '1', '-q:v', String(q), tmpPath],
      { encoding: 'utf8' },
    );
    if (proc.error) {
      throw new Error(`调用 ffmpeg 失败: ${proc.error.message}`);
    }
    if (proc.status !== 0) {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      throw new Error(`ffmpeg 转换失败 (code=${proc.status}): ${proc.stderr || inputPath}`);
    }

    const bytes = fs.statSync(tmpPath).size;
    lastBytes = bytes;
    lastQuality = q;
    if (bytes <= spec.maxBytes || q === qualities[qualities.length - 1]) {
      fs.renameSync(tmpPath, outputPath);
      return { bytes, quality: q };
    }
    fs.unlinkSync(tmpPath);
  }

  return { bytes: lastBytes, quality: lastQuality };
}

function parseCliArgs(argv: string[]) {
  let game = process.env.GAME || 'rpd-prologue';
  let manifestPath = '';
  let dryRun = false;
  let statusOnly = false;
  let force = false;
  let only = '';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--game' && argv[i + 1]) {
      game = argv[++i];
    } else if (arg === '--manifest' && argv[i + 1]) {
      manifestPath = argv[++i];
    } else if (arg === '--only' && argv[i + 1]) {
      only = argv[++i];
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--status') {
      statusOnly = true;
    } else if (arg === '--force') {
      force = true;
    }
  }

  return { game, manifestPath, dryRun, statusOnly, force, only };
}

function printStatusReport(summary: RefStatusSummary): void {
  console.log(`\n=== 参考美术资产台账 [${summary.game}] ===`);
  console.log(
    `总计: ${summary.total} | 攻略参考图(ref): ${summary.refCount} | 正式美术(final): ${summary.finalCount} | 缺失: ${summary.missingCount}`,
  );
  for (const kind of ['scene', 'closeup', 'puzzle'] as const) {
    const b = summary.byKind[kind];
    console.log(`  - ${kind}: ${b.total} (ref=${b.ref}, final=${b.final}, missing=${b.missing})`);
  }
  console.log('\n明细:');
  for (const item of summary.items) {
    const sizeText = item.exists && item.bytes !== null ? `${Math.round(item.bytes / 1024)}KB` : 'MISSING';
    const tag = item.status === 'final' ? 'FINAL' : 'REF  ';
    console.log(`  [${tag}] (${item.kind.padEnd(7)}) ${item.target} [${sizeText}]${item.note ? ` — ${item.note}` : ''}`);
  }
}

async function runCli() {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const opts = parseCliArgs(process.argv.slice(2));
  const resolvedManifest = opts.manifestPath
    ? path.resolve(rootDir, opts.manifestPath)
    : path.join(rootDir, '.asset-gen', opts.game, 'ref-manifest.yaml');

  if (!fs.existsSync(resolvedManifest)) {
    throw new Error(`找不到清单文件: ${resolvedManifest}`);
  }

  const manifest = parseRefManifest(fs.readFileSync(resolvedManifest, 'utf8'));
  const gameId = manifest.game || opts.game;
  const publicDir = path.join(rootDir, 'games', gameId, 'public');
  const rawCacheDir = path.join(rootDir, '.asset-gen', gameId, 'raw');
  const manifestDir = path.dirname(resolvedManifest);

  if (opts.statusOnly) {
    printStatusReport(summarizeRefStatus(manifest, publicDir));
    return;
  }

  const targets = opts.only
    ? manifest.entries.filter((e) => e.target.includes(opts.only))
    : manifest.entries;

  let processed = 0;
  let skippedFinal = 0;
  for (const entry of targets) {
    const outPath = path.join(publicDir, entry.target);
    if (entry.status === 'final' && fs.existsSync(outPath) && !opts.force) {
      skippedFinal += 1;
      continue;
    }

    if (opts.dryRun) {
      const spec = getTargetSpec(entry.kind);
      console.log(`[DRY-RUN] ${entry.target} <- ${entry.source} (${spec.width}x${spec.height}, <=${Math.round(spec.maxBytes / 1024)}KB)`);
      processed += 1;
      continue;
    }

    const localInput = await resolveSourceToLocalFile(entry, rawCacheDir, manifestDir, opts.force);
    const result = normalizeImageWithFfmpeg(localInput, outPath, entry.kind, entry.crop ?? 'center');
    console.log(
      `[OK] ${entry.target} (${Math.round(result.bytes / 1024)} KB, q=${result.quality}) <- ${entry.source}`,
    );
    processed += 1;
  }

  console.log(`\n完成: 处理 ${processed} 项，跳过已就绪正式图 ${skippedFinal} 项。`);
  if (!opts.dryRun) {
    printStatusReport(summarizeRefStatus(manifest, publicDir));
  }
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  runCli().catch((err) => {
    console.error(`[ingest-ref] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
