export type ComfyPreset =
  | 'z-image-turbo'
  | 'krea-horror'
  | 'krea-turbo'
  | 'flux-kontext'
  | 'qwen'
  | 'qwen-edit'
  | 'flux-klein'
  | 'sdxl'
  | 'asset-sam'
  | 'hq-flux2dev-turbo';

export type GenAssetKind =
  | 'concept'
  | 'scene'
  | 'closeup'
  | 'puzzle'
  | 'portrait'
  | 'icon'
  | 'sprite'
  | 'raw';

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
  lightning?: boolean;
  /** Positive foreground samples in generated image pixels, e.g. "120,80;140,230". */
  samPoints?: string;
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
    case 'sprite':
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
  const {
    preset,
    prompt,
    negativePrompt,
    width,
    height,
    seed,
    steps,
    cfg,
    inputImageName,
    filenamePrefix,
    lightning = true,
  } = options;

  const w16 = roundToMultiple(width, 16);
  const h16 = roundToMultiple(height, 16);
  const points = options.samPoints?.split(';').map((pair) => {
    const [x, y] = pair.split(',').map(Number);
    if (preset !== 'asset-sam' || !/^\d+,\d+$/.test(pair) || x >= w16 || y >= h16) {
      throw new Error('--sam-points 仅用于 asset-sam，请提供图内前景像素坐标，如 "120,80;140,230"');
    }
    return { x, y };
  });

  switch (preset) {
    case 'z-image-turbo':
      return {
        '1': {
          class_type: 'UNETLoader',
          inputs: {
            unet_name: 'z_image_turbo_bf16.safetensors',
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
            clip_name: 'qwen_3_4b.safetensors',
            type: 'lumina2',
            device: 'default',
          },
        },
        '4': {
          class_type: 'VAELoader',
          inputs: { vae_name: 'ae.safetensors' },
        },
        '5': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['3', 0], text: prompt },
        },
        '6': {
          class_type: 'ConditioningZeroOut',
          inputs: { conditioning: ['5', 0] },
        },
        '7': {
          class_type: 'EmptySD3LatentImage',
          inputs: { width: w16, height: h16, batch_size: 1 },
        },
        '8': {
          class_type: 'KSampler',
          inputs: {
            model: ['2', 0],
            positive: ['5', 0],
            negative: ['6', 0],
            latent_image: ['7', 0],
            seed,
            steps: steps ?? 8,
            cfg: cfg ?? 1.0,
            sampler_name: 'res_multistep',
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
          inputs: { images: ['9', 0], filename_prefix: filenamePrefix ?? 'ruinalike_z_image' },
        },
      };

    case 'krea-horror':
      return {
        '1': {
          class_type: 'UNETLoader',
          inputs: {
            unet_name: 'Moody-Krea-Mix-v6_00001__clean_fp8.safetensors',
            weight_dtype: 'default',
          },
        },
        '2': {
          class_type: 'LoraLoaderModelOnly',
          inputs: {
            model: ['1', 0],
            lora_name: 'realism_engine_krea2_v3.1.safetensors',
            strength_model: 0.6,
          },
        },
        '3': {
          class_type: 'LoraLoaderModelOnly',
          inputs: {
            model: ['2', 0],
            lora_name: 'AfterveilWornMemoryStylev1.0Krea.safetensors',
            strength_model: 0.4,
          },
        },
        '4': {
          class_type: 'CLIPLoader',
          inputs: {
            clip_name: 'qwen3vl_4b_fp8_scaled.safetensors',
            type: 'krea2',
            device: 'default',
          },
        },
        '5': {
          class_type: 'VAELoader',
          inputs: { vae_name: 'qwen_image_vae.safetensors' },
        },
        '6': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['4', 0], text: prompt },
        },
        '7': {
          class_type: 'ConditioningZeroOut',
          inputs: { conditioning: ['6', 0] },
        },
        '8': {
          class_type: 'EmptySD3LatentImage',
          inputs: { width: w16, height: h16, batch_size: 1 },
        },
        '9': {
          class_type: 'KSampler',
          inputs: {
            model: ['13', 0],
            positive: ['6', 0],
            negative: ['7', 0],
            latent_image: ['8', 0],
            seed,
            steps: steps ?? 14,
            cfg: cfg ?? 1.6,
            sampler_name: 'euler',
            scheduler: 'simple',
            denoise: 1.0,
          },
        },
        '10': {
          class_type: 'VAEDecode',
          inputs: { samples: ['9', 0], vae: ['5', 0] },
        },
        '11': {
          class_type: 'SaveImage',
          inputs: { images: ['10', 0], filename_prefix: filenamePrefix ?? 'ruinalike_krea_horror' },
        },
        '12': {
          class_type: 'LoraLoaderModelOnly',
          inputs: {
            model: ['3', 0],
            lora_name: 'Krea_2_zidiusArt_Melancholy_v2.safetensors',
            strength_model: 0.5,
          },
        },
        '13': {
          class_type: 'LoraLoaderModelOnly',
          inputs: {
            model: ['12', 0],
            lora_name: 'Purple_Grainy_Kr2_AM.safetensors',
            strength_model: 0.5,
          },
        },
      };

    case 'krea-turbo':
      return {
        '1': {
          class_type: 'UNETLoader',
          inputs: {
            unet_name: 'krea2_turbo_fp8_scaled.safetensors',
            weight_dtype: 'default',
          },
        },
        '4': {
          class_type: 'CLIPLoader',
          inputs: {
            clip_name: 'qwen3vl_4b_fp8_scaled.safetensors',
            type: 'krea2',
            device: 'default',
          },
        },
        '5': {
          class_type: 'VAELoader',
          inputs: { vae_name: 'qwen_image_vae.safetensors' },
        },
        '6': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['4', 0], text: prompt },
        },
        '7': {
          class_type: 'ConditioningZeroOut',
          inputs: { conditioning: ['6', 0] },
        },
        '8': {
          class_type: 'EmptySD3LatentImage',
          inputs: { width: w16, height: h16, batch_size: 1 },
        },
        '9': {
          class_type: 'KSampler',
          inputs: {
            model: ['1', 0],
            positive: ['6', 0],
            negative: ['7', 0],
            latent_image: ['8', 0],
            seed,
            steps: steps ?? 8,
            cfg: cfg ?? 1.0,
            sampler_name: 'euler',
            scheduler: 'simple',
            denoise: 1.0,
          },
        },
        '10': {
          class_type: 'VAEDecode',
          inputs: { samples: ['9', 0], vae: ['5', 0] },
        },
        '11': {
          class_type: 'SaveImage',
          inputs: { images: ['10', 0], filename_prefix: filenamePrefix ?? 'ruinalike_krea_turbo' },
        },
      };

    case 'flux-kontext': {
      if (!inputImageName?.trim()) {
        throw new Error(
          'preset "flux-kontext" 需要先上传参考图并传入 inputImageName（CLI 使用 --input <path>）',
        );
      }
      return {
        '1': {
          class_type: 'UNETLoader',
          inputs: {
            unet_name: 'Flux\\Kontext\\flux1-dev-kontext_fp8_scaled.safetensors',
            weight_dtype: 'default',
          },
        },
        '2': {
          class_type: 'DualCLIPLoader',
          inputs: {
            clip_name1: 'Flux\\clip_l.safetensors',
            clip_name2: 'Flux\\t5xxl_fp8_e4m3fn.safetensors',
            type: 'flux',
            device: 'default',
          },
        },
        '3': {
          class_type: 'VAELoader',
          inputs: { vae_name: 'ae.safetensors' },
        },
        '4': {
          class_type: 'LoadImage',
          inputs: { image: inputImageName },
        },
        '5': {
          class_type: 'FluxKontextImageScale',
          inputs: { image: ['4', 0] },
        },
        '6': {
          class_type: 'VAEEncode',
          inputs: { pixels: ['5', 0], vae: ['3', 0] },
        },
        '7': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['2', 0], text: prompt },
        },
        '8': {
          class_type: 'ReferenceLatent',
          inputs: { conditioning: ['7', 0], latent: ['6', 0] },
        },
        '9': {
          class_type: 'FluxGuidance',
          inputs: { conditioning: ['8', 0], guidance: cfg ?? 2.5 },
        },
        '10': {
          class_type: 'ConditioningZeroOut',
          inputs: { conditioning: ['7', 0] },
        },
        '11': {
          class_type: 'KSampler',
          inputs: {
            model: ['1', 0],
            positive: ['9', 0],
            negative: ['10', 0],
            latent_image: ['6', 0],
            seed,
            steps: steps ?? 20,
            cfg: 1.0,
            sampler_name: 'euler',
            scheduler: 'simple',
            denoise: 1.0,
          },
        },
        '12': {
          class_type: 'VAEDecode',
          inputs: { samples: ['11', 0], vae: ['3', 0] },
        },
        '13': {
          class_type: 'SaveImage',
          inputs: { images: ['12', 0], filename_prefix: filenamePrefix ?? 'ruinalike_kontext' },
        },
      };
    }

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
          inputs: { model: lightning ? ['11', 0] : ['1', 0], shift: 3.1 },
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
        '6': lightning
          ? { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['5', 0] } }
          : { class_type: 'CLIPTextEncode', inputs: { clip: ['3', 0], text: negativePrompt ?? '' } },
        '7': {
          class_type: 'EmptySD3LatentImage',
          inputs: { width: w16, height: h16, batch_size: 1 },
        },
        '8': {
          class_type: 'KSampler',
          inputs: {
            model: ['2', 0],
            positive: ['5', 0],
            negative: ['6', 0],
            latent_image: ['7', 0],
            seed,
            steps: steps ?? (lightning ? 8 : 24),
            cfg: cfg ?? (lightning ? 1.0 : 4.0),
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
        ...(lightning
          ? {
              '11': {
                class_type: 'LoraLoaderModelOnly',
                inputs: {
                  model: ['1', 0],
                  lora_name: 'Qwen-Image-Lightning-8steps-V2.0.safetensors',
                  strength_model: 1.0,
                },
              },
            }
          : {}),
      };

    case 'qwen-edit': {
      if (!inputImageName?.trim()) {
        throw new Error(
          'preset "qwen-edit" 需要先上传参考图并传入 inputImageName（CLI 使用 --input <path>）',
        );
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
          inputs: { model: lightning ? ['12', 0] : ['1', 0], shift: 3.0 },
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
        '7': lightning
          ? { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['6', 0] } }
          : {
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
          inputs: { width: w16, height: h16, batch_size: 1 },
        },
        '9': {
          class_type: 'KSampler',
          inputs: {
            model: ['2', 0],
            positive: ['6', 0],
            negative: ['7', 0],
            latent_image: ['8', 0],
            seed,
            steps: steps ?? (lightning ? 4 : 24),
            cfg: cfg ?? (lightning ? 1.0 : 4.0),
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
        ...(lightning
          ? {
              '12': {
                class_type: 'LoraLoaderModelOnly',
                inputs: {
                  model: ['1', 0],
                  lora_name: 'Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors',
                  strength_model: 1.0,
                },
              },
            }
          : {}),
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
          inputs: { vae_name: 'full_encoder_small_decoder.safetensors' },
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
          inputs: { width: w16, height: h16, batch_size: 1 },
        },
        '7': {
          class_type: 'CFGGuider',
          inputs: {
            model: ['1', 0],
            positive: ['4', 0],
            negative: ['5', 0],
            cfg: cfg ?? 5.0,
          },
        },
        '8': {
          class_type: 'KSamplerSelect',
          inputs: { sampler_name: 'euler' },
        },
        '9': {
          class_type: 'Flux2Scheduler',
          inputs: { steps: steps ?? 20, width: w16, height: h16 },
        },
        '10': {
          class_type: 'RandomNoise',
          inputs: { noise_seed: seed },
        },
        '11': {
          class_type: 'SamplerCustomAdvanced',
          inputs: {
            noise: ['10', 0],
            guider: ['7', 0],
            sampler: ['8', 0],
            sigmas: ['9', 0],
            latent_image: ['6', 0],
          },
        },
        '12': {
          class_type: 'VAEDecode',
          inputs: { samples: ['11', 0], vae: ['3', 0] },
        },
        '13': {
          class_type: 'SaveImage',
          inputs: { images: ['12', 0], filename_prefix: filenamePrefix ?? 'ruinalike_flux_klein' },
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

    case 'asset-sam':
      // 生成道具/敌人关键姿态（提示词指定中性纯色背景），末端接 SAM2 自动分割，
      // 输出带真实 Alpha 的 PNG；后处理阶段再裁白边、压成 256×256 WebP。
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
          inputs: { vae_name: 'full_encoder_small_decoder.safetensors' },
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
          inputs: { width: w16, height: h16, batch_size: 1 },
        },
        '7': {
          class_type: 'CFGGuider',
          inputs: {
            model: ['1', 0],
            positive: ['4', 0],
            negative: ['5', 0],
            cfg: cfg ?? 5.0,
          },
        },
        '8': {
          class_type: 'KSamplerSelect',
          inputs: { sampler_name: 'euler' },
        },
        '9': {
          class_type: 'Flux2Scheduler',
          inputs: { steps: steps ?? 20, width: w16, height: h16 },
        },
        '10': {
          class_type: 'RandomNoise',
          inputs: { noise_seed: seed },
        },
        '11': {
          class_type: 'SamplerCustomAdvanced',
          inputs: {
            noise: ['10', 0],
            guider: ['7', 0],
            sampler: ['8', 0],
            sigmas: ['9', 0],
            latent_image: ['6', 0],
          },
        },
        '12': {
          class_type: 'VAEDecode',
          inputs: { samples: ['11', 0], vae: ['3', 0] },
        },
        '13': {
          class_type: 'DownloadAndLoadSAM2Model',
          inputs: {
            model: 'sam2_hiera_base_plus.safetensors',
            segmentor: points ? 'single_image' : 'automaskgenerator',
            device: 'cuda',
            precision: 'fp16',
          },
        },
        '14': points ? {
          class_type: 'Sam2Segmentation',
          inputs: {
            sam2_model: ['13', 0],
            image: ['12', 0],
            coordinates_positive: JSON.stringify(points),
            keep_model_loaded: false,
          },
        } : {
          class_type: 'Sam2AutoSegmentation',
          inputs: {
            sam2_model: ['13', 0],
            image: ['12', 0],
            points_per_side: 32,
            points_per_batch: 64,
            pred_iou_thresh: 0.8,
            stability_score_thresh: 0.95,
            stability_score_offset: 1.0,
            mask_threshold: 0.0,
            crop_n_layers: 0,
            box_nms_thresh: 0.7,
            crop_nms_thresh: 0.7,
            crop_overlap_ratio: 0.34,
            crop_n_points_downscale_factor: 1,
            min_mask_region_area: 0,
            use_m2m: false,
            keep_model_loaded: false,
          },
        },
        // SaveImageWithAlpha interprets 1 as transparent. Guided SAM returns 1 on the subject.
        ...(points ? { '16': { class_type: 'InvertMask', inputs: { mask: ['14', 0] } } } : {}),
        '15': {
          class_type: 'SaveImageWithAlpha',
          inputs: {
            images: ['12', 0],
            mask: [points ? '16' : '14', 0],
            filename_prefix: filenamePrefix ?? 'ruinalike_asset_sam',
          },
        },
      };

    case 'hq-flux2dev-turbo':
      // 高写实主视觉：Turbo LoRA 8 步，FluxGuidance 单引导，不接负提示词、不用双 CFG。
      // 文本编码器用 fp4_mixed（12GB）替代 33GB bf16，避免 64GB 内存换页。
      return {
        '1': {
          class_type: 'UNETLoader',
          inputs: {
            unet_name: 'flux2_dev_fp8mixed.safetensors',
            weight_dtype: 'default',
          },
        },
        '2': {
          class_type: 'LoraLoaderModelOnly',
          inputs: {
            model: ['1', 0],
            lora_name: 'Flux_2-Turbo-LoRA_comfyui.safetensors',
            strength_model: 1.0,
          },
        },
        '3': {
          class_type: 'CLIPLoader',
          inputs: {
            clip_name: 'mistral_3_small_flux2_fp4_mixed.safetensors',
            type: 'flux2',
            device: 'default',
          },
        },
        '4': {
          class_type: 'VAELoader',
          inputs: { vae_name: 'flux2-vae.safetensors' },
        },
        '5': {
          class_type: 'CLIPTextEncode',
          inputs: { clip: ['3', 0], text: prompt },
        },
        '6': {
          class_type: 'FluxGuidance',
          inputs: { conditioning: ['5', 0], guidance: cfg ?? 3.8 },
        },
        '7': {
          class_type: 'BasicGuider',
          inputs: { model: ['2', 0], conditioning: ['6', 0] },
        },
        '8': {
          class_type: 'KSamplerSelect',
          inputs: { sampler_name: 'euler' },
        },
        '9': {
          class_type: 'Flux2Scheduler',
          inputs: { steps: steps ?? 8, width: w16, height: h16 },
        },
        '10': {
          class_type: 'RandomNoise',
          inputs: { noise_seed: seed },
        },
        '11': {
          class_type: 'EmptyFlux2LatentImage',
          inputs: { width: w16, height: h16, batch_size: 1 },
        },
        '12': {
          class_type: 'SamplerCustomAdvanced',
          inputs: {
            noise: ['10', 0],
            guider: ['7', 0],
            sampler: ['8', 0],
            sigmas: ['9', 0],
            latent_image: ['11', 0],
          },
        },
        '13': {
          class_type: 'VAEDecode',
          inputs: { samples: ['12', 0], vae: ['4', 0] },
        },
        '14': {
          class_type: 'SaveImage',
          inputs: { images: ['13', 0], filename_prefix: filenamePrefix ?? 'ruinalike_hq_flux2dev' },
        },
      };
  }
}
