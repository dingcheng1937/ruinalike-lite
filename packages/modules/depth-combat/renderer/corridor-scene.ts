import * as THREE from 'three';
import type { DepthEnemyAnchor } from '../../../schema/combat.ts';
import type { CombatEnemy, DepthCombatEngine } from '../engine/combat-engine.ts';
import { getCombatAnimationState } from '../engine/animation.ts';
import { VIEWPORT } from '../engine/config.ts';
import {
  computeBillboardPlacement,
  CORRIDOR_CAMERA,
  type BillboardScreenRect,
} from './corridor-projection.ts';
import {
  alignFrame,
  resolveEnemyPose,
  resolveEnemySpriteKey,
  SPRITE_POSE_COUNT,
  usesFullHeightPose,
  type BillboardSpriteKey,
} from './sprite-map.ts';
import {
  screenToViewPercentX,
  screenToViewPercentY,
  type ViewTransform,
} from './view-transform.ts';
import art, { headAnchors } from '@combat-art';

type EnemyMaterial = THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;

export interface CorridorAccessibilityOptions {
  highContrast?: boolean;
  colorBlindSafe?: boolean;
}

interface EnemySprite {
  uid: string;
  spriteKey: BillboardSpriteKey;
  group: THREE.Group;
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
  material: EnemyMaterial;
  pose: number;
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

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Three.js first-person abandoned corridor with 2D AI billboard enemies.
 * Renders the 3D environment + sprite enemies in WebGL while the existing
 * WhiteboxRenderer keeps drawing all 2D hitboxes, health bars and HUD on top.
 */
export class CorridorScene {
  private readonly host: HTMLElement;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly fillLight: THREE.PointLight;
  private readonly flashlight: THREE.SpotLight;
  private readonly flashTarget: THREE.Object3D;
  private readonly muzzleLight: THREE.PointLight;
  private readonly cornerLamp: THREE.PointLight;
  private readonly shadowTexture: THREE.Texture;
  private readonly enemyGeometry: THREE.PlaneGeometry;
  private readonly baseTextures: THREE.Texture[] = [];
  private readonly sprites = new Map<string, EnemySprite>();
  private readonly spriteFrames: Record<BillboardSpriteKey, THREE.Texture[] | null> = Object.create(null);
  private readonly loadedImages: HTMLImageElement[] = [];

  private disposed = false;
  private litBillboards = true;
  private ps1Active = false;
  private highContrast = false;
  private railOffset = 0;
  private lastShotsFired = 0;
  private flashRemaining = 0;

  resetLighting() {
    this.lastShotsFired = 0;
    this.flashRemaining = 0;
    this.muzzleLight.intensity = 0;
    this.flashInitialized = false;
  }
  private flashInitialized = false;
  private readonly fog: THREE.FogExp2;

  constructor(host: HTMLElement, private readonly closeCombat = false) {
    if (!webglSupported()) {
      throw new Error('WebGL 不可用');
    }
    this.host = host;

    this.scene.background = new THREE.Color(0x05070a);
    this.fog = new THREE.FogExp2(0x05070a, 0.068);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(
      CORRIDOR_CAMERA.fovDeg,
      VIEWPORT.width / VIEWPORT.height,
      CORRIDOR_CAMERA.near,
      CORRIDOR_CAMERA.far,
    );
    this.camera.position.set(0, CORRIDOR_CAMERA.height, 0);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(VIEWPORT.width, VIEWPORT.height, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    host.appendChild(this.renderer.domElement);

    this.ambientLight = new THREE.AmbientLight(0x222c38, 0.42);
    this.scene.add(this.ambientLight);

    this.fillLight = new THREE.PointLight(0x93a8bc, 0.38, 60, 1.5);
    this.camera.add(this.fillLight);
    this.fillLight.position.set(0, -0.1, -0.4);

    this.flashlight = new THREE.SpotLight(0xfff1dc, 3.4, 34, Math.PI / 4.4, 0.62, 1.25);
    this.flashlight.position.set(0.18, 1.48, 0.1);
    this.flashTarget = new THREE.Object3D();
    this.flashTarget.position.set(0, 1.4, -10);
    this.scene.add(this.flashTarget);
    this.flashlight.target = this.flashTarget;
    this.scene.add(this.flashlight);

    this.muzzleLight = new THREE.PointLight(0xffb74d, 0, 10, 2);
    this.scene.add(this.muzzleLight);

    const lampA = new THREE.PointLight(0x7ca39a, 0.55, 11, 1.8);
    lampA.position.set(0, 3.15, -10);
    if (this.closeCombat) {
      lampA.position.set(-1.8, 2.6, -6);
      lampA.intensity = 16;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 1.3),
        new THREE.MeshBasicMaterial({ color: 0xc6fff0 }));
      strip.position.set(-2.52, 2.72, -6);
      this.scene.add(strip);
    }
    this.scene.add(lampA);

    this.cornerLamp = new THREE.PointLight(0xef4444, 0.85, 13, 1.7);
    this.cornerLamp.position.set(0, 3.15, this.closeCombat ? -11 : -21);
    this.scene.add(this.cornerLamp);

    const lampB = new THREE.PointLight(0x7ca39a, 0.65, 13, 1.8);
    lampB.position.set(12, 3.15, -21);
    this.scene.add(lampB);

    this.shadowTexture = this.makeShadowDiscTexture();
    this.enemyGeometry = new THREE.PlaneGeometry(1, 1);

    this.buildCorridor();
    this.loadSprites();
  }

  private makeProceduralTexture(kind: 'floor' | 'wall' | 'ceil'): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('无法创建走廊纹理画布');

    if (kind === 'floor') {
      g.fillStyle = '#24292e';
      g.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 64) {
        for (let x = 0; x < 256; x += 64) {
          const v = 32 + ((x * 7 + y * 13) % 14);
          g.fillStyle = `rgb(${v},${v + 3},${v + 5})`;
          g.fillRect(x + 2, y + 2, 60, 60);
        }
      }
      for (let i = 0; i < 650; i++) {
        g.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,0.22)' : 'rgba(130,115,95,0.08)';
        g.fillRect(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 14, 3 + Math.random() * 10);
      }
    } else if (kind === 'wall') {
      g.fillStyle = '#404542';
      g.fillRect(0, 0, 256, 146);
      g.fillStyle = '#263834';
      g.fillRect(0, 146, 256, 110);
      g.fillStyle = '#182422';
      g.fillRect(0, 144, 256, 6);
      g.strokeStyle = 'rgba(0,0,0,0.38)';
      g.lineWidth = 2;
      for (let y = 150; y < 256; y += 26) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(256, y);
        g.stroke();
      }
      for (let x = 0; x < 256; x += 32) {
        g.beginPath();
        g.moveTo(x, 150);
        g.lineTo(x, 256);
        g.stroke();
      }
      for (let i = 0; i < 420; i++) {
        g.fillStyle = Math.random() > 0.14 ? 'rgba(12,15,14,0.16)' : 'rgba(95,20,18,0.22)';
        g.fillRect(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 18, 8 + Math.random() * 28);
      }
    } else {
      g.fillStyle = '#191d22';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.lineWidth = 3;
      g.strokeRect(4, 4, 248, 120);
      g.strokeRect(4, 132, 248, 120);
      for (let i = 0; i < 280; i++) {
        g.fillStyle = 'rgba(0,0,0,0.2)';
        g.fillRect(Math.random() * 256, Math.random() * 256, 8, 8);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    this.baseTextures.push(tex);
    return tex;
  }

  private makeShadowDiscTexture(): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('无法创建阴影纹理画布');
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(0,0,0,0.78)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }

  private addSurface(
    w: number,
    h: number,
    baseTex: THREE.Texture,
    repX: number,
    repY: number,
    pos: [number, number, number],
    rot: [number, number, number],
  ): THREE.Mesh {
    const t = baseTex.clone();
    t.needsUpdate = true;
    t.repeat.set(repX, repY);
    const mat = new THREE.MeshLambertMaterial({ map: t });
    if (this.closeCombat && pos[1] === 0) {
      mat.color.multiplyScalar(2.5);
      mat.emissive.setHex(0x121618);
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    this.scene.add(mesh);
    return mesh;
  }

  private buildCorridor(): void {
    const floorTex = this.makeProceduralTexture('floor');
    const wallTex = this.makeProceduralTexture('wall');
    const ceilTex = this.makeProceduralTexture('ceil');
    const CW = CORRIDOR_CAMERA.corridorHalfWidth * 2;
    const CH = CORRIDOR_CAMERA.ceilingHeight;

    // A segment: x in [-2.6, 2.6], z in [3, -23.6]
    this.addSurface(CW, 26.6, floorTex, 2.2, 11, [0, 0, -10.3], [-Math.PI / 2, 0, 0]);
    this.addSurface(CW, 26.6, ceilTex, 2, 10, [0, CH, -10.3], [Math.PI / 2, 0, 0]);
    this.addSurface(26.6, CH, wallTex, 10, 1, [-CW / 2, CH / 2, -10.3], [0, Math.PI / 2, 0]);
    this.addSurface(21.4, CH, wallTex, 8, 1, [CW / 2, CH / 2, -7.7], [0, -Math.PI / 2, 0]);
    this.addSurface(CW, CH, wallTex, 2, 1, [0, CH / 2, 3.0], [0, Math.PI, 0]);

    // Green EXIT door behind the player (seen after the 180 turn)
    const exitGroup = new THREE.Group();
    exitGroup.position.set(0, 0, 2.94);
    const addExitPlate = (w: number, h: number, color: number, x: number, y: number, z: number) => {
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false }),
      );
      plate.position.set(x, y, z);
      exitGroup.add(plate);
      return plate;
    };
    addExitPlate(2.14, 2.82, 0x0c1615, 0, 1.4, -0.01);
    addExitPlate(1.8, 2.48, 0x0a4a3a, 0, 1.25, 0);
    addExitPlate(0.68, 1.02, 0x0c3b2f, -0.38, 1.5, 0.01);
    addExitPlate(0.68, 1.02, 0x0c3b2f, 0.38, 1.5, 0.01);
    addExitPlate(0.045, 2.45, 0x05291f, 0, 1.25, 0.014);
    addExitPlate(0.16, 0.055, 0x9fe8cf, -0.15, 1.08, 0.02);
    addExitPlate(0.16, 0.055, 0x9fe8cf, 0.15, 1.08, 0.02);

    const signCanvas = document.createElement('canvas');
    signCanvas.width = 256;
    signCanvas.height = 72;
    const signCtx = signCanvas.getContext('2d');
    if (signCtx) {
      signCtx.fillStyle = '#052e24';
      signCtx.fillRect(0, 0, 256, 72);
      signCtx.fillStyle = '#34d399';
      signCtx.font = 'bold 38px "Segoe UI", "Microsoft YaHei", sans-serif';
      signCtx.textAlign = 'center';
      signCtx.textBaseline = 'middle';
      signCtx.fillText('EXIT 撤离口', 128, 38);
    }
    const signTex = new THREE.CanvasTexture(signCanvas);
    const exitSign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 0.32),
      new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide, fog: false }),
    );
    exitSign.position.set(0, 2.78, 0.04);
    exitGroup.add(exitSign);
    exitGroup.rotation.y = Math.PI;
    this.scene.add(exitGroup);

    const exitLight = new THREE.PointLight(0x10b981, 0.9, 6, 1.8);
    exitLight.position.set(0, 2.5, 2.2);
    this.scene.add(exitLight);

    // B segment: right turn along +X, x in [-2.6, 24.6], z in [-18.4, -23.6]
    this.addSurface(27.2, CW, floorTex, 11, 2.2, [11.0, 0, -21], [-Math.PI / 2, 0, 0]);
    this.addSurface(27.2, CW, ceilTex, 10, 2, [11.0, CH, -21], [Math.PI / 2, 0, 0]);
    this.addSurface(27.2, CH, wallTex, 10, 1, [11.0, CH / 2, -23.6], [0, 0, 0]);
    this.addSurface(22, CH, wallTex, 8, 1, [13.6, CH / 2, -18.4], [0, Math.PI, 0]);
    this.addSurface(CW, CH, wallTex, 2, 1, [24.6, CH / 2, -21], [0, -Math.PI / 2, 0]);

    const pillarMat = new THREE.MeshLambertMaterial({ color: 0x2a3138 });
    const pipeMat = new THREE.MeshLambertMaterial({ color: 0x3a2c26 });
    for (const z of [-5, -11, -17]) {
      for (const side of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.32, CH, 0.36), pillarMat);
        p.position.set(side * (CW / 2 - 0.14), CH / 2, z);
        this.scene.add(p);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(CW, 0.22, 0.26), pillarMat);
      beam.position.set(0, CH - 0.11, z);
      this.scene.add(beam);
    }
    const pipeA = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 25, 8), pipeMat);
    pipeA.rotation.x = Math.PI / 2;
    pipeA.position.set(-2.2, CH - 0.34, -10.5);
    this.scene.add(pipeA);

    for (const x of [7, 14, 20]) {
      for (const zOff of [-18.54, -23.46]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.36, CH, 0.32), pillarMat);
        p.position.set(x, CH / 2, zOff);
        this.scene.add(p);
      }
    }
  }

  private sliceFivePoseTextures(img: HTMLImageElement): THREE.Texture[] {
    const frames: THREE.Texture[] = [];
    const fw = Math.floor(img.width / SPRITE_POSE_COUNT);
    const fh = img.height;
    for (let i = 0; i < SPRITE_POSE_COUNT; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = fw;
      canvas.height = fh;
      const g = canvas.getContext('2d');
      if (!g) throw new Error('无法创建立绘切片画布');
      g.clearRect(0, 0, fw, fh);
      g.drawImage(img, i * fw, 0, fw, fh, 0, 0, fw, fh);
      const tex = new THREE.CanvasTexture(canvas);
      if (this.closeCombat) tex.encoding = THREE.sRGBEncoding;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      frames.push(tex);
    }
    return frames;
  }

  hasArt(id: string): boolean {
    return !!this.spriteFrames[resolveEnemySpriteKey(id, art)];
  }

  private loadSprites(): void {
    for (const [key, url] of Object.entries(art)) {
      const img = new Image();
      img.onload = () => {
        if (this.disposed) return;
        try {
          this.spriteFrames[key] = this.sliceFivePoseTextures(img);
        } catch {
          this.spriteFrames[key] = null;
        }
      };
      img.src = url;
      this.loadedImages.push(img);
    }
  }

  private createEnemyMaterial(
    map: THREE.Texture | null,
    lit: boolean,
  ): EnemyMaterial {
    const params = {
      map,
      transparent: true,
      alphaTest: 0.08,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
    };
    return lit
      ? new THREE.MeshLambertMaterial({ ...params, emissive: 0x000000 })
      : new THREE.MeshBasicMaterial(params);
  }

  private ensureSprite(enemy: CombatEnemy): EnemySprite {
    const existing = this.sprites.get(enemy.uid);
    if (existing) return existing;

    const spriteKey = resolveEnemySpriteKey(enemy.archetypeId, art);
    const group = new THREE.Group();
    const material = this.createEnemyMaterial(null, this.litBillboards);
    const mesh = new THREE.Mesh(this.enemyGeometry, material);
    mesh.frustumCulled = false;
    group.add(mesh);

    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTexture,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    const shadow = new THREE.Mesh(this.enemyGeometry, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.frustumCulled = false;
    shadow.renderOrder = -1;
    group.add(shadow);

    this.camera.add(group);
    const sprite: EnemySprite = {
      uid: enemy.uid,
      spriteKey,
      group,
      mesh,
      shadow,
      material,
      pose: -1,
    };
    this.sprites.set(enemy.uid, sprite);
    return sprite;
  }

  private rebuildSpriteMaterial(sprite: EnemySprite): void {
    const old = sprite.material;
    const frames = this.spriteFrames[sprite.spriteKey];
    const tex = frames && sprite.pose >= 0 ? frames[sprite.pose] ?? null : null;
    const next = this.createEnemyMaterial(tex, this.litBillboards);
    sprite.material = next;
    sprite.mesh.material = next;
    old.dispose();
  }

  private applySpriteTint(sprite: EnemySprite, color: number, emissive: number): void {
    sprite.material.color.setHex(color);
    if (sprite.material instanceof THREE.MeshLambertMaterial) {
      sprite.material.emissive.setHex(emissive);
    }
  }

  private syncEnemies(engine: DepthCombatEngine): void {
    const live = new Set<string>();
    const showSprites =
      engine.player.facing === 'FRONT' && engine.player.state !== 'TURNING_180';

    for (const e of engine.enemies) {
      if (e.state === 'DEAD' || e.state === 'LATCHED') continue;
      live.add(e.uid);
      const sprite = this.ensureSprite(e);
      if (!showSprites) {
        sprite.group.visible = false;
        continue;
      }

      const arch = engine.getArchetype(e.archetypeId);
      const pose = e.state === 'ATTACK_ACTIVE' && e.attackDealt ? 0 : resolveEnemyPose(e.state);
      const anchorPoint = headAnchors[sprite.spriteKey]?.[pose];
      const hitRect = engine.screenRect(e);
      let rect = hitRect;
      if (usesFullHeightPose(e)) {
        const scale = rect.scale;
        const w = arch.widthBase * scale;
        const h = arch.heightBase * scale;
        rect = { ...rect, w, h, y: rect.footY - h };
      }
      const screenRect: BillboardScreenRect = anchorPoint && e.anchor === 'FLOOR'
        ? alignFrame(hitRect, engine.getHitboxes(arch).HEAD, anchorPoint) : {
        centerX: rect.centerX,
        centerY: rect.y + rect.h * 0.5,
        footY: rect.footY,
        widthPx: rect.w,
        heightPx: rect.h,
      };
      const anchor: DepthEnemyAnchor = e.anchor;
      const placement = computeBillboardPlacement(screenRect, e.depth, anchor);

      // The projected rectangle already includes optical zoom.
      const zoom = this.camera.zoom;
      placement.localX /= zoom;
      placement.localY /= zoom;
      placement.floorLocalY /= zoom;
      placement.width /= zoom;
      placement.height /= zoom;
      sprite.group.visible = true;
      sprite.group.position.set(placement.localX, placement.localY, -placement.depth);
      sprite.mesh.scale.set(placement.width, placement.height, 1);

      // Shadow disc sits on the camera-local floor line beneath the feet.
      const showShadow = anchor === 'FLOOR';
      sprite.shadow.visible = showShadow;
      if (showShadow) {
        const s = placement.width * 1.05;
        sprite.shadow.scale.set(s, s, 1);
        sprite.shadow.position.set(0, placement.floorLocalY - placement.localY, 0);
      }

      // 5-pose frame selection + async sprite availability
      const frames = this.spriteFrames[sprite.spriteKey];

      if (frames && frames[pose]) {
        sprite.mesh.visible = true;
        if (sprite.pose !== pose || sprite.material.map !== frames[pose]) {
          sprite.pose = pose;
          sprite.material.map = frames[pose];
          sprite.material.needsUpdate = true;
        }
      } else {
        sprite.mesh.visible = false;
      }

      // Keep the body centered on the shared hit rectangle during the swing.
      const step = e.state === 'APPROACH' ? Math.sin(e.walkPhase) : 0;
      const flinch = e.state === 'FLINCH' ? e.stateTimer / 0.24 : 0;
      const shake = this.closeCombat && e.hitFlash > 0 ? Math.sin(e.hitFlash * 110) * e.hitFlash * 0.12 : 0;
      sprite.mesh.position.set(shake, Math.abs(step) * placement.height * 0.012, 0);
      sprite.mesh.rotation.z = step * 0.018 - flinch * 0.065;

      // Texture tint for hit flash, parry cue, windup and archetype accents.
      let baseTint = 0xffffff;
      if (e.archetypeId === 'thrower') baseTint = 0xdcc4ee;
      if (e.archetypeId === 'latcher') baseTint = 0xb6e0c2;
      let color = baseTint;
      let emissive = 0x000000;
      if (e.hitFlash > 0) {
        color = 0xffffff;
        emissive = this.closeCombat ? 0xe8ddc9 : 0x8a4a4a;
      } else if (e.state === 'PARRY_WINDOW') {
        color = e.isSpecialAttack ? 0xff7159 : 0xd0ffff;
        emissive = e.isSpecialAttack ? 0x993314 : 0x0088aa;
      } else if (e.state === 'WINDUP' || e.state === 'ATTACK_ACTIVE') {
        color = this.litBillboards ? 0xffe2c4 : 0xffd9b8;
        emissive = this.closeCombat && e.state === 'WINDUP' ? (e.stateTimer < 0.2 ? 0xb63a09 : 0x592106) : 0x1a0d00;
      } else if (
        e.state === 'STAGGER_HEAD' ||
        e.state === 'STAGGER_KNEE' ||
        e.state === 'STAGGER_PARRIED'
      ) {
        color = 0xfff0b8;
        emissive = 0x221800;
      } else if (this.highContrast) {
        color = 0xffffff;
        emissive = 0x1e2836;
      }
      if (this.closeCombat && e.state === 'ATTACK_ACTIVE') emissive = 0x612b12;
      this.applySpriteTint(sprite, color, emissive);
      if (this.closeCombat) sprite.material.color.multiplyScalar(0.45);

      // Painter's order: farther enemies first, nearest last (depthTest is off).
      const depthOrder = 10 + Math.round((100 - clamp(e.depth, 0, 100)) * 6);
      sprite.mesh.renderOrder = depthOrder;
    }

    for (const [uid, sprite] of this.sprites) {
      if (live.has(uid)) continue;
      this.camera.remove(sprite.group);
      sprite.material.dispose();
      const shadowMat = sprite.shadow.material;
      if (Array.isArray(shadowMat)) {
        for (const m of shadowMat) m.dispose();
      } else {
        shadowMat.dispose();
      }
      this.sprites.delete(uid);
    }
  }

  private updateCamera(engine: DepthCombatEngine, dt: number): void {
    const p = engine.player;
    const railActive = engine.sceneState === 'RAIL_MOVE' && engine.railDuration > 0;
    let railTarget = this.railOffset;
    if (railActive) {
      const prog = clamp(engine.railElapsed / engine.railDuration, 0, 1);
      railTarget = -Math.pow(prog, 0.85) * 2.4;
    }
    this.railOffset += (railTarget - this.railOffset) * Math.min(1, dt * 6);

    let yaw = 0;
    if (p.state === 'TURNING_180') {
      const prog = clamp(1 - p.stateTimer / 0.32, 0, 1);
      const ease = prog * prog * (3 - 2 * prog);
      yaw = p.facing === 'FRONT' ? Math.PI * (1 - ease) : Math.PI * ease;
    } else if (p.facing === 'BACK') {
      yaw = Math.PI;
    }

    let bob = Math.sin(engine.time * 1.9) * 0.012;
    if (railActive) {
      bob = Math.sin(engine.time * 11) * 0.03;
    } else if (p.isRetreating) {
      bob = Math.sin(engine.time * 16) * 0.05;
    }

    this.camera.position.set(clamp(engine.x + engine.shoulder * Math.cos(yaw), -2.3, 2.3), CORRIDOR_CAMERA.height + bob, this.railOffset);
    this.camera.rotation.order = 'YXZ';
    const aim = engine.aimView;
    if (aim) {
      this.camera.position.set(engine.cameraX, CORRIDOR_CAMERA.height, 0);
      this.camera.zoom = aim.zoom;
      this.camera.updateProjectionMatrix();
    }
    this.camera.rotation.set(-(aim?.pitch ?? 0), yaw - (aim?.yaw ?? 0), 0);
  }

  private updateLights(engine: DepthCombatEngine, dt: number): void {
    this.camera.updateMatrixWorld();
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);

    this.flashlight.position
      .copy(this.camera.position)
      .addScaledVector(camRight, 0.22)
      .addScaledVector(camUp, -0.18)
      .addScaledVector(camDir, 0.08);
    this.muzzleLight.position.copy(this.flashlight.position).addScaledVector(camDir, 0.6);

    const ndcX = (engine.input.mouseX / VIEWPORT.width) * 2 - 1;
    const ndcY = -(engine.input.mouseY / VIEWPORT.height) * 2 + 1;
    const aimDir = camDir
      .clone()
      .addScaledVector(camRight, ndcX * 0.58)
      .addScaledVector(camUp, ndcY * 0.36)
      .normalize();
    const targetGoal = this.camera.position.clone().addScaledVector(aimDir, 12);
    if (!this.flashInitialized) {
      this.flashTarget.position.copy(targetGoal);
      this.flashInitialized = true;
    } else {
      this.flashTarget.position.lerp(targetGoal, Math.min(1, dt * 16));
    }

    this.flashlight.intensity = this.highContrast ? 4.4 : 3.4;
    this.ambientLight.intensity = this.highContrast ? 0.75 : 0.42;
    this.fillLight.intensity = this.highContrast ? 0.85 : 0.38;
    this.fog.density = this.highContrast ? 0.045 : 0.068;
    if (this.closeCombat) {
      this.ambientLight.intensity = 0.24;
      this.flashlight.intensity = 7;
      this.flashlight.angle = Math.PI / 6;
      this.fog.density = 0.095;
    }
    this.cornerLamp.intensity = (this.closeCombat ? 22 : 1) * (0.65 + 0.35 * Math.sin(engine.time * 4.5));

    if (this.closeCombat) {
      this.flashRemaining = engine.stats.shotsFired > this.lastShotsFired
        ? 0.06 : Math.max(0, this.flashRemaining - dt);
      this.lastShotsFired = engine.stats.shotsFired;
      this.muzzleLight.intensity = 140 * this.flashRemaining;
    } else if (engine.stats.shotsFired > this.lastShotsFired) {
      this.lastShotsFired = engine.stats.shotsFired;
      this.muzzleLight.intensity = engine.player.weaponId === 'shotgun' ? 5.5 : 3.2;
    } else if (this.muzzleLight.intensity > 0) {
      this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 38);
    }
  }

  private readonly actor = new THREE.Group();
  private readonly shields: THREE.Group[] = [];
  private box(parent: THREE.Group, color: number, x: number, y: number, z: number,
    w: number, h: number, length: number) {
    const block = new THREE.Mesh(new THREE.BoxGeometry(w, h, length),
      new THREE.MeshLambertMaterial({ color, transparent: true }));
    block.renderOrder = parent === this.actor ? 800 : 700;
    block.position.set(x, y, z);
    parent.add(block);
    return block;
  }

  private updateShoulder(engine: DepthCombatEngine, dt: number) {
    const a = this.actor;
    if (!a.parent) {
      this.camera.add(a);
      this.box(a, 0x702e32, 0, 0, 0, .46,.62,.29);
      this.box(a, 0x342424, 0,.44,0,.245,.29,.25);
      this.box(a, 0x281d20, -.04,.29,.16,.13,.31,.14).rotation.x = -.44;
      this.box(a, 0x302d31, 0,-.23,.15,.48,.1,.055);
      this.box(a, 0x953f42, .25,.13,-.24,.16,.17,.62);
      this.box(a, 0x822e31,-.12,.1,-.25,.15,.16,.65).rotation.y = -.62;
      this.box(a, 0x212831, .25,.19,-.65,.094,.13,.33);
      this.box(a, 0x41383a, 0,.085,.16,.34,.34,.11);
      this.box(a, 0xc0a47d, 0,.11,.222,.17,.045,.01);
      for (const side of [-1,1]) this.box(a, 0x292c37, side*.13,-.6,0,.2,.64,.22);
      // Tapered hair, collar, shoulder seams, webbing and belt pouches.
      this.box(a,0x44282a,0,.56,-.015,.2,.095,.211);
      this.box(a,0x2a1a20,0,.4,.137,.118,.09,.075);
      this.box(a,0x201c24,0,.26,.045,.395,.09,.295);
      for (const sign of [-1, 1]) {
        this.box(a,0x67232c,sign*.21,.134,.013,.128,.206,.249).rotation.z = sign*.18;
        this.box(a,0x191d24,sign*.14,.079,.21,.044,.436,.029).rotation.z = sign*-.13;
        this.box(a,0xb3a391,sign*.145,.061,.232,.058,.03,.018);
        this.box(a,0x2a272b,sign*.155,-.183,.197,.127,.127,.064);
        this.box(a,0x6c5348,sign*.155,-.149,.233,.119,.039,.016);
      }
      this.box(a,0x282329,0,-.06,.231,.231,.053,.021);
      this.box(a,0x161922,.25,.15,-.54,.135,.142,.17);
    }
    const p = engine.player;
    const anim = getCombatAnimationState(engine);
    const lean = engine.dodgeTime * engine.dashDirection;
    const moving = engine.leftHeld !== engine.rightHeld;
    const step = moving ? Math.sin(engine.stride) : 0;
    const y = (engine.hidden ? -.98 : -.53) + Math.abs(step) * .047 + anim.breath * .01;
    a.position.y += (y - a.position.y) * Math.min(1, dt * 20);
    a.position.x = -engine.shoulder + lean * .32 + anim.recoilYaw * .8;
    const kick = anim.melee.pose;
    a.position.z = -2.05 - 2.1 * kick + anim.recoil * .08;
    a.position.y += kick * .09;
    a.children[2].rotation.z = .17 + lean + Math.sin(engine.time*8) * .05;
    a.rotation.z = -lean - step * .045;
    a.children[9].rotation.z = step * .5;
    a.children[10].rotation.z = -step * .5;
    // Fade the near silhouette when an enemy moves behind the shoulder.
    const obscured = anim.shoulderOccluded;
    for (const part of a.children) {
      const mesh = part as THREE.Mesh<THREE.BoxGeometry, THREE.MeshLambertMaterial>;
      mesh.material.opacity = obscured && !engine.hidden ? .38 : 1;
    }
    a.rotation.y = (480 - engine.input.mouseX) * .00065 + anim.recoilYaw * .6;
    a.children[4].rotation.x = p.state === 'GUARDING' ? 1 : (290 - engine.input.mouseY) * .001 + anim.recoilPitch * .5;
    a.children[6].visible = p.state !== 'GUARDING' && anim.reload < .15;
    a.children[9].rotation.x = p.state === 'MELEE_EXECUTION' ? 1.4 * anim.melee.pose : 0;
    a.children[10].rotation.x = -anim.reload * .5;
    this.shields.forEach(group => group.visible = false);
    if (p.facing !== 'FRONT' || engine.sceneState !== 'COMBAT_LOCK') return;
    engine.covers.forEach((c, i) => {
      if (!c.hp) return;
      let group = this.shields[i];
      if (!group) {
        group = new THREE.Group();
        this.shields.push(group);
        this.camera.add(group);
        const tint = c.kind === 'trap' ? 0xb65226 : c.kind === 'supply' ? 0x906439 : 0x496066;
        this.box(group,tint,0,0,0,1.18,.95,.26);
        if (c.kind === 'trap') {
          this.box(group,0xffb63d,0,.02,.16,.12,.4,.05).rotation.z = -.5;
          this.box(group,0xffb63d,.052,-.16,.16,.075,.19,.05).rotation.z = .54;
        } else if (c.kind === 'supply') {
          this.box(group,0xb68d56,0,0,.16,.099,1.15,.033).rotation.z = -.81;
          this.box(group,0xb68d56,0,0,.16,.099,1.15,.033).rotation.z = .81;
        } else {
          for (let n=-2; n<=2; n++) this.box(group,0x627578,n*.164,0,.144,.115,.77,.038);
        }
        for (const sign of [-1,1]) {
          this.box(group,0x242c33,sign*.44,0,.15,.075,1,.08);
          this.box(group,0x808789,0,sign*.45,.15,1.23,.065,.07);
        }
      }
      group.visible = true;
      group.position.set(c.x - engine.x - engine.shoulder,-1.12,-3.55);
      group.rotation.z = c.hp < c.max * .4 ? -.09 : 0;
    });
  }

  render(engine: DepthCombatEngine, dt: number, view?: ViewTransform): void {
    if (this.disposed) return;
    const safeDt = clamp(dt, 0, 0.1);

    this.updateCamera(engine, safeDt);
    this.updateLights(engine, safeDt);
    this.syncEnemies(engine);
    if (!this.closeCombat) this.updateShoulder(engine, safeDt);

    if (view) {
      const tx = screenToViewPercentX(view.shakeX);
      const ty = screenToViewPercentY(view.shakeY);
      this.host.style.transform = `translate(${tx}%, ${ty}%) scale(${view.zoom.toFixed(4)})`;
    }

    this.renderer.render(this.scene, this.camera);
  }

  renderTrack(x:number,y:number,flash:number): void {
    const aspect=this.host.clientWidth/Math.max(1,this.host.clientHeight);
    if(aspect!==this.camera.aspect){
      this.camera.aspect=aspect;
      this.camera.updateProjectionMatrix();
    }
    const span=10*Math.tan(this.camera.fov*Math.PI/360);
    this.flashTarget.position.set((2*x-1)*span*aspect,this.camera.position.y+(1-2*y)*span,-10);
    this.ambientLight.intensity = 1.1;
    this.flashlight.angle=.34;
    this.flashlight.intensity = 24;
    this.muzzleLight.position.set(0,1,-1);
    this.muzzleLight.intensity=flash*14;
    this.renderer.render(this.scene, this.camera);
  }

  setBillboardLit(lit: boolean): void {
    this.litBillboards = lit;
    for (const sprite of this.sprites.values()) {
      this.rebuildSpriteMaterial(sprite);
    }
  }

  setPs1Filter(enabled: boolean): void {
    this.ps1Active = enabled;
    this.host.classList.toggle('pixelated', enabled);
    if (enabled) {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(384, 232, false);
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(VIEWPORT.width, VIEWPORT.height, false);
    }
  }

  setAccessibility(opts: CorridorAccessibilityOptions): void {
    this.highContrast = Boolean(opts.highContrast);
    this.ambientLight.intensity = this.highContrast ? 0.75 : 0.42;
    this.fillLight.intensity = this.highContrast ? 0.85 : 0.38;
    this.flashlight.intensity = this.highContrast ? 4.4 : 3.4;
    this.fog.density = this.highContrast ? 0.045 : 0.068;
  }

  get isPs1Active(): boolean {
    return this.ps1Active;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const img of this.loadedImages) {
      img.onload = null;
      img.onerror = null;
    }
    this.loadedImages.length = 0;

    for (const sprite of this.sprites.values()) {
      this.camera.remove(sprite.group);
      sprite.material.dispose();
      const shadowMat = sprite.shadow.material;
      if (Array.isArray(shadowMat)) {
        for (const m of shadowMat) m.dispose();
      } else {
        shadowMat.dispose();
      }
    }
    this.sprites.clear();

    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!mat) return;
      const list = Array.isArray(mat) ? mat : [mat];
      for (const m of list) {
        const withMap = m as THREE.Material & { map?: THREE.Texture | null };
        if (withMap.map) withMap.map.dispose();
        m.dispose();
      }
    });
    this.enemyGeometry.dispose();
    this.shadowTexture.dispose();
    for (const tex of this.baseTextures) tex.dispose();
    for (const key of Object.keys(this.spriteFrames)) {
      const frames = this.spriteFrames[key];
      if (frames) {
        for (const tex of frames) tex.dispose();
        this.spriteFrames[key] = null;
      }
    }

    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.host.style.transform = '';
    this.host.classList.remove('pixelated');
  }
}
