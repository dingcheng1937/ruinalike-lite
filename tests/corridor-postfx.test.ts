import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CORRIDOR_POSTFX_FRAG,
  CORRIDOR_POSTFX_VERT,
  CORRIDOR_STYLE_LABELS,
  DEFAULT_CORRIDOR_STYLE,
  DEFAULT_PS1_TIER,
  computeRetroTargetSize,
  computeSpriteFogFactor,
  resolveCorridorAtmosphere,
  resolvePostFxConfig,
  type CorridorAtmospherePreset,
} from '../packages/modules/depth-combat/components/hud/corridor-postfx.ts';

test('defaults match confirmed PS1 640x360 configuration', () => {
  assert.equal(DEFAULT_CORRIDOR_STYLE, 'ps1_retro');
  assert.equal(DEFAULT_PS1_TIER, '360p');
  assert.equal(CORRIDOR_STYLE_LABELS.ps1_retro, 'PS1 复古');
  assert.equal(CORRIDOR_STYLE_LABELS.comic_ink, '美漫描边');
  assert.equal(CORRIDOR_STYLE_LABELS.realistic, '原版写实');
});

test('resolvePostFxConfig differentiates realistic, ps1_retro, and comic_ink cleanly', () => {
  const real = resolvePostFxConfig('realistic');
  assert.equal(real.pixelHeight, 0);
  assert.equal(real.spriteFogMax, 0);
  assert.equal(real.fogDensityMult, 1);

  const ps1_360 = resolvePostFxConfig('ps1_retro', '360p');
  const ps1_270 = resolvePostFxConfig('ps1_retro', '270p');
  assert.equal(ps1_360.pixelHeight, 360);
  assert.equal(ps1_270.pixelHeight, 270);
  assert.ok(ps1_360.fogDensityMult > 1.5, 'PS1 mode should strengthen near-distance fog');
  assert.ok(ps1_360.ditherStrength > 0.5, 'PS1 mode should apply Bayer dithering');
  assert.ok(ps1_360.spriteFogMax >= 0.8);

  const comic = resolvePostFxConfig('comic_ink');
  assert.equal(comic.pixelHeight, 0);
  assert.ok(comic.outlineThickness > 1);
  assert.ok(comic.spriteOutlinePx > 1);
  assert.ok(comic.celBands >= 3 && comic.celBands <= 6);
  assert.ok(comic.hatchStrength > 0);
});

test('computeRetroTargetSize preserves 16:9 ratios and guards extreme dimensions', () => {
  assert.deepEqual(computeRetroTargetSize(1280, 720, 360), { width: 640, height: 360 });
  assert.deepEqual(computeRetroTargetSize(1280, 720, 270), { width: 480, height: 270 });
  assert.deepEqual(computeRetroTargetSize(1280, 720, 0), { width: 1280, height: 720 });

  const clampedSmall = computeRetroTargetSize(100, 80, 360);
  assert.ok(clampedSmall.width >= 160 && clampedSmall.height >= 160);

  const portrait = computeRetroTargetSize(400, 800, 360);
  assert.ok(portrait.width <= 400 && portrait.height <= 800);
  assert.ok(portrait.width >= 160 && portrait.height === 360);
});

test('computeSpriteFogFactor increases monotonically and respects upper cap', () => {
  assert.equal(computeSpriteFogFactor(0, 0.146, 0.86), 0);
  assert.equal(computeSpriteFogFactor(-2, 0.146, 0.86), 0);
  assert.equal(computeSpriteFogFactor(8, 0.146, 0), 0);

  const d2 = computeSpriteFogFactor(2, 0.146, 0.86);
  const d5 = computeSpriteFogFactor(5, 0.146, 0.86);
  const d9 = computeSpriteFogFactor(9, 0.146, 0.86);
  const d30 = computeSpriteFogFactor(30, 0.146, 0.86);
  assert.ok(d2 > 0 && d2 < d5 && d5 < d9 && d9 <= d30);
  assert.equal(d30, 0.86);
});

test('resolveCorridorAtmosphere covers all mutator atmospheres and style presets', () => {
  const atms: CorridorAtmospherePreset[] = ['standard', 'blackout', 'red_alert', 'cryo', 'storm'];

  for (const atm of atms) {
    const r = resolveCorridorAtmosphere(atm, 'realistic');
    const p = resolveCorridorAtmosphere(atm, 'ps1_retro', '360p');
    const c = resolveCorridorAtmosphere(atm, 'comic_ink');
    assert.match(r.fogColorCss, /^#[0-9a-f]{6}$/);
    assert.equal(r.fogColorHex, p.fogColorHex);
    assert.equal(r.fogColorHex, c.fogColorHex);
    assert.ok(p.fogDensity > r.fogDensity);
    assert.ok(c.fogDensity >= r.fogDensity);
  }
});

test('GLSL shader sources contain core uniforms, modes, and strictly zero audio references', () => {
  assert.match(CORRIDOR_POSTFX_VERT, /vUv\s*=\s*uv/);
  for (const token of [
    'uSceneColor',
    'uSceneDepth',
    'uSpriteOverlay',
    'uResolution',
    'uPixelRes',
    'uMode',
    'uHasDepth',
    'bayer4x4',
    'acesToneMapAndSrgb',
    'comicHatch',
  ]) {
    assert.ok(CORRIDOR_POSTFX_FRAG.includes(token), `Missing GLSL token: ${token}`);
  }

  const combined = `${CORRIDOR_POSTFX_VERT}\n${CORRIDOR_POSTFX_FRAG}`;
  assert.doesNotMatch(
    combined,
    /AudioContext|webkitAudioContext|HTMLAudioElement|Howler|new\s+Audio\(/i,
    'Post-FX shader must obey strict zero-audio freeze redline',
  );
});
