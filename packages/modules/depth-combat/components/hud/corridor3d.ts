import * as THREE from 'three';
import { CORRIDOR_TEXTURES } from './combat-art/corridor';
import {
  CORRIDOR_POSTFX_FRAG,
  CORRIDOR_POSTFX_VERT,
  computeRetroTargetSize,
  resolveCorridorAtmosphere,
  resolvePostFxConfig,
  type CorridorAtmospherePreset,
  type CorridorStylePresetId,
  type Ps1ResolutionTier,
} from './corridor-postfx';

export const CORRIDOR_CAMERA_SPEC = {
  fovDeg: 58,
  eyeY: 1.56,
  halfWidth: 2.3,
  ceilingH: 3.25,
  humanH: 1.82,
} as const;

export interface CorridorFrameState {
  timeMs: number;
  closestDistance: number;
  withdrawing: boolean;
  retreatRatio: number;
  lightX: number; // 0..1
  lightY: number; // 0..1
  muzzleFlash: number; // 0..1
  recoilKick: number; // 0..1
  hitShake: number; // 0..1
  parryFlash: number; // 0..1
  dangerIntensity: number; // 0..1
  reducedMotion: boolean;
  /** Optional 2D FPS camera ADS zoom (>= 1). */
  adsZoom?: number;
  /** Optional normalized aim pan offsets (-1..1). */
  aimPanX?: number;
  aimPanY?: number;
  /** Optional recoil rotation offsets (radians). */
  recoilPitch?: number;
  recoilYaw?: number;
  /** Optional dynamic muzzle point light color (hex). */
  flashColorHex?: number;
  /** Optional corridor atmosphere preset driven by mutators (pure visual lighting). */
  atmospherePreset?: CorridorAtmospherePreset;
  /** Optional 2.5D unified post-processing style preset (default 'realistic' direct path). */
  stylePreset?: CorridorStylePresetId;
  /** Optional PS1 retro internal resolution tier ('270p' | '360p'). */
  ps1Tier?: Ps1ResolutionTier;
  /** Optional offscreen 2D world sprite canvas composited inside the same post-fx shader. */
  spriteCanvas?: HTMLCanvasElement | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function webglSupported(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGLRenderingContext | null) ??
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/**
 * Pure Three.js 3D wet concrete RPD-style survival horror corridor.
 * Uses local RTX 4090 seamless PBR-style WebP textures for floors, walls,
 * pilasters, institutional steel doors, and acoustic ceilings.
 */
export class Corridor3D {
  private readonly host: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly fog: THREE.FogExp2;

  private readonly ambientLight: THREE.AmbientLight;
  private readonly flashlight: THREE.SpotLight;
  private readonly flashTarget: THREE.Object3D;
  private readonly muzzleLight: THREE.PointLight;
  private readonly parryLight: THREE.PointLight;
  private readonly overheadLights: Array<{ light: THREE.PointLight; base: number; phase: number }> = [];
  private readonly redAlarmLight: THREE.PointLight;

  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly loader = new THREE.TextureLoader();
  private disposed = false;
  private viewWidth = 1280;
  private viewHeight = 720;
  private smoothedLightX = 0.5;
  private smoothedLightY = 0.45;
  private smoothedZ = 0;
  private smoothedFov = CORRIDOR_CAMERA_SPEC.fovDeg;

  // Lazy post-fx pipeline resources (only allocated when stylePreset !== 'realistic')
  private readonly supportsDepthTexture: boolean;
  private postScene: THREE.Scene | null = null;
  private postCamera: THREE.OrthographicCamera | null = null;
  private postGeo: THREE.PlaneBufferGeometry | null = null;
  private postMat: THREE.ShaderMaterial | null = null;
  private sceneRT: THREE.WebGLRenderTarget | null = null;
  private sceneRTMode: CorridorStylePresetId | null = null;
  private spriteTex: THREE.CanvasTexture | null = null;
  private spriteCanvasRef: HTMLCanvasElement | null = null;
  private emptyTex: THREE.DataTexture | null = null;

  constructor(host: HTMLElement) {
    if (!webglSupported()) {
      throw new Error('WebGL 不可用');
    }
    this.host = host;

    this.scene.background = new THREE.Color(0x050709);
    this.fog = new THREE.FogExp2(0x050709, 0.082);
    this.scene.fog = this.fog;

    const w = Math.max(320, host.clientWidth || 1280);
    const h = Math.max(180, host.clientHeight || 720);
    this.viewWidth = w;
    this.viewHeight = h;

    this.camera = new THREE.PerspectiveCamera(CORRIDOR_CAMERA_SPEC.fovDeg, w / h, 0.1, 48);
    this.camera.position.set(0, CORRIDOR_CAMERA_SPEC.eyeY, 0);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.supportsDepthTexture =
      this.renderer.capabilities.isWebGL2 ||
      Boolean(this.renderer.extensions.get('WEBGL_depth_texture'));
    const dom = this.renderer.domElement;
    dom.style.width = '100%';
    dom.style.height = '100%';
    dom.style.display = 'block';
    host.appendChild(dom);

    // Cold moody RE2R ambient fill
    this.ambientLight = new THREE.AmbientLight(0x2d3b46, 0.52);
    this.scene.add(this.ambientLight);

    // Subtle cool hemisphere bounce from ceiling fluorescent wash to wet tiles
    const hemi = new THREE.HemisphereLight(0x4b6268, 0x16191c, 0.36);
    this.scene.add(hemi);

    // Player flashlight tracking aim/pointer
    this.flashlight = new THREE.SpotLight(0xffe9c8, 5.4, 30, Math.PI / 4.1, 0.65, 1.25);
    this.flashlight.position.set(0.16, 1.44, 0.08);
    this.flashTarget = new THREE.Object3D();
    this.flashTarget.position.set(0, 1.35, -10);
    this.scene.add(this.flashTarget);
    this.flashlight.target = this.flashTarget;
    this.scene.add(this.flashlight);

    // Gunfire muzzle flash lighting up textured walls and damp floor
    this.muzzleLight = new THREE.PointLight(0xffb454, 0, 15, 1.5);
    this.muzzleLight.position.set(0.28, 1.32, -0.65);
    this.scene.add(this.muzzleLight);

    // Crisp cold-silver parry bounce
    this.parryLight = new THREE.PointLight(0x9be7ff, 0, 12, 1.5);
    this.parryLight.position.set(0, 1.5, -1.2);
    this.scene.add(this.parryLight);

    // Faint crimson emergency wash at the far end of the corridor
    this.redAlarmLight = new THREE.PointLight(0xd9382e, 1.5, 18, 1.45);
    this.redAlarmLight.position.set(0, 2.75, -19.5);
    this.scene.add(this.redAlarmLight);

    this.buildCorridor();
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private loadTiledTexture(url: string, repX: number, repY: number, isColor = true): THREE.Texture {
    const tex = this.track(this.loader.load(url));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX, repY);
    tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    if (isColor) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  /**
   * Subtle streaked damp roughness map (NO circular dark polka-dot blobs).
   * Gives wet linear specular sheen along the worn center walkway tiles.
   */
  private createDampRoughnessMap(): THREE.CanvasTexture {
    const w = 256;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d')!;

    // Slightly damp center walkway, drier dusty edges
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.0, '#d8d8d8');
    grad.addColorStop(0.25, '#a2a2a2');
    grad.addColorStop(0.5, '#686868');
    grad.addColorStop(0.75, '#a0a0a0');
    grad.addColorStop(1.0, '#d8d8d8');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);

    // Subtle lengthwise scuff streaks
    let seed = 7919;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 64; i++) {
      const sx = rand() * w;
      const sy = rand() * h;
      const sw = 6 + rand() * 24;
      const sh = 40 + rand() * 120;
      const v = rand() > 0.45 ? 58 : 176;
      g.fillStyle = `rgba(${v},${v},${v},0.18)`;
      g.fillRect(sx, sy, sw, sh);
    }

    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 5);
    return tex;
  }

  private buildCorridor(): void {
    const CW = CORRIDOR_CAMERA_SPEC.halfWidth * 2;
    const CH = CORRIDOR_CAMERA_SPEC.ceilingH;
    const LEN = 26;
    const Z_CENTER = -10.5;

    const floorMap = this.loadTiledTexture(CORRIDOR_TEXTURES.floor, 2.2, 11);
    const floorRough = this.createDampRoughnessMap();
    const wallMap = this.loadTiledTexture(CORRIDOR_TEXTURES.wall, 9, 1);
    const pillarMap = this.loadTiledTexture(CORRIDOR_TEXTURES.pillar, 1, 2.6);
    const beamMap = this.loadTiledTexture(CORRIDOR_TEXTURES.pillar, 4, 0.5);
    const doorMap = this.loadTiledTexture(CORRIDOR_TEXTURES.door, 1, 1);
    const ceilMap = this.loadTiledTexture(CORRIDOR_TEXTURES.ceiling, 2.6, 12);

    // Wet reflective floor
    const floorGeo = this.track(new THREE.PlaneGeometry(CW, LEN));
    const floorMat = this.track(
      new THREE.MeshStandardMaterial({
        map: floorMap,
        roughnessMap: floorRough,
        roughness: 0.78,
        metalness: 0.28,
        color: 0xd0d6dc,
      }),
    );
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, Z_CENTER);
    this.scene.add(floor);

    // Acoustic tiled ceiling
    const ceilGeo = this.track(new THREE.PlaneGeometry(CW, LEN));
    const ceilMat = this.track(
      new THREE.MeshStandardMaterial({
        map: ceilMap,
        roughness: 0.94,
        metalness: 0.04,
        color: 0x9aa4ac,
      }),
    );
    const ceil = new THREE.Mesh(ceilGeo, ceilMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, CH, Z_CENTER);
    this.scene.add(ceil);

    // Left & right walls (concrete + dado rail + dark green wainscot)
    const wallGeo = this.track(new THREE.PlaneGeometry(LEN, CH));
    const wallMat = this.track(
      new THREE.MeshStandardMaterial({
        map: wallMap,
        roughness: 0.88,
        metalness: 0.06,
        color: 0xbac2c0,
      }),
    );
    const leftWall = new THREE.Mesh(wallGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-CW / 2, CH / 2, Z_CENTER);
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(wallGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(CW / 2, CH / 2, Z_CENTER);
    this.scene.add(rightWall);

    // Far bulkhead wall + weathered steel door
    const endGeo = this.track(new THREE.PlaneGeometry(CW, CH));
    const endMat = this.track(
      new THREE.MeshStandardMaterial({
        map: pillarMap,
        roughness: 0.9,
        metalness: 0.1,
        color: 0x5c6468,
      }),
    );
    const endWall = new THREE.Mesh(endGeo, endMat);
    endWall.position.set(0, CH / 2, -23.4);
    this.scene.add(endWall);

    const doorMat = this.track(
      new THREE.MeshStandardMaterial({
        map: doorMap,
        roughness: 0.62,
        metalness: 0.36,
        color: 0xbac2c6,
      }),
    );
    const endDoor = new THREE.Mesh(this.track(new THREE.PlaneGeometry(1.18, 2.28)), doorMat);
    endDoor.position.set(0, 1.14, -23.32);
    this.scene.add(endDoor);

    // Textured concrete pilasters, ceiling cross-beams & recessed steel doors
    const pillarMat = this.track(
      new THREE.MeshStandardMaterial({
        map: pillarMap,
        roughness: 0.9,
        metalness: 0.08,
        color: 0x6c747a,
      }),
    );
    const beamMat = this.track(
      new THREE.MeshStandardMaterial({
        map: beamMap,
        roughness: 0.92,
        metalness: 0.08,
        color: 0x586066,
      }),
    );
    const doorFrameMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x101316, roughness: 0.72, metalness: 0.45 }),
    );
    const pipeMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1e1e20, roughness: 0.65, metalness: 0.58 }),
    );

    const pillarGeo = this.track(new THREE.BoxGeometry(0.24, CH, 0.28));
    const beamGeo = this.track(new THREE.BoxGeometry(CW, 0.18, 0.22));
    const doorFrameGeo = this.track(new THREE.BoxGeometry(0.08, 2.26, 1.08));
    const sideDoorGeo = this.track(new THREE.PlaneGeometry(0.96, 2.16));

    for (let z = -3.6; z >= -20.6; z -= 4.2) {
      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(pillarGeo, pillarMat);
        pillar.position.set(side * (CW / 2 - 0.1), CH / 2, z);
        this.scene.add(pillar);
      }
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(0, CH - 0.09, z);
      this.scene.add(beam);

      // Alternating recessed institutional steel doors between pilasters
      const doorZ = z - 2.1;
      const side = Math.abs(Math.round(z)) % 2 === 0 ? -1 : 1;
      const frame = new THREE.Mesh(doorFrameGeo, doorFrameMat);
      frame.position.set(side * (CW / 2 - 0.02), 1.13, doorZ);
      this.scene.add(frame);

      const leaf = new THREE.Mesh(sideDoorGeo, doorMat);
      leaf.position.set(side * (CW / 2 - 0.068), 1.08, doorZ);
      leaf.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
      this.scene.add(leaf);
    }

    // Subtle dark steel conduit tucked cleanly in the upper-left corner
    const pipe = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.028, 0.028, LEN, 8)), pipeMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(-CW / 2 + 0.11, CH - 0.11, Z_CENTER);
    this.scene.add(pipe);

    const pipe2 = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.018, 0.018, LEN, 8)), pipeMat);
    pipe2.rotation.x = Math.PI / 2;
    pipe2.position.set(-CW / 2 + 0.18, CH - 0.14, Z_CENTER);
    this.scene.add(pipe2);

    // Fluorescent ceiling fixtures with moody decay & subtle flicker
    const housingGeo = this.track(new THREE.BoxGeometry(0.3, 0.06, 1.38));
    const tubeGeo = this.track(new THREE.PlaneGeometry(0.14, 1.26));
    const housingMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.65, metalness: 0.5 }),
    );
    const tubeSpecs = [
      { z: -4.4, color: 0xa4c8be, intensity: 1.65, phase: 0.3 },
      { z: -10.5, color: 0x8fb4ab, intensity: 1.35, phase: 2.1 },
      { z: -16.8, color: 0xd1a26c, intensity: 1.0, phase: 4.4 },
    ];
    for (const spec of tubeSpecs) {
      const housing = new THREE.Mesh(housingGeo, housingMat);
      housing.position.set(0, CH - 0.03, spec.z);
      this.scene.add(housing);

      const tubeMat = this.track(new THREE.MeshBasicMaterial({ color: spec.color }));
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, CH - 0.064, spec.z);
      this.scene.add(tube);

      const pt = new THREE.PointLight(spec.color, spec.intensity, 13.5, 1.55);
      pt.position.set(0, CH - 0.34, spec.z);
      this.scene.add(pt);
      this.overheadLights.push({ light: pt, base: spec.intensity, phase: spec.phase });
    }
  }

  private ensurePostFx(): THREE.ShaderMaterial {
    if (this.postMat && this.postScene && this.postCamera) return this.postMat;

    const emptyData = new Uint8Array([0, 0, 0, 0]);
    this.emptyTex = new THREE.DataTexture(emptyData, 1, 1, THREE.RGBAFormat);
    this.emptyTex.needsUpdate = true;

    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postScene = new THREE.Scene();
    this.postGeo = new THREE.PlaneBufferGeometry(2, 2);
    this.postMat = new THREE.ShaderMaterial({
      vertexShader: CORRIDOR_POSTFX_VERT,
      fragmentShader: CORRIDOR_POSTFX_FRAG,
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uSceneColor: { value: this.emptyTex },
        uSceneDepth: { value: this.emptyTex },
        uSpriteOverlay: { value: this.emptyTex },
        uResolution: { value: new THREE.Vector2(this.viewWidth, this.viewHeight) },
        uPixelRes: { value: new THREE.Vector2(640, 360) },
        uMode: { value: 1.0 },
        uHasDepth: { value: 0.0 },
        uCameraNear: { value: this.camera.near },
        uCameraFar: { value: this.camera.far },
        uColorLevels: { value: 24.0 },
        uDitherStrength: { value: 0.92 },
        uOutlineThickness: { value: 1.55 },
        uDepthEdgeThreshold: { value: 0.018 },
        uLumaEdgeThreshold: { value: 0.16 },
        uSpriteOutlinePx: { value: 2.0 },
        uCelBands: { value: 4.5 },
        uHatchStrength: { value: 0.24 },
        uScanlineStrength: { value: 0.08 },
        uVignetteStrength: { value: 0.36 },
        uFogColor: { value: new THREE.Color(0x050709) },
      },
    });
    const quad = new THREE.Mesh(this.postGeo, this.postMat);
    quad.frustumCulled = false;
    this.postScene.add(quad);
    return this.postMat;
  }

  private ensureSceneRT(
    preset: Exclude<CorridorStylePresetId, 'realistic'>,
    ps1Tier: Ps1ResolutionTier,
  ): THREE.WebGLRenderTarget {
    const cfg = resolvePostFxConfig(preset, ps1Tier);
    const size =
      preset === 'ps1_retro'
        ? computeRetroTargetSize(this.viewWidth, this.viewHeight, cfg.pixelHeight)
        : { width: Math.max(160, this.viewWidth), height: Math.max(160, this.viewHeight) };
    const wantDepth = preset === 'comic_ink' && this.supportsDepthTexture;
    const hasDepthNow = Boolean(this.sceneRT?.depthTexture);

    if (
      this.sceneRT &&
      this.sceneRTMode === preset &&
      this.sceneRT.width === size.width &&
      this.sceneRT.height === size.height &&
      hasDepthNow === wantDepth
    ) {
      return this.sceneRT;
    }

    if (this.sceneRT) {
      this.sceneRT.depthTexture?.dispose();
      this.sceneRT.dispose();
      this.sceneRT = null;
    }

    const filter = preset === 'ps1_retro' ? THREE.NearestFilter : THREE.LinearFilter;
    const rt = new THREE.WebGLRenderTarget(size.width, size.height, {
      minFilter: filter,
      magFilter: filter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
    });
    rt.texture.generateMipmaps = false;
    if (wantDepth) {
      const dt = new THREE.DepthTexture(size.width, size.height);
      dt.type = THREE.UnsignedShortType;
      dt.minFilter = THREE.NearestFilter;
      dt.magFilter = THREE.NearestFilter;
      rt.depthTexture = dt;
    }
    this.sceneRT = rt;
    this.sceneRTMode = preset;
    return rt;
  }

  private syncSpriteTexture(
    canvas: HTMLCanvasElement | null | undefined,
    preset: Exclude<CorridorStylePresetId, 'realistic'>,
  ): THREE.Texture {
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
      return this.emptyTex!;
    }
    if (this.spriteCanvasRef !== canvas || !this.spriteTex) {
      this.spriteTex?.dispose();
      const tex = new THREE.CanvasTexture(canvas);
      tex.flipY = true;
      tex.generateMipmaps = false;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      this.spriteTex = tex;
      this.spriteCanvasRef = canvas;
    }
    const filter = preset === 'ps1_retro' ? THREE.NearestFilter : THREE.LinearFilter;
    if (this.spriteTex.minFilter !== filter || this.spriteTex.magFilter !== filter) {
      this.spriteTex.minFilter = filter;
      this.spriteTex.magFilter = filter;
      this.spriteTex.needsUpdate = true;
    }
    this.spriteTex.needsUpdate = true;
    return this.spriteTex;
  }

  resize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(320, Math.floor(width));
    const h = Math.max(180, Math.floor(height));
    this.viewWidth = w;
    this.viewHeight = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  render(state: CorridorFrameState): void {
    if (this.disposed) return;
    const t = state.timeMs * 0.001;
    const motion = state.reducedMotion ? 0 : 1;

    // Forward-pressure camera push & FOV tightening as closest enemy closes 8m -> 1.5m
    const pressure = clamp((8 - state.closestDistance) / 6.5, 0, 1);
    const adsZoom = Math.max(1, state.adsZoom ?? 1);
    const targetZ = state.withdrawing
      ? 0.42 + state.retreatRatio * 0.45
      : -pressure * 0.56 * motion;
    const baseFov = state.withdrawing
      ? 61
      : CORRIDOR_CAMERA_SPEC.fovDeg - pressure * 6.5 * motion - state.recoilKick * 1.4 * motion;
    const targetFov = adsZoom > 1.001 ? clamp(baseFov / adsZoom, 18, 66) : baseFov;

    this.smoothedZ += (targetZ - this.smoothedZ) * 0.14;
    this.smoothedFov += (targetFov - this.smoothedFov) * 0.18;
    if (Math.abs(this.camera.fov - this.smoothedFov) > 0.02) {
      this.camera.fov = this.smoothedFov;
      this.camera.updateProjectionMatrix();
    }

    const breathX = Math.sin(t * 1.15) * 0.022 * motion;
    const breathY = Math.cos(t * 1.85) * 0.016 * motion;
    const stepBob = state.withdrawing ? Math.sin(t * 11.5) * 0.044 * motion : 0;

    const shakeAmt = state.hitShake * state.hitShake * motion;
    const shakeX = Math.sin(t * 68) * shakeAmt * 0.11;
    const shakeY = Math.cos(t * 54) * shakeAmt * 0.08;
    const shakeRoll = Math.sin(t * 43) * shakeAmt * 0.04;

    const aimPanX = clamp(state.aimPanX ?? 0, -1, 1);
    const aimPanY = clamp(state.aimPanY ?? 0, -1, 1);
    const recoilPitch = state.recoilKick * 0.04 * motion + (state.recoilPitch ?? 0) * motion;
    const recoilYaw =
      Math.sin(t * 31) * state.recoilKick * 0.012 * motion + (state.recoilYaw ?? 0) * motion;

    this.camera.position.set(
      breathX + shakeX + aimPanX * 0.14 * (adsZoom > 1.05 ? 1 : 0.35),
      CORRIDOR_CAMERA_SPEC.eyeY + breathY + stepBob + shakeY - aimPanY * 0.08,
      this.smoothedZ,
    );
    this.camera.rotation.set(
      recoilPitch - aimPanY * 0.045 * motion + (state.withdrawing ? -0.022 : 0),
      recoilYaw - aimPanX * 0.075 * motion + (state.withdrawing ? Math.sin(t * 4.5) * 0.018 : 0),
      shakeRoll,
    );

    // Smooth mouse-tracked flashlight cone
    this.smoothedLightX += (state.lightX - this.smoothedLightX) * 0.16;
    this.smoothedLightY += (state.lightY - this.smoothedLightY) * 0.16;
    const lx = (this.smoothedLightX - 0.5) * 4.8;
    const ly = CORRIDOR_CAMERA_SPEC.eyeY + (0.45 - this.smoothedLightY) * 3.2;
    this.flashlight.position.set(
      this.camera.position.x + 0.16,
      this.camera.position.y - 0.14,
      this.camera.position.z - 0.08,
    );
    this.flashTarget.position.set(lx, ly, this.camera.position.z - 10);

    // Flickering overhead fluorescent tubes
    for (const item of this.overheadLights) {
      const wave = Math.sin(t * 2.3 + item.phase) * Math.sin(t * 17.3 + item.phase * 2.1);
      const drop = wave > 0.89 ? 0.34 : 1.0;
      item.light.intensity = item.base * (0.88 + 0.12 * Math.sin(t * 1.4 + item.phase)) * drop;
    }

    this.muzzleLight.position.set(
      this.camera.position.x + 0.3,
      this.camera.position.y - 0.22,
      this.camera.position.z - 0.72,
    );
    if (state.flashColorHex !== undefined) {
      this.muzzleLight.color.setHex(state.flashColorHex);
    } else {
      this.muzzleLight.color.setHex(0xffb454);
    }
    this.muzzleLight.intensity = state.muzzleFlash * 12.5;
    this.parryLight.intensity = state.parryFlash * 5.8;

    const atm = state.atmospherePreset ?? 'standard';
    const preset: CorridorStylePresetId = state.stylePreset ?? 'realistic';
    const ps1Tier: Ps1ResolutionTier = state.ps1Tier ?? '360p';
    const atmSpec = resolveCorridorAtmosphere(atm, preset, ps1Tier);

    this.fog.density = atmSpec.fogDensity;
    this.fog.color.setHex(atmSpec.fogColorHex);
    this.scene.background = new THREE.Color(atmSpec.fogColorHex);
    this.ambientLight.color.setHex(atmSpec.ambientHex);
    this.ambientLight.intensity = atmSpec.ambientIntensity;
    this.flashlight.intensity = atmSpec.flashlightIntensity;
    this.redAlarmLight.color.setHex(atmSpec.alarmHex);

    if (atm === 'blackout') {
      this.redAlarmLight.intensity = 0.6 + state.dangerIntensity * 1.4;
    } else if (atm === 'red_alert') {
      this.redAlarmLight.intensity = 2.8 + 1.4 * Math.sin(t * 7.5);
    } else if (atm === 'cryo') {
      this.redAlarmLight.intensity = 1.6 + state.dangerIntensity * 1.2;
    } else if (atm === 'storm') {
      this.redAlarmLight.intensity = 1.5 + (Math.sin(t * 14) > 0.9 ? 2.2 : 0.4);
    } else {
      this.redAlarmLight.intensity =
        1.35 + state.dangerIntensity * 1.65 * (0.6 + 0.4 * Math.sin(t * 6.2));
    }

    if (preset === 'realistic') {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // Unified 2.5D Post-FX pass (3D corridor + 2D world sprites in the same shader)
    const cfg = resolvePostFxConfig(preset, ps1Tier);
    const mat = this.ensurePostFx();
    const rt = this.ensureSceneRT(preset, ps1Tier);
    const spriteTex = this.syncSpriteTexture(state.spriteCanvas, preset);

    this.renderer.setRenderTarget(rt);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);

    const pixelRes =
      preset === 'ps1_retro'
        ? { width: rt.width, height: rt.height }
        : { width: this.viewWidth, height: this.viewHeight };

    mat.uniforms.uSceneColor.value = rt.texture;
    mat.uniforms.uSceneDepth.value = rt.depthTexture ?? this.emptyTex!;
    mat.uniforms.uSpriteOverlay.value = spriteTex;
    mat.uniforms.uResolution.value.set(this.viewWidth, this.viewHeight);
    mat.uniforms.uPixelRes.value.set(pixelRes.width, pixelRes.height);
    mat.uniforms.uMode.value = preset === 'ps1_retro' ? 1.0 : 2.0;
    mat.uniforms.uHasDepth.value = rt.depthTexture ? 1.0 : 0.0;
    mat.uniforms.uCameraNear.value = this.camera.near;
    mat.uniforms.uCameraFar.value = this.camera.far;
    mat.uniforms.uColorLevels.value = cfg.colorLevels;
    mat.uniforms.uDitherStrength.value = cfg.ditherStrength;
    mat.uniforms.uOutlineThickness.value = cfg.outlineThickness;
    mat.uniforms.uDepthEdgeThreshold.value = cfg.depthEdgeThreshold;
    mat.uniforms.uLumaEdgeThreshold.value = cfg.lumaEdgeThreshold;
    mat.uniforms.uSpriteOutlinePx.value = cfg.spriteOutlinePx;
    mat.uniforms.uCelBands.value = cfg.celBands;
    mat.uniforms.uHatchStrength.value = cfg.hatchStrength;
    mat.uniforms.uScanlineStrength.value = cfg.scanlineStrength;
    mat.uniforms.uVignetteStrength.value = cfg.vignetteStrength;
    mat.uniforms.uFogColor.value.setHex(atmSpec.fogColorHex);

    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene!, this.postCamera!);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const d of this.disposables) {
      try {
        d.dispose();
      } catch {
        /* ignore */
      }
    }
    this.disposables.length = 0;
    this.sceneRT?.depthTexture?.dispose();
    this.sceneRT?.dispose();
    this.sceneRT = null;
    this.sceneRTMode = null;
    this.spriteTex?.dispose();
    this.spriteTex = null;
    this.spriteCanvasRef = null;
    this.emptyTex?.dispose();
    this.emptyTex = null;
    this.postGeo?.dispose();
    this.postGeo = null;
    this.postMat?.dispose();
    this.postMat = null;
    this.postScene = null;
    this.postCamera = null;
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.host) {
      this.host.removeChild(this.renderer.domElement);
    }
  }
}
