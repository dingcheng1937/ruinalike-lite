import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  checkComfyHealth,
  queueAndFetchImage,
  resolveComfyConfig,
} from '../tools/comfy-gen/client.ts';
import { buildNormalizeFilter } from '../tools/comfy-gen/generate.ts';
import { buildWorkflow, getKindSpec, roundToMultiple } from '../tools/comfy-gen/workflows.ts';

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
