import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface ComfyConfig {
  url: string;
  comfyRoot?: string;
  pythonPath?: string;
  clientId: string;
  timeoutMs: number;
  pollIntervalMs: number;
  launchArgs?: string[];
}

export interface ComfyHealthResult {
  ok: boolean;
  device?: string;
  vramTotalGb?: number;
  error?: string;
}

interface LocalComfyConfigFile {
  url?: string;
  comfyRoot?: string;
  pythonPath?: string;
  clientId?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  launchArgs?: string[];
}

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

export function resolveComfyConfig(
  repoRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): ComfyConfig {
  const localPath = path.join(repoRoot, '.comfy-gen.local.json');
  let local: LocalComfyConfigFile = {};
  if (fs.existsSync(localPath)) {
    const parsed = JSON.parse(fs.readFileSync(localPath, 'utf8')) as unknown;
    if (parsed && typeof parsed === 'object') {
      local = parsed as LocalComfyConfigFile;
    }
  }

  const url = normalizeBaseUrl(env.COMFYUI_URL || local.url || 'http://127.0.0.1:8188');
  const comfyRoot = env.COMFYUI_ROOT || local.comfyRoot || undefined;
  const pythonPath = env.COMFYUI_PYTHON || local.pythonPath || undefined;

  return {
    url,
    comfyRoot,
    pythonPath,
    clientId: local.clientId || 'ruinalike-comfy-gen',
    timeoutMs: local.timeoutMs ?? 300_000,
    pollIntervalMs: local.pollIntervalMs ?? 1500,
    launchArgs: Array.isArray(local.launchArgs) ? local.launchArgs : [],
  };
}

export async function checkComfyHealth(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ComfyHealthResult> {
  const base = normalizeBaseUrl(url);
  try {
    const res = await fetchImpl(`${base}/system_stats`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status} ${res.statusText}` };
    }
    const data = (await res.json()) as {
      devices?: Array<{ name?: string; vram_total?: number }>;
    };
    const dev = data.devices?.[0];
    return {
      ok: true,
      device: dev?.name,
      vramTotalGb:
        typeof dev?.vram_total === 'number'
          ? Math.round((dev.vram_total / 1024 ** 3) * 10) / 10
          : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function ensureComfyRunning(
  config: ComfyConfig,
  autoStart: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<{ started: boolean; device?: string; vramTotalGb?: number }> {
  const initial = await checkComfyHealth(config.url, fetchImpl);
  if (initial.ok) {
    return { started: false, device: initial.device, vramTotalGb: initial.vramTotalGb };
  }

  if (!autoStart) {
    throw new Error(
      `无法连接本地 ComfyUI (${config.url}): ${initial.error ?? '未响应'}。请先启动 ComfyUI 或追加 --auto-start 参数。`,
    );
  }

  if (!config.comfyRoot || !config.pythonPath) {
    throw new Error(
      '自动启动 ComfyUI 失败：请在 .comfy-gen.local.json 或环境变量 COMFYUI_ROOT / COMFYUI_PYTHON 中配置路径。',
    );
  }

  const mainPy = path.join(config.comfyRoot, 'main.py');
  if (!fs.existsSync(config.pythonPath)) {
    throw new Error(`未找到 ComfyUI Python 可执行文件: ${config.pythonPath}`);
  }
  if (!fs.existsSync(mainPy)) {
    throw new Error(`未找到 ComfyUI 入口文件: ${mainPy}`);
  }

  const parsedUrl = new URL(config.url);
  const host = parsedUrl.hostname || '127.0.0.1';
  const port = parsedUrl.port || '8188';

  const child = spawn(
    config.pythonPath,
    ['main.py', '--listen', host, '--port', port, ...(config.launchArgs ?? [])],
    {
      cwd: config.comfyRoot,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    },
  );
  child.unref();

  const deadline = Date.now() + 90_000;
  let lastError = '';
  while (Date.now() < deadline) {
    await sleep(1500);
    const health = await checkComfyHealth(config.url, fetchImpl);
    if (health.ok) {
      return { started: true, device: health.device, vramTotalGb: health.vramTotalGb };
    }
    lastError = health.error ?? '';
  }

  throw new Error(
    `已启动 ComfyUI 进程但 90s 内仍未就绪 (${config.url}): ${lastError || '超时'}`,
  );
}

export async function uploadImage(
  url: string,
  filePath: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const base = normalizeBaseUrl(url);
  const bytes = fs.readFileSync(filePath);
  const fileName = path.basename(filePath);
  const form = new FormData();
  form.append('image', new Blob([bytes]), fileName);
  form.append('overwrite', 'true');

  const res = await fetchImpl(`${base}/upload/image`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`上传参考图失败 (${res.status}): ${body || res.statusText}`);
  }
  const data = (await res.json()) as { name?: string };
  if (!data.name) {
    throw new Error('ComfyUI /upload/image 未返回文件名');
  }
  return data.name;
}

interface HistoryImageItem {
  filename: string;
  subfolder?: string;
  type?: string;
}

interface HistoryEntry {
  status?: {
    status_str?: string;
    messages?: Array<[string, Record<string, unknown>]>;
  };
  outputs?: Record<string, { images?: HistoryImageItem[] }>;
}

export async function freeComfyMemory(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const base = normalizeBaseUrl(url);
  await fetchImpl(`${base}/free`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ unload_models: true, free_memory: true }),
  }).catch(() => undefined);
}

export async function queueAndFetchImage(
  url: string,
  workflow: Record<string, unknown>,
  clientId: string,
  opts: {
    timeoutMs?: number;
    pollIntervalMs?: number;
    fetchImpl?: typeof fetch;
    retryOnHostbuf?: boolean;
  } = {},
): Promise<{ promptId: string; filename: string; buffer: Buffer }> {
  const base = normalizeBaseUrl(url);
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 300_000;
  const pollIntervalMs = opts.pollIntervalMs ?? 1500;
  const retryOnHostbuf = opts.retryOnHostbuf ?? true;

  const submitRes = await fetchImpl(`${base}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: clientId }),
  });

  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => '');
    throw new Error(`ComfyUI /prompt 提交失败 (${submitRes.status}): ${errText || submitRes.statusText}`);
  }

  const submitted = (await submitRes.json()) as { prompt_id?: string; error?: unknown };
  if (!submitted.prompt_id) {
    throw new Error(`ComfyUI /prompt 未返回 prompt_id: ${JSON.stringify(submitted)}`);
  }
  const promptId = submitted.prompt_id;

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(pollIntervalMs);
    const histRes = await fetchImpl(`${base}/history/${encodeURIComponent(promptId)}`);
    if (!histRes.ok) continue;
    const histJson = (await histRes.json()) as Record<string, HistoryEntry>;
    const entry = histJson[promptId];
    if (!entry) continue;

    if (entry.status?.status_str === 'error') {
      const errorMessages = (entry.status.messages ?? [])
        .filter(([kind]) => kind === 'execution_error')
        .map(([, payload]) => {
          const nodeType = typeof payload.node_type === 'string' ? payload.node_type : 'unknown';
          const exc = typeof payload.exception_message === 'string' ? payload.exception_message : JSON.stringify(payload);
          return `[${nodeType}] ${exc}`;
        });
      const joined = errorMessages.join(' | ') || JSON.stringify(entry.status);
      if (retryOnHostbuf && joined.includes('hostbuf_file_reader_read failed')) {
        await freeComfyMemory(base, fetchImpl);
        await sleep(1500);
        return queueAndFetchImage(base, workflow, clientId, {
          ...opts,
          retryOnHostbuf: false,
        });
      }
      throw new Error(`ComfyUI 执行失败 (${promptId}): ${joined}`);
    }

    const outputs = entry.outputs ?? {};
    for (const nodeOutput of Object.values(outputs)) {
      const firstImage = nodeOutput.images?.[0];
      if (!firstImage) continue;

      const params = new URLSearchParams({
        filename: firstImage.filename,
        subfolder: firstImage.subfolder ?? '',
        type: firstImage.type ?? 'output',
      });
      const viewRes = await fetchImpl(`${base}/view?${params.toString()}`);
      if (!viewRes.ok) {
        throw new Error(`下载生成结果失败 (${viewRes.status}): ${firstImage.filename}`);
      }
      const arr = await viewRes.arrayBuffer();
      return {
        promptId,
        filename: firstImage.filename,
        buffer: Buffer.from(arr),
      };
    }
  }

  throw new Error(`ComfyUI 任务超时 (${Math.round(timeoutMs / 1000)}s): ${promptId}`);
}
