import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ensureComfyRunning,
  freeComfyMemory,
  queueAndFetchImage,
  resolveComfyConfig,
  uploadImage,
} from './client.ts';
import { normalizeGeneratedImage } from './generate.ts';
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
  'asset-sam',
  'hq-flux2dev-turbo',
]);

const IMAGE_EDIT_PRESETS = new Set<ComfyPreset>(['qwen-edit', 'flux-kontext']);

const VALID_KINDS = new Set<GenAssetKind>([
  'concept',
  'scene',
  'closeup',
  'puzzle',
  'portrait',
  'icon',
  'sprite',
  'raw',
]);

export interface BatchTask {
  preset: ComfyPreset;
  kind: GenAssetKind;
  prompt?: string;
  promptFile?: string;
  negative?: string;
  input?: string;
  out: string;
  width?: number;
  height?: number;
  seed?: number;
  steps?: number;
  cfg?: number;
  ps2?: boolean;
  postprocess?: 'none' | 'ps2' | 'ps2-crt';
  noLightning?: boolean;
  samPoints?: string;
}

export interface BatchManifest {
  tasks: BatchTask[];
}

/** 稳定地按 preset 聚类，保持同 preset 内的原始顺序。 */
export function clusterByPreset(tasks: BatchTask[]): BatchTask[] {
  const groups = new Map<ComfyPreset, BatchTask[]>();
  for (const task of tasks) {
    const bucket = groups.get(task.preset) ?? [];
    bucket.push(task);
    groups.set(task.preset, bucket);
  }
  return [...groups.values()].flat();
}

function validateManifest(raw: unknown): BatchManifest {
  const list = Array.isArray(raw) ? raw : (raw as BatchManifest)?.tasks;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error('manifest 必须是任务数组或含 tasks 数组的对象，且不能为空');
  }
  const tasks: BatchTask[] = list.map((item, i) => {
    const t = item as BatchTask;
    if (!t || typeof t !== 'object') throw new Error(`tasks[${i}] 不是对象`);
    if (!VALID_PRESETS.has(t.preset)) {
      throw new Error(`tasks[${i}].preset 无效: ${t.preset}`);
    }
    if (!VALID_KINDS.has(t.kind)) {
      throw new Error(`tasks[${i}].kind 无效: ${t.kind}`);
    }
    if (!t.out || typeof t.out !== 'string') {
      throw new Error(`tasks[${i}].out 缺失或不是字符串`);
    }
    if (!t.prompt && !t.promptFile) {
      throw new Error(`tasks[${i}] 缺少 prompt 或 promptFile`);
    }
    if (IMAGE_EDIT_PRESETS.has(t.preset) && !t.input) {
      throw new Error(`tasks[${i}].preset=${t.preset} 必须提供 input`);
    }
    if (t.samPoints !== undefined && typeof t.samPoints !== 'string') {
      throw new Error(`tasks[${i}].samPoints 必须为坐标字符串`);
    }
    if (t.postprocess && !['none', 'ps2', 'ps2-crt'].includes(t.postprocess)) {
      throw new Error(`tasks[${i}].postprocess 无效: ${t.postprocess}`);
    }
    return t;
  });
  return { tasks };
}

interface BatchResult {
  ok: boolean;
  preset: ComfyPreset;
  out: string;
  seed: number;
  promptId: string;
  bytes: number;
  elapsedSec: number;
  error?: string;
}

async function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const argv = process.argv.slice(2);
  const manifestIdx = argv.indexOf('--manifest');
  if (manifestIdx < 0 || !argv[manifestIdx + 1]) {
    throw new Error('用法: pnpm gen:batch --manifest <path.json>');
  }
  const manifestPath = path.resolve(argv[manifestIdx + 1]);
  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as unknown;
  const manifest = validateManifest(raw);
  const ordered = clusterByPreset(manifest.tasks);

  const config = resolveComfyConfig(repoRoot);
  const server = await ensureComfyRunning(config, true);
  const startedAt = Date.now();

  const results: BatchResult[] = [];
  let lastPreset: ComfyPreset | undefined;
  let frees = 0;

  for (const task of ordered) {
    const taskStart = Date.now();
    if (lastPreset !== undefined && task.preset !== lastPreset) {
      await freeComfyMemory(config.url);
      frees++;
    }
    lastPreset = task.preset;

    try {
      const promptText = task.promptFile
        ? fs.readFileSync(path.resolve(task.promptFile), 'utf8').trim()
        : (task.prompt?.trim() ?? '');
      if (!promptText) throw new Error('提示词为空');

      let inputImageName: string | undefined;
      if (IMAGE_EDIT_PRESETS.has(task.preset)) {
        inputImageName = await uploadImage(config.url, path.resolve(task.input!));
      }

      const spec = getKindSpec(task.kind);
      const seed =
        typeof task.seed === 'number' && Number.isFinite(task.seed)
          ? Math.floor(task.seed)
          : crypto.randomInt(1, 2 ** 31 - 1);
      const ps2 = task.ps2 || task.postprocess === 'ps2' || task.postprocess === 'ps2-crt';
      const crt = task.postprocess === 'ps2-crt';

      const workflow = buildWorkflow({
        preset: task.preset,
        prompt: promptText,
        negativePrompt: task.negative,
        samPoints: task.samPoints,
        width: task.width ?? spec.genWidth,
        height: task.height ?? spec.genHeight,
        seed,
        steps: task.steps,
        cfg: task.cfg,
        inputImageName,
        lightning: !task.noLightning,
      });

      const fetched = await queueAndFetchImage(config.url, workflow, config.clientId, {
        timeoutMs: config.timeoutMs,
        pollIntervalMs: config.pollIntervalMs,
      });

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-batch-'));
      try {
        const rawPath = path.join(tmpDir, fetched.filename || 'raw.png');
        fs.writeFileSync(rawPath, fetched.buffer);
        const outPath = path.resolve(task.out);
        const finalInfo = normalizeGeneratedImage(rawPath, outPath, task.kind, { ps2, crt });
        results.push({
          ok: true,
          preset: task.preset,
          out: outPath,
          seed,
          promptId: fetched.promptId,
          bytes: finalInfo.bytes,
          elapsedSec: Math.round(((Date.now() - taskStart) / 1000) * 10) / 10,
        });
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    } catch (err) {
      results.push({
        ok: false,
        preset: task.preset,
        out: task.out,
        seed: 0,
        promptId: '',
        bytes: 0,
        elapsedSec: Math.round(((Date.now() - taskStart) / 1000) * 10) / 10,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    console.error(`[comfy-gen:batch] ${results[results.length - 1].ok ? 'OK' : 'FAIL'} ${task.preset} -> ${task.out}`);
  }

  console.log(
    JSON.stringify(
      {
        ok: results.every((r) => r.ok),
        total: results.length,
        succeeded: results.filter((r) => r.ok).length,
        failed: results.filter((r) => !r.ok).length,
        modelSwitches: frees,
        elapsedSec: Math.round(((Date.now() - startedAt) / 1000) * 10) / 10,
        device: server.device,
        results,
      },
      null,
      2,
    ),
  );
}

const isEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  main().catch((err) => {
    console.error(`[comfy-gen:batch] 错误: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
