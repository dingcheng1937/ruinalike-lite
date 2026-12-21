import * as THREE from 'three';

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
 * Drives forward-pressure camera push/FOV tightening, breathing sway,
 * recoil kick, muzzle wall flash, directional hit shake and parry flash.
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
  private disposed = false;
  private smoothedLightX = 0.5;
  private smoothedLightY = 0.45;
  private smoothedZ = 0;
  private smoothedFov = 58;
  private seedRand = 1337;

  constructor(host: HTMLElement) {
    if (!webglSupported()) {
      throw new Error('WebGL 不可用');
    }
    this.host = host;

    this.scene.background = new THREE.Color(0x06080b);
    this.fog = new THREE.FogExp2(0x06080b, 0.088);
    this.scene.fog = this.fog;

    const w = Math.max(320, host.clientWidth || 1180);
    const h = Math.max(180, host.clientHeight || 580);

    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.1, 48);
    this.camera.position.set(0, 1.56, 0);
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
    this.renderer.toneMappingExposure = 1.08;
    const dom = this.renderer.domElement;
    dom.style.width = '100%';
    dom.style.height = '100%';
    dom.style.display = 'block';
    host.appendChild(dom);

    // Cold moody RE2R base lighting
    this.ambientLight = new THREE.AmbientLight(0x283440, 0.36);
    this.scene.add(this.ambientLight);

    // Player flashlight tracking aim/pointer
    this.flashlight = new THREE.SpotLight(0xfff0d8, 4.6, 28, Math.PI / 4.2, 0.68, 1.35);
    this.flashlight.position.set(0.16, 1.44, 0.08);
    this.flashTarget = new THREE.Object3D();
    this.flashTarget.position.set(0, 1.35, -10);
    this.scene.add(this.flashTarget);
    this.flashlight.target = this.flashTarget;
    this.scene.add(this.flashlight);

    // Gunfire muzzle flash lighting up wet walls and tiled floor
    this.muzzleLight = new THREE.PointLight(0xffb454, 0, 14, 1.6);
    this.muzzleLight.position.set(0.28, 1.32, -0.65);
    this.scene.add(this.muzzleLight);

    // Crisp cold-silver parry bounce
    this.parryLight = new THREE.PointLight(0x9be7ff, 0, 12, 1.5);
    this.parryLight.position.set(0, 1.5, -1.2);
    this.scene.add(this.parryLight);

    // Faint crimson emergency wash at the far end of the corridor
    this.redAlarmLight = new THREE.PointLight(0xd9382e, 1.35, 16, 1.5);
    this.redAlarmLight.position.set(0, 2.75, -19.5);
    this.scene.add(this.redAlarmLight);

    this.buildCorridor();
  }

  private rand(): number {
    this.seedRand = (this.seedRand * 16807) % 2147483647;
    return (this.seedRand - 1) / 2147483646;
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private createFloorTexture(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
    const size = 512;
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    const c = colorCanvas.getContext('2d')!;

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const r = roughCanvas.getContext('2d')!;

    // Base grout
    c.fillStyle = '#0e1114';
    c.fillRect(0, 0, size, size);
    r.fillStyle = '#c8c8c8'; // rough dry grout
    r.fillRect(0, 0, size, size);

    // Checkered worn RPD tiles (8x8 per tile sheet)
    const step = 64;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const dark = ((x / step) + (y / step)) % 2 === 0;
        const jitter = Math.floor((this.rand() - 0.5) * 14);
        const base = dark ? 28 + jitter : 52 + jitter;
        c.fillStyle = `rgb(${base}, ${base + 3}, ${base + 6})`;
        c.fillRect(x + 2, y + 2, step - 4, step - 4);

        // Tile roughness variation
        const rv = dark ? 110 + Math.floor(this.rand() * 45) : 130 + Math.floor(this.rand() * 40);
        r.fillStyle = `rgb(${rv},${rv},${rv})`;
        r.fillRect(x + 2, y + 2, step - 4, step - 4);
      }
    }

    // Grime & scuffs
    for (let i = 0; i < 480; i++) {
      const px = this.rand() * size;
      const py = this.rand() * size;
      const pw = 6 + this.rand() * 28;
      const ph = 4 + this.rand() * 18;
      c.fillStyle = this.rand() > 0.35 ? 'rgba(6,7,9,0.22)' : 'rgba(68,58,46,0.12)';
      c.fillRect(px, py, pw, ph);
    }

    // Glossy rain/water puddles (low roughness -> specular streak reflections!)
    for (let i = 0; i < 9; i++) {
      const px = this.rand() * size;
      const py = this.rand() * size;
      const rx = 38 + this.rand() * 88;
      const ry = 28 + this.rand() * 72;
      const gradR = r.createRadialGradient(px, py, rx * 0.15, px, py, rx);
      gradR.addColorStop(0, 'rgba(18,18,18,0.95)');
      gradR.addColorStop(0.65, 'rgba(34,34,34,0.8)');
      gradR.addColorStop(1, 'rgba(140,140,140,0)');
      r.fillStyle = gradR;
      r.beginPath();
      r.ellipse(px, py, rx, ry, this.rand() * Math.PI, 0, Math.PI * 2);
      r.fill();

      const gradC = c.createRadialGradient(px, py, rx * 0.1, px, py, rx);
      gradC.addColorStop(0, 'rgba(8,10,13,0.45)');
      gradC.addColorStop(1, 'rgba(8,10,13,0)');
      c.fillStyle = gradC;
      c.beginPath();
      c.ellipse(px, py, rx, ry, this.rand() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }

    const map = this.track(new THREE.CanvasTexture(colorCanvas));
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1.6, 8);
    map.encoding = THREE.sRGBEncoding;

    const roughnessMap = this.track(new THREE.CanvasTexture(roughCanvas));
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(1.6, 8);

    return { map, roughnessMap };
  }

  private createWallTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext('2d')!;

    // Upper raw aged concrete
    g.fillStyle = '#363b3e';
    g.fillRect(0, 0, size, 286);

    // Mold & subtle water streaks down upper wall
    for (let i = 0; i < 48; i++) {
      const sx = this.rand() * size;
      const sw = 4 + this.rand() * 20;
      const sh = 60 + this.rand() * 220;
      const grad = g.createLinearGradient(0, 0, 0, sh);
      grad.addColorStop(0, 'rgba(10,12,13,0.45)');
      grad.addColorStop(1, 'rgba(10,12,13,0)');
      g.fillStyle = grad;
      g.fillRect(sx, 0, sw, sh);
    }

    // Dark-green institutional wainscot lower half (RPD vibe)
    g.fillStyle = '#1e2c2a';
    g.fillRect(0, 294, size, 218);

    // Dado rail molding strip
    g.fillStyle = '#121818';
    g.fillRect(0, 282, size, 16);
    g.fillStyle = '#485254';
    g.fillRect(0, 284, size, 3);

    // Vertical paneling seams on wainscot
    g.strokeStyle = 'rgba(0,0,0,0.42)';
    g.lineWidth = 2;
    for (let x = 0; x < size; x += 64) {
      g.beginPath();
      g.moveTo(x, 298);
      g.lineTo(x, size);
      g.stroke();
    }

    // Hairline concrete cracks & grime patches
    g.strokeStyle = 'rgba(8,9,10,0.5)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 16; i++) {
      let cx = this.rand() * size;
      let cy = 30 + this.rand() * 220;
      g.beginPath();
      g.moveTo(cx, cy);
      for (let s = 0; s < 5; s++) {
        cx += (this.rand() - 0.5) * 32;
        cy += this.rand() * 28;
        g.lineTo(cx, cy);
      }
      g.stroke();
    }

    // Baseboard shadow & splash grime
    const baseGrad = g.createLinearGradient(0, 420, 0, size);
    baseGrad.addColorStop(0, 'rgba(0,0,0,0)');
    baseGrad.addColorStop(1, 'rgba(0,0,0,0.68)');
    g.fillStyle = baseGrad;
    g.fillRect(0, 420, size, 92);

    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 1);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  private createCeilingTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#15191d';
    g.fillRect(0, 0, size, size);
    g.strokeStyle = 'rgba(0,0,0,0.58)';
    g.lineWidth = 3;
    for (let y = 0; y < size; y += 64) {
      for (let x = 0; x < size; x += 64) {
        g.strokeRect(x + 2, y + 2, 60, 60);
      }
    }
    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 12);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  private buildCorridor(): void {
    const CW = 4.6;
    const CH = 3.25;
    const LEN = 26;
    const Z_CENTER = -10.5;

    const { map: floorMap, roughnessMap: floorRough } = this.createFloorTexture();
    const wallMap = this.createWallTexture();
    const ceilMap = this.createCeilingTexture();

    // Wet reflective floor
    const floorGeo = this.track(new THREE.PlaneGeometry(CW, LEN));
    const floorMat = this.track(
      new THREE.MeshStandardMaterial({
        map: floorMap,
        roughnessMap: floorRough,
        roughness: 0.72,
        metalness: 0.24,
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
        roughness: 0.92,
        metalness: 0.05,
      }),
    );
    const ceil = new THREE.Mesh(ceilGeo, ceilMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, CH, Z_CENTER);
    this.scene.add(ceil);

    // Left & right walls
    const wallGeo = this.track(new THREE.PlaneGeometry(LEN, CH));
    const wallMat = this.track(
      new THREE.MeshStandardMaterial({
        map: wallMap,
        roughness: 0.84,
        metalness: 0.08,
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

    // Far bulkhead wall + reinforced double steel door
    const endGeo = this.track(new THREE.PlaneGeometry(CW, CH));
    const endMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1a1f23,
        roughness: 0.88,
        metalness: 0.14,
      }),
    );
    const endWall = new THREE.Mesh(endGeo, endMat);
    endWall.position.set(0, CH / 2, -23.4);
    this.scene.add(endWall);

    const endDoorMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1c2529, roughness: 0.62, metalness: 0.55 }),
    );
    const endDoor = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.9, 2.38, 0.14)), endDoorMat);
    endDoor.position.set(0, 1.19, -23.34);
    this.scene.add(endDoor);

    // Structural dark concrete pilasters, ceiling cross-beams & recessed metal doors
    const pillarMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x15191d, roughness: 0.9, metalness: 0.14 }),
    );
    const doorFrameMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x0d1013, roughness: 0.78, metalness: 0.4 }),
    );
    const doorLeafMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1c2327, roughness: 0.56, metalness: 0.52 }),
    );
    const pipeMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x222021, roughness: 0.72, metalness: 0.5 }),
    );

    const pillarGeo = this.track(new THREE.BoxGeometry(0.24, CH, 0.28));
    const beamGeo = this.track(new THREE.BoxGeometry(CW, 0.18, 0.22));
    const doorFrameGeo = this.track(new THREE.BoxGeometry(0.12, 2.24, 1.08));
    const doorLeafGeo = this.track(new THREE.BoxGeometry(0.06, 2.12, 0.92));

    for (let z = -3.4; z >= -20.5; z -= 4.2) {
      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(pillarGeo, pillarMat);
        pillar.position.set(side * (CW / 2 - 0.1), CH / 2, z);
        this.scene.add(pillar);
      }
      const beam = new THREE.Mesh(beamGeo, pillarMat);
      beam.position.set(0, CH - 0.09, z);
      this.scene.add(beam);

      // Alternating recessed side steel doors between pilasters
      const doorZ = z - 2.1;
      const side = Math.abs(Math.round(z)) % 2 === 0 ? -1 : 1;
      const frame = new THREE.Mesh(doorFrameGeo, doorFrameMat);
      frame.position.set(side * (CW / 2 - 0.03), 1.12, doorZ);
      this.scene.add(frame);
      const leaf = new THREE.Mesh(doorLeafGeo, doorLeafMat);
      leaf.position.set(side * (CW / 2 - 0.05), 1.06, doorZ);
      this.scene.add(leaf);
    }

    // Subtle thin conduit pipes tucked tight into the upper-left ceiling corner
    const pipe = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.032, 0.032, LEN, 8)), pipeMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(-CW / 2 + 0.12, CH - 0.12, Z_CENTER);
    this.scene.add(pipe);

    const pipe2 = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.022, 0.022, LEN, 8)), pipeMat);
    pipe2.rotation.x = Math.PI / 2;
    pipe2.position.set(-CW / 2 + 0.2, CH - 0.16, Z_CENTER);
    this.scene.add(pipe2);

    // Fluorescent ceiling light fixtures & cold-sodium point lights
    const housingGeo = this.track(new THREE.BoxGeometry(0.32, 0.08, 1.45));
    const tubeGeo = this.track(new THREE.PlaneGeometry(0.16, 1.32));
    const housingMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1e2226, roughness: 0.7, metalness: 0.4 }),
    );
    const tubeSpecs = [
      { z: -4.2, color: 0x9ec0b8, intensity: 1.55, phase: 0.3 },
      { z: -10.2, color: 0x8db2aa, intensity: 1.25, phase: 2.1 },
      { z: -16.4, color: 0xd4a46e, intensity: 0.95, phase: 4.4 },
    ];
    for (const spec of tubeSpecs) {
      const housing = new THREE.Mesh(housingGeo, housingMat);
      housing.position.set(0, CH - 0.04, spec.z);
      this.scene.add(housing);

      const tubeMat = this.track(new THREE.MeshBasicMaterial({ color: spec.color }));
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, CH - 0.086, spec.z);
      this.scene.add(tube);

      const pt = new THREE.PointLight(spec.color, spec.intensity, 12.5, 1.6);
      pt.position.set(0, CH - 0.35, spec.z);
      this.scene.add(pt);
      this.overheadLights.push({ light: pt, base: spec.intensity, phase: spec.phase });
    }
  }

  resize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(320, Math.floor(width));
    const h = Math.max(180, Math.floor(height));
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
    const targetZ = state.withdrawing
      ? 0.42 + state.retreatRatio * 0.45
      : -pressure * 0.62 * motion;
    const targetFov = state.withdrawing
      ? 61
      : 58 - pressure * 7.5 * motion - state.recoilKick * 1.4 * motion;

    this.smoothedZ += (targetZ - this.smoothedZ) * 0.14;
    this.smoothedFov += (targetFov - this.smoothedFov) * 0.14;
    if (Math.abs(this.camera.fov - this.smoothedFov) > 0.02) {
      this.camera.fov = this.smoothedFov;
      this.camera.updateProjectionMatrix();
    }

    // Subtle handheld breathing + withdraw pull-back sway
    const breathX = Math.sin(t * 1.15) * 0.024 * motion;
    const breathY = Math.cos(t * 1.85) * 0.018 * motion;
    const stepBob = state.withdrawing ? Math.sin(t * 11.5) * 0.048 * motion : 0;

    // Multi-axis directional trauma shake when hit
    const shakeAmt = state.hitShake * state.hitShake * motion;
    const shakeX = Math.sin(t * 68) * shakeAmt * 0.11;
    const shakeY = Math.cos(t * 54) * shakeAmt * 0.08;
    const shakeRoll = Math.sin(t * 43) * shakeAmt * 0.042;

    // Crisp upward pitch kick on gunfire
    const recoilPitch = state.recoilKick * 0.042 * motion;
    const recoilYaw = Math.sin(t * 31) * state.recoilKick * 0.012 * motion;

    this.camera.position.set(breathX + shakeX, 1.56 + breathY + stepBob + shakeY, this.smoothedZ);
    this.camera.rotation.set(
      recoilPitch + (state.withdrawing ? -0.025 : 0),
      recoilYaw + (state.withdrawing ? Math.sin(t * 4.5) * 0.02 : 0),
      shakeRoll,
    );

    // Smooth mouse-tracked flashlight cone
    this.smoothedLightX += (state.lightX - this.smoothedLightX) * 0.16;
    this.smoothedLightY += (state.lightY - this.smoothedLightY) * 0.16;
    const lx = (this.smoothedLightX - 0.5) * 5.2;
    const ly = 1.56 + (0.45 - this.smoothedLightY) * 3.4;
    this.flashlight.position.set(this.camera.position.x + 0.16, this.camera.position.y - 0.14, this.camera.position.z - 0.08);
    this.flashTarget.position.set(lx, ly, this.camera.position.z - 10);

    // Flickering overhead fluorescent tubes
    for (const item of this.overheadLights) {
      const wave = Math.sin(t * 2.3 + item.phase) * Math.sin(t * 17.3 + item.phase * 2.1);
      const drop = wave > 0.88 ? 0.32 : 1.0;
      item.light.intensity = item.base * (0.86 + 0.14 * Math.sin(t * 1.4 + item.phase)) * drop;
    }

    // Muzzle flash bounces warm amber off the wet walls & floor
    this.muzzleLight.position.set(this.camera.position.x + 0.3, this.camera.position.y - 0.22, this.camera.position.z - 0.72);
    this.muzzleLight.intensity = state.muzzleFlash * 11.5;

    // Parry spark cool-steel bounce
    this.parryLight.intensity = state.parryFlash * 5.5;

    // Danger pulse intensifies far crimson emergency lamp subtly
    this.redAlarmLight.intensity = 1.25 + state.dangerIntensity * 1.65 * (0.6 + 0.4 * Math.sin(t * 6.2));

    this.renderer.render(this.scene, this.camera);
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
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.host) {
      this.host.removeChild(this.renderer.domElement);
    }
  }
}
