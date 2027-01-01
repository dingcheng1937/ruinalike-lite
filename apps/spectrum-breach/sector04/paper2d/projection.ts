import { CORRIDOR_CAMERA_SPEC } from '../../../../packages/combat-space/tactical-projection';
import type { FpsArenaEngine } from '../../../../packages/modules/depth-combat/engine/fps-arena-engine';
import {
  screenToWorld,
  worldToScreen,
  type FpsCamera,
  type FpsViewport,
} from '../../../../packages/modules/depth-combat/engine/fps-ballistics';
import type { Part } from '../../../../packages/modules/depth-combat/engine/track';
import { projectContact } from '../../../../packages/modules/depth-combat/components/fps/drill-view';
import {
  enemyToHudShape,
  hitTestWorldAll,
  sampleStab,
  type WorldEnemyLayout,
} from '../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import { smooth } from '../duel3d/easing';
import { paperMotion, sweepView } from '../duel3d/night/paper-motion';
import type { PaperAtlas } from './atlas';
import type { Anchor } from './format.ts';

type Point = { x: number; y: number };
const points: Partial<Record<Part, Anchor[]>> = {
  head: ['head', 'other'],
  legs: ['legs', 'knee', 'thigh', 'thighL', 'hip', 'hipL'],
  hand: ['hand', 'arm'],
  body: ['body'],
};

// A single cropped billboard in the S09 corridor. The floor pivot stays
// fixed even when the axe or a torn strip changes the crop width.
export function projectPaper(a: FpsArenaEngine, atlas: PaperAtlas, vp: FpsViewport, view: FpsCamera) {
  const e = a.enemies[0],
    room = a.corridor!,
    state = e.revival!;
  const motion = paperMotion(e, a.elapsedMs);
  const key = motion.blend && motion.blend.weight >= 0.5 ? motion.blend : motion;
  const frame = atlas.frameAt(key.clip, key.t);
  const { base, anchors } = frame.cel;
  const depth = Math.max(0.85, e.visualDistance);
  const x = e.lanePosition ?? 0,
    z = room.z + depth;
  const project = (y: number) => projectContact(room, { x, y, z }, a.tactical!.crouchProgress)!;
  const foot = project(0),
    top = project(CORRIDOR_CAMERA_SPEC.humanH);
  const scale = (foot.y - top.y) / (atlas.data.ppm * CORRIDOR_CAMERA_SPEC.humanH);
  const pivot = { x: project(CORRIDOR_CAMERA_SPEC.humanH / 2).x, y: foot.y };
  const actor: WorldEnemyLayout = {
    enemy: e,
    hud: enemyToHudShape(e, a),
    sheet: 'default',
    parts: e.spec.parts,
    pose: atlas.register(frame.cel),
    swayAngle: 0,
    width: base.w * scale,
    height: base.h * scale,
    x: pivot.x + (base.x + base.w / 2) * scale,
    y: pivot.y + (base.y + base.h) * scale,
  };
  const layouts = e.hp > 0 && scale > 0 ? [actor] : [];
  const local = (id: Anchor) => {
    const [u, v] = anchors[id] ?? [0, -atlas.data.ppm];
    return { x: pivot.x + scale * u, y: pivot.y + scale * v };
  };

  // Frame the fall and the sweep below the sight. Never write the added
  // offset into the player's pitch. The same camera is inverted for shots.
  const dip =
    state.phase === 'standing' ? 0 : state.phase === 'fallen' ? smooth((a.elapsedMs - state.since) / 1050) : 1;
  const low = state.phase === 'risen' ? sweepView(e, a.elapsedMs) : 0;
  const cam = {
    ...view,
    zoom: view.zoom / (1 + 0.29 * dip + 0.31 * low),
    camY: view.camY + ((dip * 0.65 + low * 0.96) * 650) / Math.max(1.55, depth),
  };
  const action = a.interaction;
  if (action && (action.kind === 'kick' || action.kind === 'finish')) {
    const point = local(action.kind === 'kick' ? 'body' : 'head');
    const weight = smooth(Math.min(action.ms / 168, (action.duration - action.ms) / 202));
    cam.camX += (point.x - cam.camX) * weight;
    cam.camY += (point.y - cam.camY) * weight;
  }
  const screen = (p: Point) => worldToScreen(p.x, p.y, vp, cam);
  const anchor = (id: Anchor) => screen(local(id));
  const unit = (p: Point) => ({ x: p.x / vp.width, y: p.y / vp.height });
  const world = (p: Point) => screenToWorld(p.x, p.y, vp, cam);
  const traceAt = ({ x, y }: Point, pierce = false) => {
    const result = hitTestWorldAll(a, atlas, x, y, pierce, true, true, vp.worldW, vp.worldH, { layouts });
    const hit = result.hits[0];
    const tag = hit && !state.eye && state.phase === 'standing' ? atlas.label(actor.pose, hit.lx, hit.ly) : 0;
    const eye = tag === 5 ? ('right' as const) : tag === 6 ? ('left' as const) : undefined;
    return { ...result, hits: hit ? [{ ...hit, eye }] : [] };
  };
  const center = { x: vp.width / 2, y: vp.height / 2 };
  const sample = (p = center) => traceAt(world(p)).hits[0];
  const visible = (uid: string, part: Part) => {
    if (!layouts.length || uid !== e.uid) return;
    const candidates = points[part] ?? [];
    const eyes: Anchor[] = ['right', 'left'];
    if (Math.abs(anchor('left').x - center.x) < Math.abs(anchor('right').x - center.x)) eyes.reverse();
    const list = part === 'head' && !state.eye ? [...eyes, ...candidates] : candidates;
    for (const id of list) {
      if (!anchors[id]) continue;
      const p = anchor(id);
      if (p.x < 4 || p.y < 4 || p.x >= vp.width - 4 || p.y >= vp.height - 4) continue;
      const hit = traceAt(local(id)).hits[0];
      if (hit?.part !== part || ((id === 'left' || id === 'right') && hit.eye !== id)) continue;
      return { ...p, ...(hit.eye && { eye: hit.eye }) };
    }
  };
  return {
    frame,
    pivot,
    scale,
    cam,
    anchor,
    screen,
    unit,
    sample,
    vp,
    x,
    z,
    visible,
    stab: () => sampleStab(a, atlas, world(center), { layouts }),
    trace: (wx: number, wy: number, pierce: boolean) => traceAt(world(worldToScreen(wx, wy, vp, view)), pierce),
    partPoint: (part: Part) => unit(visible(e.uid, part) ?? anchor(points[part]?.[0] ?? 'body')),
  };
}
