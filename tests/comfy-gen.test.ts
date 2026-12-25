import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  checkComfyHealth,
  queueAndFetchImage,
  resolveComfyConfig,
} from '../tools/comfy-gen/client.ts';
import { buildNormalizeFilter, detectAlphaCrop, normalizeGeneratedImage } from '../tools/comfy-gen/generate.ts';
import { clusterByPreset, type BatchTask } from '../tools/comfy-gen/batch.ts';
import { buildWorkflow, getKindSpec, roundToMultiple } from '../tools/comfy-gen/workflows.ts';

test('clusterByPreset groups tasks by preset with stable intra-group order', () => {
  const mk = (preset: BatchTask['preset'], out: string): BatchTask => ({
    preset,
    kind: 'scene',
    prompt: 'x',
    out,
  });
  const tasks = [
    mk('qwen', 'a.jpg'),
    mk('krea-horror', 'b.jpg'),
    mk('qwen', 'c.jpg'),
    mk('flux-klein', 'd.jpg'),
    mk('krea-horror', 'e.jpg'),
  ];
  const clustered = clusterByPreset(tasks);
  assert.deepEqual(
    clustered.map((t) => t.out),
    ['a.jpg', 'c.jpg', 'b.jpg', 'e.jpg', 'd.jpg'],
  );
  assert.equal(clustered.length, tasks.length);
});

test('roundToMultiple and getKindSpec align with art-spec constraints', () => {
  assert.equal(roundToMultiple(540, 16), 544);
  assert.equal(roundToMultiple(1280, 16), 1280);
  assert.equal(roundToMultiple(4, 16), 16);

  assert.equal(getKindSpec('concept').width, 1280);
  assert.equal(getKindSpec('scene').maxBytes, 512 * 1024);
  assert.equal(getKindSpec('closeup').width, 960);
  assert.equal(getKindSpec('puzzle').height, 540);
  assert.equal(getKindSpec('portrait').format, 'webp');
  assert.equal(getKindSpec('icon').maxBytes, 128 * 1024);
  assert.equal(getKindSpec('sprite').format, 'webp');
  assert.equal(getKindSpec('sprite').width, 256);
  assert.equal(getKindSpec('raw').format, 'png');
});

test('buildNormalizeFilter supports standard and retro PS2 Bayer dither modes', () => {
  const std = buildNormalizeFilter(1280, 720, false);
  assert.equal(std.flag, '-vf');
  assert.match(std.filter, /scale=1280:720/);

  const ps2 = buildNormalizeFilter(1280, 720, true);
  assert.equal(ps2.flag, '-filter_complex');
  assert.match(ps2.filter, /palettegen=max_colors=96/);
  assert.match(ps2.filter, /paletteuse=dither=bayer:bayer_scale=3/);
  assert.match(ps2.filter, /flags=neighbor/);

  const crt = buildNormalizeFilter(1280, 720, true, true);
  assert.equal(crt.flag, '-filter_complex');
  assert.match(crt.filter, /palettegen=max_colors=96/);
  assert.match(crt.filter, /noise=alls=8/);
  assert.match(crt.filter, /rgbashift=rh=1:bh=-1/);
  assert.match(crt.filter, /vignette=PI\/5/);
});

test('buildWorkflow produces valid ComfyUI API graphs for all presets', () => {
  const zImg = buildWorkflow({
    preset: 'z-image-turbo',
    prompt: 'abandoned corridor',
    width: 1280,
    height: 720,
    seed: 101,
  });
  assert.equal(zImg['1'].inputs.unet_name, 'z_image_turbo_bf16.safetensors');
  assert.equal(zImg['3'].inputs.type, 'lumina2');
  assert.equal(zImg['6'].class_type, 'ConditioningZeroOut');
  assert.equal(zImg['8'].inputs.sampler_name, 'res_multistep');
  assert.equal(zImg['8'].inputs.steps, 8);

  const kreaHorror = buildWorkflow({
    preset: 'krea-horror',
    prompt: 'dark hallway',
    width: 1280,
    height: 720,
    seed: 102,
  });
  assert.equal(kreaHorror['1'].inputs.unet_name, 'Moody-Krea-Mix-v6_00001__clean_fp8.safetensors');
  assert.equal(kreaHorror['2'].class_type, 'LoraLoaderModelOnly');
  assert.equal(kreaHorror['3'].class_type, 'LoraLoaderModelOnly');
  assert.equal(kreaHorror['12'].inputs.lora_name, 'Krea_2_zidiusArt_Melancholy_v2.safetensors');
  assert.equal(kreaHorror['13'].inputs.lora_name, 'Purple_Grainy_Kr2_AM.safetensors');
  assert.equal(kreaHorror['9'].inputs.steps, 14);
  assert.equal(kreaHorror['9'].inputs.cfg, 1.6);
  assert.equal(kreaHorror['4'].inputs.type, 'krea2');

  const kreaTurbo = buildWorkflow({
    preset: 'krea-turbo',
    prompt: 'dark hallway',
    width: 1280,
    height: 720,
    seed: 103,
  });
  assert.equal(kreaTurbo['1'].inputs.unet_name, 'krea2_turbo_fp8_scaled.safetensors');
  assert.equal(kreaTurbo['2'], undefined);

  assert.throws(
    () =>
      buildWorkflow({
        preset: 'flux-kontext',
        prompt: 'restyle to PS2',
        width: 1280,
        height: 720,
        seed: 104,
      }),
    /inputImageName/,
  );

  const kontext = buildWorkflow({
    preset: 'flux-kontext',
    prompt: 'restyle to PS2',
    width: 1280,
    height: 720,
    seed: 104,
    inputImageName: 'frame.png',
  });
  assert.equal(kontext['1'].inputs.unet_name, 'Flux\\Kontext\\flux1-dev-kontext_fp8_scaled.safetensors');
  assert.equal(kontext['5'].class_type, 'FluxKontextImageScale');
  assert.equal(kontext['8'].class_type, 'ReferenceLatent');
  assert.equal(kontext['9'].class_type, 'FluxGuidance');

  const qwen = buildWorkflow({
    preset: 'qwen',
    prompt: 'dark corridor',
    width: 1280,
    height: 720,
    seed: 42,
  });
  assert.equal(qwen['1'].class_type, 'UNETLoader');
  assert.equal(qwen['1'].inputs.unet_name, 'qwen_image_fp8_e4m3fn.safetensors');
  assert.equal(qwen['2'].class_type, 'ModelSamplingAuraFlow');
  assert.equal(qwen['3'].inputs.type, 'qwen_image');
  assert.equal(qwen['7'].class_type, 'EmptySD3LatentImage');
  assert.equal(qwen['10'].class_type, 'SaveImage');
  assert.equal(qwen['11'].class_type, 'LoraLoaderModelOnly');
  assert.equal(qwen['11'].inputs.lora_name, 'Qwen-Image-Lightning-8steps-V2.0.safetensors');
  assert.equal(qwen['6'].class_type, 'ConditioningZeroOut');
  assert.equal(qwen['8'].inputs.steps, 8);
  assert.equal(qwen['8'].inputs.cfg, 1.0);

  const qwenNoLightning = buildWorkflow({
    preset: 'qwen',
    prompt: 'dark corridor',
    width: 1280,
    height: 720,
    seed: 42,
    lightning: false,
  });
  assert.equal(qwenNoLightning['11'], undefined);
  assert.equal(qwenNoLightning['6'].class_type, 'CLIPTextEncode');
  assert.equal(qwenNoLightning['8'].inputs.steps, 24);

  assert.throws(
    () =>
      buildWorkflow({
        preset: 'qwen-edit',
        prompt: 'change lighting',
        width: 1280,
        height: 720,
        seed: 7,
      }),
    /inputImageName/,
  );

  const edit = buildWorkflow({
    preset: 'qwen-edit',
    prompt: 'change lighting',
    width: 1280,
    height: 720,
    seed: 7,
    inputImageName: 'ref.png',
  });
  assert.equal(edit['5'].class_type, 'LoadImage');
  assert.equal(edit['5'].inputs.image, 'ref.png');
  assert.equal(edit['6'].class_type, 'TextEncodeQwenImageEditPlus');
  assert.equal(edit['12'].class_type, 'LoraLoaderModelOnly');
  assert.equal(edit['12'].inputs.lora_name, 'Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors');
  assert.equal(edit['7'].class_type, 'ConditioningZeroOut');
  assert.equal(edit['9'].inputs.steps, 4);
  assert.equal(edit['9'].inputs.cfg, 1.0);

  const flux = buildWorkflow({
    preset: 'flux-klein',
    prompt: 'gritty hallway',
    width: 1280,
    height: 720,
    seed: 9,
  });
  assert.equal(flux['1'].inputs.unet_name, 'flux-2-klein-base-9b-fp8.safetensors');
  assert.equal(flux['2'].inputs.type, 'flux2');
  assert.equal(flux['6'].class_type, 'EmptyFlux2LatentImage');
  assert.equal(flux['3'].inputs.vae_name, 'full_encoder_small_decoder.safetensors');
  assert.equal(flux['7'].class_type, 'CFGGuider');
  assert.equal(flux['9'].class_type, 'Flux2Scheduler');
  assert.equal(flux['11'].class_type, 'SamplerCustomAdvanced');

  const sdxl = buildWorkflow({
    preset: 'sdxl',
    prompt: 'corridor',
    width: 1024,
    height: 1024,
    seed: 1,
  });
  assert.equal(sdxl['1'].class_type, 'CheckpointLoaderSimple');
  assert.equal(sdxl['5'].inputs.sampler_name, 'dpmpp_2m');

  const assetSam = buildWorkflow({
    preset: 'asset-sam',
    prompt: 'single item, neutral gray background',
    width: 1024,
    height: 1024,
    seed: 3,
  });
  assert.equal(assetSam['13'].class_type, 'DownloadAndLoadSAM2Model');
  assert.equal(assetSam['14'].class_type, 'Sam2AutoSegmentation');
  assert.equal(assetSam['15'].class_type, 'SaveImageWithAlpha');
  assert.equal((assetSam['15'].inputs.mask as string[])[0], '14');

  const hq = buildWorkflow({
    preset: 'hq-flux2dev-turbo',
    prompt: 'cinematic dark hallway',
    width: 1280,
    height: 720,
    seed: 5,
  });
  assert.equal(hq['1'].inputs.unet_name, 'flux2_dev_fp8mixed.safetensors');
  assert.equal(hq['2'].inputs.lora_name, 'Flux_2-Turbo-LoRA_comfyui.safetensors');
  assert.equal(hq['3'].inputs.clip_name, 'mistral_3_small_flux2_fp4_mixed.safetensors');
  assert.equal(hq['6'].class_type, 'FluxGuidance');
  assert.equal(hq['7'].class_type, 'BasicGuider');
  assert.equal(hq['9'].inputs.steps, 8);
  assert.equal(hq['12'].class_type, 'SamplerCustomAdvanced');
});

test('guided asset-sam preserves foreground samples and uses the alpha convention of SaveImageWithAlpha', () => {
  const options = { preset: 'asset-sam', prompt: 'axe', seed: 42, width: 608, height: 1152 } as const;
  const graph = buildWorkflow({ ...options, samPoints: '109,143;317,1068' });
  assert.equal(graph['13'].inputs.segmentor, 'single_image');
  assert.equal(graph['14'].class_type, 'Sam2Segmentation');
  assert.deepEqual(JSON.parse(String(graph['14'].inputs.coordinates_positive)), [
    { x: 109, y: 143 }, { x: 317, y: 1068 },
  ]);
  assert.equal(graph['16'].class_type, 'InvertMask');
  assert.deepEqual(graph['16'].inputs.mask, ['14', 0]);
  assert.deepEqual(graph['15'].inputs.mask, ['16', 0]);
  for (const samPoints of ['608,0', '0,1152', '-1,2', '1,2;', '']) {
    assert.throws(() => buildWorkflow({ ...options, samPoints }), /sam-points/);
  }
  assert.throws(() => buildWorkflow({ ...options, preset: 'qwen', samPoints: '1,2' }), /sam-points/);
});

test('resolveComfyConfig prioritizes env vars over local json and defaults', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-comfy-cfg-'));
  try {
    const def = resolveComfyConfig(tmpDir, {});
    assert.equal(def.url, 'http://127.0.0.1:8188');

    fs.writeFileSync(
      path.join(tmpDir, '.comfy-gen.local.json'),
      JSON.stringify({
        url: 'http://127.0.0.1:9000/',
        comfyRoot: 'D:\\Local\\ComfyUI',
        pythonPath: 'D:\\Local\\python.exe',
      }),
    );

    const fromFile = resolveComfyConfig(tmpDir, {});
    assert.equal(fromFile.url, 'http://127.0.0.1:9000');
    assert.equal(fromFile.comfyRoot, 'D:\\Local\\ComfyUI');

    const fromEnv = resolveComfyConfig(tmpDir, {
      COMFYUI_URL: 'http://127.0.0.1:9111/',
      COMFYUI_ROOT: 'E:\\Override\\ComfyUI',
    });
    assert.equal(fromEnv.url, 'http://127.0.0.1:9111');
    assert.equal(fromEnv.comfyRoot, 'E:\\Override\\ComfyUI');
    assert.equal(fromEnv.pythonPath, 'D:\\Local\\python.exe');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('checkComfyHealth and queueAndFetchImage handle success and error responses', async () => {
  const healthOk = await checkComfyHealth('http://127.0.0.1:8188', async () => {
    return new Response(
      JSON.stringify({ devices: [{ name: 'RTX 4090', vram_total: 24 * 1024 ** 3 }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });
  assert.equal(healthOk.ok, true);
  assert.equal(healthOk.device, 'RTX 4090');
  assert.equal(healthOk.vramTotalGb, 24);

  const pngBytes = Buffer.from([137, 80, 78, 71]);
  const calls: string[] = [];
  const res = await queueAndFetchImage(
    'http://127.0.0.1:8188',
    { '1': { class_type: 'SaveImage', inputs: {} } },
    'test-client',
    {
      pollIntervalMs: 5,
      timeoutMs: 2000,
      fetchImpl: async (input) => {
        const u = String(input);
        calls.push(u);
        if (u.endsWith('/prompt')) {
          return new Response(JSON.stringify({ prompt_id: 'p-123' }), { status: 200 });
        }
        if (u.includes('/history/p-123')) {
          return new Response(
            JSON.stringify({
              'p-123': {
                outputs: {
                  '10': { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] },
                },
              },
            }),
            { status: 200 },
          );
        }
        if (u.includes('/view?')) {
          return new Response(pngBytes, { status: 200 });
        }
        throw new Error(`Unexpected URL: ${u}`);
      },
    },
  );
  assert.equal(res.promptId, 'p-123');
  assert.equal(res.filename, 'out.png');
  assert.deepEqual(res.buffer, pngBytes);
  assert.equal(calls.length, 3);

  await assert.rejects(
    () =>
      queueAndFetchImage('http://127.0.0.1:8188', {}, 'test-client', {
        pollIntervalMs: 5,
        timeoutMs: 2000,
        fetchImpl: async (input) => {
          const u = String(input);
          if (u.endsWith('/prompt')) {
            return new Response(JSON.stringify({ prompt_id: 'p-err' }), { status: 200 });
          }
          return new Response(
            JSON.stringify({
              'p-err': {
                status: {
                  status_str: 'error',
                  messages: [
                    [
                      'execution_error',
                      { node_type: 'UNETLoader', exception_message: 'missing weight' },
                    ],
                  ],
                },
              },
            }),
            { status: 200 },
          );
        },
      }),
    /UNETLoader.*missing weight/,
  );
});

test('queueAndFetchImage recovers from hostbuf_file_reader_read failed via /free + one retry', async () => {
  const pngBytes = Buffer.from([137, 80, 78, 71]);
  const calls: string[] = [];
  let promptCount = 0;

  const res = await queueAndFetchImage(
    'http://127.0.0.1:8188',
    { '1': { class_type: 'SaveImage', inputs: {} } },
    'test-client',
    {
      pollIntervalMs: 5,
      timeoutMs: 4000,
      fetchImpl: async (input) => {
        const u = String(input);
        calls.push(u);
        if (u.endsWith('/prompt')) {
          promptCount++;
          return new Response(JSON.stringify({ prompt_id: `p-${promptCount}` }), { status: 200 });
        }
        if (u.endsWith('/free')) {
          return new Response(JSON.stringify({}), { status: 200 });
        }
        if (u.includes('/history/p-1')) {
          return new Response(
            JSON.stringify({
              'p-1': {
                status: {
                  status_str: 'error',
                  messages: [
                    [
                      'execution_error',
                      { node_type: 'UNETLoader', exception_message: 'hostbuf_file_reader_read failed' },
                    ],
                  ],
                },
              },
            }),
            { status: 200 },
          );
        }
        if (u.includes('/history/p-2')) {
          return new Response(
            JSON.stringify({
              'p-2': {
                outputs: {
                  '10': { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] },
                },
              },
            }),
            { status: 200 },
          );
        }
        if (u.includes('/view?')) {
          return new Response(pngBytes, { status: 200 });
        }
        throw new Error(`Unexpected URL: ${u}`);
      },
    },
  );

  assert.equal(res.promptId, 'p-2');
  assert.deepEqual(res.buffer, pngBytes);
  assert.equal(promptCount, 2, '应提交两次 /prompt（首次失败 + 一次重试）');
  assert.ok(calls.some((u) => u.endsWith('/free')), '失败后应调用 /free');
});

test('detectAlphaCrop trims transparent borders and returns undefined on invalid input', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-alpha-crop-'));
  try {
    assert.equal(detectAlphaCrop(path.join(tmpDir, 'missing.png')), undefined);

    const opaque = path.join(tmpDir, 'opaque.png');
    const mk = spawnSync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=red@1:s=40x40,format=rgba,pad=64:64:8:8:color=black@0',
      '-frames:v', '1', opaque,
    ]);
    assert.equal(mk.status, 0, 'ffmpeg 应能生成 RGBA 测试图');
    const raw = path.join(tmpDir, 'raw.png');
    assert.deepEqual(normalizeGeneratedImage(opaque, raw, 'raw'), {
      bytes: fs.statSync(opaque).size, width: 64, height: 64,
    });
    assert.deepEqual(fs.readFileSync(raw), fs.readFileSync(opaque));
    const crop = detectAlphaCrop(opaque);
    assert.ok(crop, '应检测到非透明区域');
    const m = /^(\d+):(\d+):(\d+):(\d+)$/.exec(crop!);
    assert.ok(m, `crop 格式应为 w:h:x:y，实际 ${crop}`);
    const [w, h, x, y] = [Number(m![1]), Number(m![2]), Number(m![3]), Number(m![4])];
    assert.ok(w <= 40 && h <= 40 && w >= 16 && h >= 16, `宽高应裁到内容附近: ${crop}`);
    assert.ok(x >= 8 && y >= 8, `偏移应不小于留边: ${crop}`);

    const empty = path.join(tmpDir, 'empty.png');
    const mkEmpty = spawnSync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=black@0.0:s=64x64,format=rgba',
      '-frames:v', '1', empty,
    ]);
    assert.equal(mkEmpty.status, 0);
    assert.equal(detectAlphaCrop(empty), undefined, '全透明图应返回 undefined');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
