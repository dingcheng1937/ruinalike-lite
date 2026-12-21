import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkComfyHealth,
  ensureComfyRunning,
  queueAndFetchImage,
  resolveComfyConfig,
  uploadImage,
} from './client.ts';
import {
  buildWorkflow,
  getKindSpec,
  type ComfyPreset,
  type GenAssetKind,
} from './workflows.ts';

const VALID_PRESETS = new Set<ComfyPreset>([
  'z-image-turbo',
  'krea-horror',
  'krea-turbo',
  'flux-kontext',
  'qwen',
  'qwen-edit',
  'flux-klein',
  'sdxl',
]);

const IMAGE_EDIT_PRESETS = new Set<ComfyPreset>(['qwen-edit', 'flux-kontext']);

const VALID_KINDS = new Set<GenAssetKind>([
  'concept',
  'scene',
  'closeup',
  'puzzle',
  'portrait',
  'icon',
  'raw',
]);

export function buildNormalizeFilter(
  width: number,
  height: number,
  ps2 = false,
): { flag: '-vf' | '-filter_complex'; filter: string } {
  if (!ps2) {
    return {
      flag: '-vf',
      filter: `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}:(iw-${width})/2:(ih-${height})/2`,
    };
  }

  const lowW = Math.max(64, Math.round(width / 3));
  const lowH = Math.max(64, Math.round(height / 3));
  return {
    flag: '-filter_complex',
    filter: `[0:v]scale=${lowW}:${lowH}:force_original_aspect_ratio=increase:flags=area,crop=${lowW}:${lowH}:(iw-${lowW})/2:(ih-${lowH})/2,split[a][b];[a]palettegen=max_colors=96:stats_mode=single[p];[b][p]paletteuse=dither=bayer:bayer_scale=3,format=rgba,scale=${width}:${height}:flags=neighbor`,
  };
}

export function normalizeGeneratedImage(
  rawPath: string,
  outPath: string,
  kind: GenAssetKind,
  opts: { ps2?: boolean } = {},
): { bytes: number; width: number; height: number } {
  const spec = getKindSpec(kind);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  if (kind === 'raw' && !opts.ps2) {
    fs.copyFileSync(rawPath, outPath);
    return { bytes: fs.statSync(outPath).size, width: spec.width, height: spec.height };
  }

  const { flag, filter } = buildNormalizeFilter(spec.width, spec.height, Boolean(opts.ps2));
  const qualities = spec.format === 'webp' ? [90, 82, 74, 65] : [2, 4, 6, 8, 12];

  let lastBytes = 0;
  for (const q of qualities) {
    const args =
      spec.format === 'png'
        ? ['-y', '-i', rawPath, flag, filter, outPath]
        : spec.format === 'webp'
          ? ['-y', '-i', rawPath, flag, filter, '-c:v', 'libwebp', '-quality', String(q), outPath]
          : ['-y', '-i', rawPath, flag, filter, '-q:v', String(q), outPath];

    const res = spawnSync('ffmpeg', args, { encoding: 'utf8' });
    if (res.error) {
      throw new Error(`调用 ffmpeg 失败: ${res.error.message}`);
    }
    if (res.status !== 0) {
      throw new Error(`ffmpeg 压图失败 (${res.status}): ${res.stderr?.slice(0, 400)}`);
    }

    lastBytes = fs.statSync(outPath).size;
    if (spec.format === 'png' || lastBytes <= spec.maxBytes) {
      return { bytes: lastBytes, width: spec.width, height: spec.height };
    }
  }

  return { bytes: lastBytes, width: spec.width, height: spec.height };
}

interface CliOptions {
  check: boolean;
  autoStart: boolean;
  ps2: boolean;
  preset: ComfyPreset;
  kind: GenAssetKind;
  prompt?: string;
  promptFile?: string;
  negative?: string;
  input?: string;
  out?: string;
  width?: number;
  height?: number;
  seed?: number;
  steps?: number;
  cfg?: number;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    check: false,
    autoStart: false,
    ps2: false,
    preset: 'z-image-turbo',
    kind: 'concept',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--check') {
      opts.check = true;
      continue;
    }
    if (arg === '--auto-start') {
      opts.autoStart = true;
      continue;
    }
    if (arg === '--ps2') {
      opts.ps2 = true;
      continue;
    }

    const next = argv[i + 1];
    if (arg === '--preset') {
      if (!next || !VALID_PRESETS.has(next as ComfyPreset)) {
        throw new Error(
          `无效 --preset: ${next ?? '(空)'}（可选：${[...VALID_PRESETS].join(' | ')}）`,
        );
      }
      opts.preset = next as ComfyPreset;
      i++;
    } else if (arg === '--kind') {
      if (!next || !VALID_KINDS.has(next as GenAssetKind)) {
        throw new Error(
          `无效 --kind: ${next ?? '(空)'}（可选：${[...VALID_KINDS].join(' | ')}）`,
        );
      }
      opts.kind = next as GenAssetKind;
      i++;
    } else if (arg === '--prompt') {
      opts.prompt = next;
      i++;
    } else if (arg === '--prompt-file') {
      opts.promptFile = next;
      i++;
    } else if (arg === '--negative') {
      opts.negative = next;
      i++;
    } else if (arg === '--input') {
      opts.input = next;
      i++;
    } else if (arg === '--out') {
      opts.out = next;
      i++;
    } else if (arg === '--width') {
      opts.width = Number(next);
      i++;
    } else if (arg === '--height') {
      opts.height = Number(next);
      i++;
    } else if (arg === '--seed') {
      opts.seed = Number(next);
      i++;
    } else if (arg === '--steps') {
      opts.steps = Number(next);
      i++;
    } else if (arg === '--cfg') {
      opts.cfg = Number(next);
      i++;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return opts;
}

async function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const opts = parseArgs(process.argv.slice(2));
  const config = resolveComfyConfig(repoRoot);

  if (opts.check) {
    if (opts.autoStart) {
      const state = await ensureComfyRunning(config, true);
      console.log(
        JSON.stringify(
          {
            ok: true,
            url: config.url,
            started: state.started,
            device: state.device,
            vramTotalGb: state.vramTotalGb,
          },
          null,
          2,
        ),
      );
      return;
    }
    const health = await checkComfyHealth(config.url);
    console.log(JSON.stringify({ url: config.url, ...health }, null, 2));
    process.exitCode = health.ok ? 0 : 1;
    return;
  }

  const promptText = opts.promptFile
    ? fs.readFileSync(path.resolve(opts.promptFile), 'utf8').trim()
    : (opts.prompt?.trim() ?? '');

  if (!promptText) {
    throw new Error('缺少提示词：请传入 --prompt "..." 或 --prompt-file <path>');
  }
  if (!opts.out) {
    throw new Error('缺少输出路径：请传入 --out <path>');
  }

  const startedAt = Date.now();
  const server = await ensureComfyRunning(config, opts.autoStart);
  if (server.started) {
    console.error(`[comfy-gen] 已自动拉起本地 ComfyUI (${config.url})`);
  }

  let inputImageName: string | undefined;
  if (IMAGE_EDIT_PRESETS.has(opts.preset)) {
    if (!opts.input) {
      throw new Error(`preset "${opts.preset}" 必须传入 --input <image-path>`);
    }
    inputImageName = await uploadImage(config.url, path.resolve(opts.input));
  }

  const spec = getKindSpec(opts.kind);
  const seed =
    typeof opts.seed === 'number' && Number.isFinite(opts.seed)
      ? Math.floor(opts.seed)
      : crypto.randomInt(1, 2 ** 31 - 1);

  const workflow = buildWorkflow({
    preset: opts.preset,
    prompt: promptText,
    negativePrompt: opts.negative,
    width: opts.width ?? spec.genWidth,
    height: opts.height ?? spec.genHeight,
    seed,
    steps: opts.steps,
    cfg: opts.cfg,
    inputImageName,
  });

  const fetched = await queueAndFetchImage(config.url, workflow, config.clientId, {
    timeoutMs: config.timeoutMs,
    pollIntervalMs: config.pollIntervalMs,
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-comfy-'));
  try {
    const rawPath = path.join(tmpDir, fetched.filename || 'raw.png');
    fs.writeFileSync(rawPath, fetched.buffer);
    const outPath = path.resolve(opts.out);
    const finalInfo = normalizeGeneratedImage(rawPath, outPath, opts.kind, { ps2: opts.ps2 });
    const elapsedSec = Math.round(((Date.now() - startedAt) / 1000) * 10) / 10;

    console.log(
      JSON.stringify(
        {
          ok: true,
          preset: opts.preset,
          kind: opts.kind,
          ps2: opts.ps2,
          seed,
          promptId: fetched.promptId,
          out: outPath,
          width: finalInfo.width,
          height: finalInfo.height,
          bytes: finalInfo.bytes,
          elapsedSec,
          device: server.device,
        },
        null,
        2,
      ),
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const isEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  main().catch((err) => {
    console.error(`[comfy-gen] 错误: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
