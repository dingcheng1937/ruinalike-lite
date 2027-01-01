import * as T from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { FpsRenderCanvasContext as Frame } from '../../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import type { sectorRoom } from '../../encounters';
import { wash } from '../models';

// A low-resolution planar reflection broken by the treadplate's own patina.
// Keep the source deck opaque so bolts, paint and the character's contact shadow survive.
function wetDeck(scene: T.Scene, paint: T.Texture, layout: typeof sectorRoom) {
  const { halfWidth, forwardWall, backwardLimit } = layout;
  const size = forwardWall - backwardLimit;
  const plane = new Reflector(new T.PlaneGeometry(halfWidth * 2, size), {
    textureWidth: 384, textureHeight: 216, clipBias: 0,
    shader: {
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 proj;
        varying vec2 st;
        void main() {
          st = position.xy;
          proj = textureMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse, metal;
        varying vec4 proj;
        varying vec2 st;
        void main() {
          float grit = texture2D(metal, .005 + .24 * fract(st * vec2(.57, 2.83))).r;
          float wet = texture2D(metal, .005 + .24 * fract(st * .28)).g;
          vec2 uv = proj.xy / proj.w + vec2(.006,.044) * (grit - .67);
          vec3 light = texture2D(tDiffuse, uv).rgb * .5;
          light += texture2D(tDiffuse, uv + vec2(.002,.015)).rgb * .25;
          light += texture2D(tDiffuse, uv - vec2(.002,.015)).rgb * .25;
          gl_FragColor = vec4(light * vec3(.86,.98,1.), (.24 + .54 * wet) * smoothstep(.1,.75,grit));
        }`,
    },
  });
  const mat = plane.material as T.ShaderMaterial;
  mat.uniforms.metal = { value: paint };
  mat.transparent = true;
  mat.blending = T.AdditiveBlending;
  mat.depthWrite = false;
  plane.renderOrder = -2;
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(0, .002, -(forwardWall + backwardLimit) * .5);
  scene.add(plane);
  return () => plane.getRenderTarget().dispose();
}

function rain(scene: T.Scene, scale: number) {
  const pos = new Float32Array(6 * 860 * scale);
  const tips = new Float32Array(pos.length / 3);
  for (let i = 0; i < pos.length; i += 6) {
    const x = (i % 4 ? -1 : 1) * (3.24 + ((i * 37) % 167) * .008);
    const z = 4 - ((i * 173) % 1777) * .009 * scale;
    const y = ((i * 43) % 709) * .005;
    pos.set([x, y, z, x, y, z + .036], i);
    tips[i / 3 + 1] = .081 + (i % 13) * .006;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(pos, 3));
  geometry.setAttribute('tip', new T.BufferAttribute(tips, 1));
  const mat = new T.ShaderMaterial({
    uniforms: { time: { value: 0 } }, depthWrite: false, transparent: true, blending: T.AdditiveBlending,
    vertexShader: `
      uniform float time;
      attribute float tip;
      void main() {
        vec3 p = position;
        p.y = mod(p.y - time * (3.6 + fract(p.x * 7.) * 1.6), 3.54);
        p.y += tip;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: 'void main(){ gl_FragColor = vec4(.57,.8,1.,.29); }',
  });
  scene.add(new T.LineSegments(geometry, mat));
  return { set: (t: number) => { mat.uniforms.time.value = t; },
    dispose() { geometry.dispose(); mat.dispose(); } };
}

export function lighting(renderer: T.WebGLRenderer, glb: T.Group, world: T.Scene, arms: T.Scene, layout: typeof sectorRoom, scale: number) {
  const materials = new Map<string, T.Material>();
  const subject = new Set<T.Object3D>();
  for (const name of ['Breaker', 'Operator']) glb.getObjectByName(name)?.traverse(o => subject.add(o));
  const old = new Set<T.Material>();
  const maps = new Set<T.Texture>();
  let atlas: T.Texture | undefined;
  renderer.outputEncoding = T.sRGBEncoding;
  glb.traverse(mesh => {
    if (!(mesh instanceof T.Mesh)) return;
    const original = mesh.material as T.MeshStandardMaterial;
    const name = original.name;
    if (!original.map || !mesh.geometry.getAttribute('color')) throw new Error('Missing paint on ' + mesh.name);
    maps.add(original.map);
    if (original.emissiveMap) maps.add(original.emissiveMap);
    old.add(original);
    if (!atlas) {
      atlas = original.map;
      atlas.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      atlas.encoding = T.sRGBEncoding;
    }
    const close = subject.has(mesh);
    const key = (close ? 'actor/' : 'station/') + name;
    let mat = materials.get(key);
    if (!mat) {
      // The mirror camera is below the floor. The deck's back must not
      // paint over the reflected window and ceiling lights.
      const common = { vertexColors: true, map: atlas, side: name === 'Deck' ? T.FrontSide : T.DoubleSide };
      const steel = name === 'Steel';
      if (['Neon', 'Glass', 'Glow'].includes(name)) {
        const emission = name === 'Neon' ? 3.7 : name === 'Glass' ? .96 : .82;
        mat = new T.MeshBasicMaterial({ ...common, color: new T.Color().setScalar(emission) });
      } else {
        mat = new T.MeshPhongMaterial({
          ...common, shininess: steel ? 27 : 16,
          color: close ? 0xffffff : 0x6b929f,
          specular: steel ? 0x777777 : close ? 0x191920 : 0x070b12,
        });
        // Two-colour grazing light gives the low-poly silhouettes a hard edge
        // against the windows. The station itself stays behind the fighters.
        if (close) {
          mat.onBeforeCompile = shader => {
            shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_fragment>', `
              #include <envmap_fragment>
              vec3 eyeDir = normalize(vViewPosition);
              float grazing = pow(1. - max(0., dot(normal, eyeDir)), 3.);
              vec3 rim = mix(vec3(.018,.62,.94), vec3(1.,.073,.014), smoothstep(-.42,.44,normal.x));
              outgoingLight += rim * grazing * (.24 + .63 * max(.0, normal.y + .12));
            `);
          };
        }
      }
      materials.set(key, mat);
    }
    mesh.material = mat;
  });
  old.forEach(m => m.dispose());
  maps.forEach(m => { if (m !== atlas) m.dispose(); });
  world.background = new T.Color(0x10243b);
  world.fog = new T.FogExp2(0x041729, .105);
  function key(scene: T.Scene, color: number, power: number, x: number, y: number, z: number) {
    const light = new T.DirectionalLight(color, power);
    light.position.set(x, y, z);
    scene.add(light);
  }
  for (const scene of [world, arms]) {
    scene.add(new T.HemisphereLight(0x9fc8ff, 0x542331, .26));
    key(scene, 0xffece0, 1.07, -.21, 1, .39);
    key(scene, 0x08caff, 2.45, -1, .34, -.734);
    key(scene, 0xff2108, 2.67, 1, .09, -.93);
  }
  for (const side of [-1, 1]) {
    const tint = side > 0 ? 0xff3310 : 0x2ccfff;
    for (let z = -layout.forwardWall; z <= 4; z += 4 * scale) {
      const glow = wash(world, tint, 1.42, 2.97, true);
      glow.rotation.x = 0;
      glow.rotation.y = -side * 1.25;
      glow.position.set(side * 2.82, 1.87, z + .045);
      glow.material.opacity = .69;
      glow.material.side = T.DoubleSide;
    }
    for (let z = -layout.forwardWall + scale; z <= 4; z += 2 * scale) {
      const ceiling = wash(world, 0x71efff, 1.19, 2.6, true);
      ceiling.position.set(side * 1.491, 3.166, z);
      ceiling.rotation.x = Math.PI / 2;
      ceiling.material.opacity = .73;
      const reflected = wash(world, tint, 2.47, 3.52, true);
      reflected.position.set(side * 2.69, .028, z);
      reflected.material.opacity = .3;
    }
  }
  const downpour = rain(world, scale);
  const release = wetDeck(world, atlas!, layout);
  return {
    update(f: Frame) { downpour.set(f.reducedMotion ? 0 : f.engine.elapsedMs / 1000); },
    dispose() { downpour.dispose(); release(); },
  };
}
