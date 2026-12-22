export type CorridorStylePresetId = 'realistic' | 'ps1_retro' | 'comic_ink';
export type Ps1ResolutionTier = '270p' | '360p';
export type CorridorAtmospherePreset = 'standard' | 'blackout' | 'red_alert' | 'cryo' | 'storm';

export const DEFAULT_CORRIDOR_STYLE: CorridorStylePresetId = 'ps1_retro';
export const DEFAULT_PS1_TIER: Ps1ResolutionTier = '360p';
export const CORRIDOR_STYLE_STORAGE_KEY = 'ruinalike_corridor_style_v1';

export const CORRIDOR_STYLE_LABELS: Record<CorridorStylePresetId, string> = {
  ps1_retro: 'PS1 复古',
  comic_ink: '美漫描边',
  realistic: '原版写实',
};

export interface CorridorPostFxConfig {
  preset: CorridorStylePresetId;
  /** Internal vertical pixel height for PS1 mode (0 disables pixelation). */
  pixelHeight: number;
  /** Per-channel quantization levels (PS1 15-bit style or comic toning). */
  colorLevels: number;
  /** 4x4 Bayer ordered dither strength (0..1). */
  ditherStrength: number;
  /** Multiplier applied to base FogExp2 density. */
  fogDensityMult: number;
  /** Maximum fog blend amount applied to 2D world sprites (0..0.92). */
  spriteFogMax: number;
  /** 3D edge outline thickness in screen pixels (comic mode). */
  outlineThickness: number;
  /** Linearized depth edge threshold (comic mode). */
  depthEdgeThreshold: number;
  /** Luminance edge threshold (comic mode). */
  lumaEdgeThreshold: number;
  /** 2D sprite outer ink outline radius in screen pixels (comic mode). */
  spriteOutlinePx: number;
  /** Quantized cel-shading tonal bands (comic mode). */
  celBands: number;
  /** Diagonal comic crosshatch shadow intensity (comic mode). */
  hatchStrength: number;
  /** Subtle CRT scanline strength (PS1 mode). */
  scanlineStrength: number;
  /** Edge vignette darkening strength (0..1). */
  vignetteStrength: number;
}

export interface CorridorAtmosphereSpec {
  fogColorHex: number;
  fogColorCss: string;
  baseFogDensity: number;
  fogDensity: number;
  ambientHex: number;
  ambientIntensity: number;
  flashlightIntensity: number;
  alarmHex: number;
}

const BASE_FOG_DENSITY = 0.082;

const ATMOSPHERE_PALETTE: Record<
  CorridorAtmospherePreset,
  Omit<CorridorAtmosphereSpec, 'fogDensity' | 'baseFogDensity'>
> = {
  standard: {
    fogColorHex: 0x050709,
    fogColorCss: '#050709',
    ambientHex: 0x2d3b46,
    ambientIntensity: 0.52,
    flashlightIntensity: 5.4,
    alarmHex: 0xd9382e,
  },
  blackout: {
    fogColorHex: 0x020305,
    fogColorCss: '#020305',
    ambientHex: 0x16202a,
    ambientIntensity: 0.18,
    flashlightIntensity: 6.2,
    alarmHex: 0xd9382e,
  },
  red_alert: {
    fogColorHex: 0x0d0404,
    fogColorCss: '#0d0404',
    ambientHex: 0x4b2121,
    ambientIntensity: 0.42,
    flashlightIntensity: 4.9,
    alarmHex: 0xff2e2e,
  },
  cryo: {
    fogColorHex: 0x050c12,
    fogColorCss: '#050c12',
    ambientHex: 0x284d63,
    ambientIntensity: 0.56,
    flashlightIntensity: 5.0,
    alarmHex: 0x38bdf8,
  },
  storm: {
    fogColorHex: 0x04070e,
    fogColorCss: '#04070e',
    ambientHex: 0x26334d,
    ambientIntensity: 0.48,
    flashlightIntensity: 5.2,
    alarmHex: 0x818cf8,
  },
};

export function resolvePostFxConfig(
  preset: CorridorStylePresetId,
  ps1Tier: Ps1ResolutionTier = DEFAULT_PS1_TIER,
): CorridorPostFxConfig {
  if (preset === 'realistic') {
    return {
      preset: 'realistic',
      pixelHeight: 0,
      colorLevels: 256,
      ditherStrength: 0,
      fogDensityMult: 1.0,
      spriteFogMax: 0,
      outlineThickness: 0,
      depthEdgeThreshold: 1,
      lumaEdgeThreshold: 1,
      spriteOutlinePx: 0,
      celBands: 0,
      hatchStrength: 0,
      scanlineStrength: 0,
      vignetteStrength: 0,
    };
  }
  if (preset === 'comic_ink') {
    return {
      preset: 'comic_ink',
      pixelHeight: 0,
      colorLevels: 32,
      ditherStrength: 0,
      fogDensityMult: 1.05,
      spriteFogMax: 0.35,
      outlineThickness: 1.55,
      depthEdgeThreshold: 0.018,
      lumaEdgeThreshold: 0.16,
      spriteOutlinePx: 2.0,
      celBands: 4.5,
      hatchStrength: 0.24,
      scanlineStrength: 0,
      vignetteStrength: 0.22,
    };
  }
  return {
    preset: 'ps1_retro',
    pixelHeight: ps1Tier === '270p' ? 270 : 360,
    colorLevels: 24,
    ditherStrength: 0.92,
    fogDensityMult: 1.78,
    spriteFogMax: 0.86,
    outlineThickness: 0,
    depthEdgeThreshold: 1,
    lumaEdgeThreshold: 1,
    spriteOutlinePx: 0,
    celBands: 0,
    hatchStrength: 0,
    scanlineStrength: 0.08,
    vignetteStrength: 0.36,
  };
}

export function computeRetroTargetSize(
  viewWidth: number,
  viewHeight: number,
  pixelHeight: number,
): { width: number; height: number } {
  const safeViewW = Math.max(160, Math.floor(Number.isFinite(viewWidth) ? viewWidth : 1280));
  const safeViewH = Math.max(160, Math.floor(Number.isFinite(viewHeight) ? viewHeight : 720));
  if (!Number.isFinite(pixelHeight) || pixelHeight <= 0) {
    return { width: safeViewW, height: safeViewH };
  }
  const targetH = Math.max(160, Math.min(safeViewH, Math.round(pixelHeight)));
  const aspect = safeViewW / safeViewH;
  const targetW = Math.max(160, Math.min(safeViewW, Math.round(targetH * aspect)));
  return { width: targetW, height: targetH };
}

export function resolveCorridorAtmosphere(
  atmosphere: CorridorAtmospherePreset = 'standard',
  preset: CorridorStylePresetId = DEFAULT_CORRIDOR_STYLE,
  ps1Tier: Ps1ResolutionTier = DEFAULT_PS1_TIER,
): CorridorAtmosphereSpec {
  const base = ATMOSPHERE_PALETTE[atmosphere] ?? ATMOSPHERE_PALETTE.standard;
  const cfg = resolvePostFxConfig(preset, ps1Tier);
  return {
    ...base,
    baseFogDensity: BASE_FOG_DENSITY,
    fogDensity: BASE_FOG_DENSITY * cfg.fogDensityMult,
  };
}

/**
 * Matches Three.js THREE.FogExp2 attenuation curve (1 - exp(-(d * density)^2))
 * so distant 2D sprites sink smoothly into the 3D corridor fog instead of floating.
 */
export function computeSpriteFogFactor(
  distanceMeters: number,
  fogDensity: number,
  spriteFogMax: number,
): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0 || spriteFogMax <= 0 || fogDensity <= 0) {
    return 0;
  }
  const t = distanceMeters * fogDensity;
  const factor = 1 - Math.exp(-(t * t));
  return Math.max(0, Math.min(spriteFogMax, factor));
}

export function loadSavedCorridorStyle(): {
  preset: CorridorStylePresetId;
  ps1Tier: Ps1ResolutionTier;
} {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CORRIDOR_STYLE_STORAGE_KEY) : null;
    if (!raw) return { preset: DEFAULT_CORRIDOR_STYLE, ps1Tier: DEFAULT_PS1_TIER };
    const parsed = JSON.parse(raw) as Partial<{ preset: string; ps1Tier: string }>;
    const preset: CorridorStylePresetId =
      parsed.preset === 'realistic' || parsed.preset === 'ps1_retro' || parsed.preset === 'comic_ink'
        ? parsed.preset
        : DEFAULT_CORRIDOR_STYLE;
    const ps1Tier: Ps1ResolutionTier =
      parsed.ps1Tier === '270p' || parsed.ps1Tier === '360p' ? parsed.ps1Tier : DEFAULT_PS1_TIER;
    return { preset, ps1Tier };
  } catch {
    return { preset: DEFAULT_CORRIDOR_STYLE, ps1Tier: DEFAULT_PS1_TIER };
  }
}

export function saveCorridorStyle(preset: CorridorStylePresetId, ps1Tier: Ps1ResolutionTier): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CORRIDOR_STYLE_STORAGE_KEY, JSON.stringify({ preset, ps1Tier }));
    }
  } catch {
    /* ignore storage errors */
  }
}

export const CORRIDOR_POSTFX_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const CORRIDOR_POSTFX_FRAG = `
precision highp float;

uniform sampler2D uSceneColor;
uniform sampler2D uSceneDepth;
uniform sampler2D uSpriteOverlay;
uniform vec2 uResolution;
uniform vec2 uPixelRes;
uniform float uMode; // 1.0 = ps1_retro, 2.0 = comic_ink
uniform float uHasDepth;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uColorLevels;
uniform float uDitherStrength;
uniform float uOutlineThickness;
uniform float uDepthEdgeThreshold;
uniform float uLumaEdgeThreshold;
uniform float uSpriteOutlinePx;
uniform float uCelBands;
uniform float uHatchStrength;
uniform float uScanlineStrength;
uniform float uVignetteStrength;
uniform vec3 uFogColor;

varying vec2 vUv;

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

// Match Three.js ACESFilmicToneMapping (exposure 1.05) + linear->sRGB
vec3 acesToneMapAndSrgb(vec3 col) {
  vec3 c = max(col * 1.05, vec3(0.0));
  vec3 mapped = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  return pow(mapped, vec3(1.0 / 2.2));
}

float linearizeDepth(float depthSample) {
  float z = depthSample * 2.0 - 1.0;
  float lin = (2.0 * uCameraNear * uCameraFar) / max(0.0001, (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear)));
  return clamp((lin - uCameraNear) / max(0.001, (uCameraFar - uCameraNear)), 0.0, 1.0);
}

// WebGL1-safe 4x4 Bayer threshold in [-0.5, 0.5]
float bayer4x4(vec2 coord) {
  float x = floor(mod(coord.x, 4.0));
  float y = floor(mod(coord.y, 4.0));
  float v = 0.0;
  if (y < 0.5) {
    v = (x < 0.5) ? 0.0 : (x < 1.5) ? 8.0 : (x < 2.5) ? 2.0 : 10.0;
  } else if (y < 1.5) {
    v = (x < 0.5) ? 12.0 : (x < 1.5) ? 4.0 : (x < 2.5) ? 14.0 : 6.0;
  } else if (y < 2.5) {
    v = (x < 0.5) ? 3.0 : (x < 1.5) ? 11.0 : (x < 2.5) ? 1.0 : 9.0;
  } else {
    v = (x < 0.5) ? 15.0 : (x < 1.5) ? 7.0 : (x < 2.5) ? 13.0 : 5.0;
  }
  return (v / 16.0) - 0.5;
}

vec3 celQuantize(vec3 col, float bands) {
  float l = max(luma(col), 0.0001);
  float q = floor(l * bands + 0.35) / bands;
  vec3 toned = col * (q / l);
  float gray = luma(toned);
  return clamp(mix(vec3(gray), toned, 1.24), 0.0, 1.0);
}

float comicHatch(vec2 screenPx, float l) {
  if (l > 0.24) return 0.0;
  float diagA = step(0.76, fract((screenPx.x + screenPx.y) * 0.14));
  float diagB = (l < 0.11) ? step(0.80, fract((screenPx.x - screenPx.y) * 0.14)) : 0.0;
  float strength = smoothstep(0.24, 0.04, l);
  return max(diagA, diagB) * strength;
}

void main() {
  vec2 centered = vUv - 0.5;
  float vigDist = dot(centered, centered);
  float vigMask = clamp(1.0 - vigDist * 1.45 * uVignetteStrength, 0.0, 1.0);

  if (uMode < 1.5) {
    // ===== MODE 1: PS1 Retro Pixelation + 4x4 Bayer Dither + Dense Gloom =====
    vec2 gridCoord = floor(vUv * uPixelRes);
    vec2 qUv = (gridCoord + 0.5) / uPixelRes;

    vec3 sceneCol = acesToneMapAndSrgb(texture2D(uSceneColor, qUv).rgb);
    vec4 sprite = texture2D(uSpriteOverlay, qUv);
    vec3 col = mix(sceneCol, sprite.rgb, sprite.a);

    // Subtle near-edge gloom wrap to bind 2D sprites into dark corridor corners
    float edgeGloom = smoothstep(0.18, 0.58, length(centered));
    col = mix(col, uFogColor, edgeGloom * 0.24 * uVignetteStrength);

    // Gentle CRT scanline modulation
    float scan = 1.0 - uScanlineStrength * (0.5 + 0.5 * sin(vUv.y * uPixelRes.y * 3.14159265));
    col *= scan * vigMask;

    // 4x4 Bayer ordered dithering + 15-bit style color quantization
    float dither = bayer4x4(gridCoord) * uDitherStrength;
    col = clamp(floor(col * uColorLevels + dither + 0.5) / uColorLevels, 0.0, 1.0);
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // ===== MODE 2: Comic Ink Bold Outline + Cel Shading + Crosshatching =====
  vec3 inkColor = vec3(0.035, 0.043, 0.063); // #090b10
  vec2 step3d = uOutlineThickness / max(uResolution, vec2(1.0));
  vec2 screenPx = vUv * uResolution;

  vec3 sC = acesToneMapAndSrgb(texture2D(uSceneColor, vUv).rgb);
  vec3 sL = acesToneMapAndSrgb(texture2D(uSceneColor, vUv + vec2(-step3d.x, 0.0)).rgb);
  vec3 sR = acesToneMapAndSrgb(texture2D(uSceneColor, vUv + vec2(step3d.x, 0.0)).rgb);
  vec3 sU = acesToneMapAndSrgb(texture2D(uSceneColor, vUv + vec2(0.0, step3d.y)).rgb);
  vec3 sD = acesToneMapAndSrgb(texture2D(uSceneColor, vUv + vec2(0.0, -step3d.y)).rgb);

  float lumaEdge = max(
    abs(luma(sL) - luma(sR)),
    abs(luma(sU) - luma(sD))
  );
  float edgeLumaMask = smoothstep(uLumaEdgeThreshold * 0.65, uLumaEdgeThreshold, lumaEdge);

  float edgeDepthMask = 0.0;
  if (uHasDepth > 0.5) {
    float dL = linearizeDepth(texture2D(uSceneDepth, vUv + vec2(-step3d.x, 0.0)).r);
    float dR = linearizeDepth(texture2D(uSceneDepth, vUv + vec2(step3d.x, 0.0)).r);
    float dU = linearizeDepth(texture2D(uSceneDepth, vUv + vec2(0.0, step3d.y)).r);
    float dD = linearizeDepth(texture2D(uSceneDepth, vUv + vec2(0.0, -step3d.y)).r);
    float dEdge = max(abs(dL - dR), abs(dU - dD));
    edgeDepthMask = smoothstep(uDepthEdgeThreshold * 0.55, uDepthEdgeThreshold, dEdge);
  }

  float edge3d = clamp(max(edgeDepthMask, edgeLumaMask * 0.92), 0.0, 1.0);
  float sLuma = luma(sC);
  vec3 corridorCel = celQuantize(sC, uCelBands);
  float hatch = comicHatch(screenPx, sLuma);
  corridorCel = mix(corridorCel, inkColor, hatch * uHatchStrength);
  vec3 corridorInked = mix(corridorCel, inkColor, edge3d * 0.94);

  // 2D sprite matching outer ink contour + internal cel ink lines
  vec4 spC = texture2D(uSpriteOverlay, vUv);
  vec2 step2d = uSpriteOutlinePx / max(uResolution, vec2(1.0));
  vec4 spE  = texture2D(uSpriteOverlay, vUv + vec2( step2d.x, 0.0));
  vec4 spW  = texture2D(uSpriteOverlay, vUv + vec2(-step2d.x, 0.0));
  vec4 spN  = texture2D(uSpriteOverlay, vUv + vec2(0.0,  step2d.y));
  vec4 spS  = texture2D(uSpriteOverlay, vUv + vec2(0.0, -step2d.y));
  vec4 spNE = texture2D(uSpriteOverlay, vUv + vec2( step2d.x * 0.72,  step2d.y * 0.72));
  vec4 spNW = texture2D(uSpriteOverlay, vUv + vec2(-step2d.x * 0.72,  step2d.y * 0.72));
  vec4 spSE = texture2D(uSpriteOverlay, vUv + vec2( step2d.x * 0.72, -step2d.y * 0.72));
  vec4 spSW = texture2D(uSpriteOverlay, vUv + vec2(-step2d.x * 0.72, -step2d.y * 0.72));

  float maxAlpha = max(
    max(max(spE.a, spW.a), max(spN.a, spS.a)),
    max(max(spNE.a, spNW.a), max(spSE.a, spSW.a))
  );
  float outerOutline = clamp(smoothstep(0.18, 0.62, maxAlpha) - smoothstep(0.25, 0.72, spC.a), 0.0, 1.0);

  vec3 spriteCel = celQuantize(spC.rgb, uCelBands);
  float spInnerEdge = max(
    abs(luma(spE.rgb) - luma(spW.rgb)) * step(0.35, min(spE.a, spW.a)),
    abs(luma(spN.rgb) - luma(spS.rgb)) * step(0.35, min(spN.a, spS.a))
  );
  float spInnerMask = smoothstep(0.18, 0.34, spInnerEdge) * spC.a;
  vec3 spriteInked = mix(spriteCel, inkColor, spInnerMask * 0.72);

  vec3 combined = mix(corridorInked, inkColor, outerOutline * 0.96);
  combined = mix(combined, spriteInked, spC.a);
  combined *= vigMask;

  gl_FragColor = vec4(clamp(combined, 0.0, 1.0), 1.0);
}
`;
