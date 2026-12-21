export type ComfyPreset = 'qwen' | 'qwen-edit' | 'flux-klein' | 'sdxl';
export type GenAssetKind = 'concept' | 'scene' | 'closeup' | 'puzzle' | 'portrait' | 'icon' | 'raw';

export interface WorkflowBuildOptions {
  preset: ComfyPreset;
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  seed: number;
  steps?: number;
  cfg?: number;
  inputImageName?: string;
  filenamePrefix?: string;
}

export interface KindSpec {
  width: number;
  height: number;
  genWidth: number;
  genHeight: number;
  format: 'jpeg' | 'webp' | 'png';
  maxBytes: number;
}

export interface ComfyNodeSpec {
  class_type: string;
  inputs: Record<string, unknown>;
}

export type ComfyWorkflow = Record<string, ComfyNodeSpec>;

export const DEFAULT_NEGATIVE_PROMPT =
  'watermark, signature, logo, blurry, lowres, jpeg artifacts, deformed hands, extra fingers, split screen, collage';

export function roundToMultiple(value: number, multiple = 16): number {
  const safe = Number.isFinite(value) ? Math.max(multiple, value) : multiple;
  return Math.max(multiple, Math.round(safe / multiple) * multiple);
}

export function getKindSpec(kind: GenAssetKind): KindSpec {
  switch (kind) {
    case 'concept':
      return {
        width: 1280,
        height: 720,
        genWidth: 1280,
        genHeight: 720,
        format: 'jpeg',
        maxBytes: 1500 * 1024,
      };
    case 'scene':
      return {
        width: 1280,
        height: 720,
        genWidth: 1280,
        genHeight: 720,
        format: 'jpeg',
        maxBytes: 512 * 1024,
      };
    case 'closeup':
    case 'puzzle':
      return {
        width: 960,
        height: 540,
        genWidth: 960,
        genHeight: 544,
        format: 'jpeg',
        maxBytes: 512 * 1024,
      };
    case 'portrait':
      return {
        width: 256,
        height: 256,
        genWidth: 1024,
        genHeight: 1024,
        format: 'webp',
        maxBytes: 256 * 1024,
      };
    case 'icon':
      return {
        width: 256,
        height: 256,
        genWidth: 1024,
        genHeight: 1024,
        format: 'webp',
        maxBytes: 128 * 1024,
      };
    case 'raw':
      return {
        width: 1280,
        height: 720,
        genWidth: 1280,
        genHeight: 720,
        format: 'png',
        maxBytes: Number.MAX_SAFE_INTEGER,
      };
  }
}

export function buildWorkflow(options: WorkflowBuildOptions): ComfyWorkflow {
  const { preset, prompt, negativePrompt, width, height, seed, steps, cfg, inputImageName, filenamePrefix } =
    options;

  switch (preset) {
    case 'qwen':
      return {
        '1': {
          class_type: 'UNETLoader',
          inputs: {
            unet_name: 'qwen_image_fp8_e4m3fn.safetensors',
            weight_dtype: 'default',
          },
        },
        '2': {
          class_type: 'ModelSamplingAuraFlow',
          inputs: { model: ['1', 0], shift: 3.1 },
        },
        '3': {
          class_type: 'CLIPLoader',
          inputs: {
            clip_name: 'qwen_2.5_vl_7b_fp8_scaled.safetensors',
            type: 'qwen_image',
            device: 'default',
          },
        },
        '4': {
          class_type: 'VAELoader',
          inputs: { vae_name: 'qwen_image_vae.safetensors' },
        },
        '5': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['3', 0], text: prompt },
        },
        '6': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['3', 0], text: negativePrompt ?? '' },
        },
        '7': {
          class_type: 'EmptySD3LatentImage',
          inputs: {
            width: roundToMultiple(width, 16),
            height: roundToMultiple(height, 16),
            batch_size: 1,
          },
        },
        '8': {
          class_type: 'KSampler',
          inputs: {
            model: ['2', 0],
            positive: ['5', 0],
            negative: ['6', 0],
            latent_image: ['7', 0],
            seed,
            steps: steps ?? 24,
            cfg: cfg ?? 4.0,
            sampler_name: 'euler',
            scheduler: 'simple',
            denoise: 1.0,
          },
        },
        '9': {
          class_type: 'VAEDecode',
          inputs: { samples: ['8', 0], vae: ['4', 0] },
        },
        '10': {
          class_type: 'SaveImage',
          inputs: { images: ['9', 0], filename_prefix: filenamePrefix ?? 'ruinalike_qwen' },
        },
      };

    case 'qwen-edit': {
      if (!inputImageName?.trim()) {
        throw new Error('preset "qwen-edit" 需要先上传参考图并传入 inputImageName（CLI 使用 --input <path>）');
      }
      return {
        '1': {
          class_type: 'UNETLoader',
          inputs: {
            unet_name: 'qwen_image_edit_2511_fp8mixed.safetensors',
            weight_dtype: 'default',
          },
        },
        '2': {
          class_type: 'ModelSamplingAuraFlow',
          inputs: { model: ['1', 0], shift: 3.0 },
        },
        '3': {
          class_type: 'CLIPLoader',
          inputs: {
            clip_name: 'qwen_2.5_vl_7b_fp8_scaled.safetensors',
            type: 'qwen_image',
            device: 'default',
          },
        },
        '4': {
          class_type: 'VAELoader',
          inputs: { vae_name: 'qwen_image_vae.safetensors' },
        },
        '5': {
          class_type: 'LoadImage',
          inputs: { image: inputImageName },
        },
        '6': {
          class_type: 'TextEncodeQwenImageEditPlus',
          inputs: { clip: ['3', 0], prompt, vae: ['4', 0], image1: ['5', 0] },
        },
        '7': {
          class_type: 'TextEncodeQwenImageEditPlus',
          inputs: {
            clip: ['3', 0],
            prompt: negativePrompt ?? '',
            vae: ['4', 0],
            image1: ['5', 0],
          },
        },
        '8': {
          class_type: 'EmptySD3LatentImage',
          inputs: {
            width: roundToMultiple(width, 16),
            height: roundToMultiple(height, 16),
            batch_size: 1,
          },
        },
        '9': {
          class_type: 'KSampler',
          inputs: {
            model: ['2', 0],
            positive: ['6', 0],
            negative: ['7', 0],
            latent_image: ['8', 0],
            seed,
            steps: steps ?? 24,
            cfg: cfg ?? 4.0,
            sampler_name: 'euler',
            scheduler: 'simple',
            denoise: 1.0,
          },
        },
        '10': {
          class_type: 'VAEDecode',
          inputs: { samples: ['9', 0], vae: ['4', 0] },
        },
        '11': {
          class_type: 'SaveImage',
          inputs: { images: ['10', 0], filename_prefix: filenamePrefix ?? 'ruinalike_qwen_edit' },
        },
      };
    }

    case 'flux-klein':
      return {
        '1': {
          class_type: 'UNETLoader',
          inputs: {
            unet_name: 'flux-2-klein-base-9b-fp8.safetensors',
            weight_dtype: 'default',
          },
        },
        '2': {
          class_type: 'CLIPLoader',
          inputs: {
            clip_name: 'qwen_3_8b_fp8mixed.safetensors',
            type: 'flux2',
            device: 'default',
          },
        },
        '3': {
          class_type: 'VAELoader',
          inputs: { vae_name: 'flux2-vae.safetensors' },
        },
        '4': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['2', 0], text: prompt },
        },
        '5': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['2', 0], text: negativePrompt ?? '' },
        },
        '6': {
          class_type: 'EmptyFlux2LatentImage',
          inputs: {
            width: roundToMultiple(width, 16),
            height: roundToMultiple(height, 16),
            batch_size: 1,
          },
        },
        '7': {
          class_type: 'KSampler',
          inputs: {
            model: ['1', 0],
            positive: ['4', 0],
            negative: ['5', 0],
            latent_image: ['6', 0],
            seed,
            steps: steps ?? 20,
            cfg: cfg ?? 4.0,
            sampler_name: 'euler',
            scheduler: 'simple',
            denoise: 1.0,
          },
        },
        '8': {
          class_type: 'VAEDecode',
          inputs: { samples: ['7', 0], vae: ['3', 0] },
        },
        '9': {
          class_type: 'SaveImage',
          inputs: { images: ['8', 0], filename_prefix: filenamePrefix ?? 'ruinalike_flux_klein' },
        },
      };

    case 'sdxl':
      return {
        '1': {
          class_type: 'CheckpointLoaderSimple',
          inputs: { ckpt_name: 'Nova 3DCG XL_Ill v8.0.safetensors' },
        },
        '2': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['1', 1], text: prompt },
        },
        '3': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['1', 1], text: negativePrompt ?? DEFAULT_NEGATIVE_PROMPT },
        },
        '4': {
          class_type: 'EmptyLatentImage',
          inputs: {
            width: roundToMultiple(width, 8),
            height: roundToMultiple(height, 8),
            batch_size: 1,
          },
        },
        '5': {
          class_type: 'KSampler',
          inputs: {
            model: ['1', 0],
            positive: ['2', 0],
            negative: ['3', 0],
            latent_image: ['4', 0],
            seed,
            steps: steps ?? 24,
            cfg: cfg ?? 6.0,
            sampler_name: 'dpmpp_2m',
            scheduler: 'karras',
            denoise: 1.0,
          },
        },
        '6': {
          class_type: 'VAEDecode',
          inputs: { samples: ['5', 0], vae: ['1', 2] },
        },
        '7': {
          class_type: 'SaveImage',
          inputs: { images: ['6', 0], filename_prefix: filenamePrefix ?? 'ruinalike_sdxl' },
        },
      };
  }
}
