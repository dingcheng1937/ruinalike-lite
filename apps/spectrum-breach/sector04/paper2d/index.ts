import type { DuelScene } from '../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import { drawInteraction } from '../../../../packages/modules/depth-combat/components/fps/close-combat';
import { drawVisorWeaponDischarge } from '../../../../packages/modules/depth-combat/components/fps/slash-finisher-vfx';
import { captureContact } from '../../../../packages/modules/depth-combat/components/fps/drill-view';
import { withReview } from '../duel3d/night/review';
import { nightHud as statusHud } from '../duel3d/night/status';
import { loadAtlas, type PaperAtlas } from './atlas';
import { projectPaper } from './projection';
import '../duel3d/night/briefing.css';

export { default as NightReview } from '../duel3d/night/NightReview.vue';
export { scavengerEncounter, mutationModes } from '../duel3d/night/scavenger';
export const nightHud = (blind: boolean) => withReview(statusHud(blind));

type Ink = CanvasRenderingContext2D;
type Point = { x: number; y: number };
type Frame = Parameters<DuelScene['draw']>[1];

function poster(atlas: PaperAtlas, wall: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 900;
  const c = canvas.getContext('2d')!;
  const w = wall.naturalWidth / 2,
    h = wall.naturalHeight / 2;
  c.drawImage(wall, w + 2, h + 2, w - 4, h - 4, 0, -200, 1600, 1550);
  c.fillStyle = '#0c202b91';
  c.fillRect(0, 0, 1600, 900);
  const halo = c.createRadialGradient(1180, 384, 45, 1180, 384, 582);
  halo.addColorStop(0, '#fff4b7');
  halo.addColorStop(0.54, '#cda65970');
  halo.addColorStop(1, '#03121845');
  c.fillStyle = halo;
  c.fillRect(0, 0, 1600, 900);
  c.save();
  c.translate(1185, 1560);
  c.scale(3.6, 3.6);
  c.imageSmoothingEnabled = false;
  atlas.paint(c, atlas.frameAt(4, 0.72).cel, {});
  c.restore();
  return canvas.toDataURL('image/jpeg', 0.92);
}

function glint(c: Ink, p: Point, radius: number, strength: number) {
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.globalAlpha = strength;
  const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
  g.addColorStop(0, '#ffffeb');
  g.addColorStop(0.18, '#ffca59cd');
  g.addColorStop(1, '#ff680000');
  c.fillStyle = g;
  c.fillRect(p.x - radius, p.y - radius, 2 * radius, 2 * radius);
  c.restore();
}

function worldPass(c: Ink, f: Frame, atlas: PaperAtlas, p: ReturnType<typeof projectPaper>) {
  const { engine: a, viewport: vp } = f,
    e = a.enemies[0];
  const { cam, pivot, scale, frame } = p;
  c.save();
  c.translate(f.width / 2 + cam.shakeX, f.height / 2 + cam.shakeY);
  c.scale(vp.baseScale * cam.zoom, vp.baseScale * cam.zoom);
  c.translate(-cam.camX, -cam.camY);
  f.drillView?.draw(c, a.corridor!, a.tactical!.crouchProgress, vp, cam);
  f.drillView?.clip(c, e.visualDistance);
  if (scale > 0) {
    c.translate(pivot.x, pivot.y);
    c.scale(scale, scale);
    const shade = c.createRadialGradient(0, 0, 5, 0, 0, 145);
    shade.addColorStop(0, '#090514c9');
    shade.addColorStop(1, '#01040800');
    c.save();
    c.scale(1, 0.22);
    c.fillStyle = shade;
    c.fillRect(-150, -150, 300, 300);
    c.restore();
    c.imageSmoothingEnabled = scale * vp.baseScale * cam.zoom < 1.8;
    atlas.paint(c, frame.cel, e.revival!);
    if (e.hitFlash > 0 && e.hp > 0) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = Math.min(1, e.hitFlash) * (f.reducedMotion ? 0.08 : 0.24);
      atlas.paint(c, frame.cel, e.revival!);
      c.restore();
    }
    if (a.isEnemyInYellowWindow(e)) {
      const point = frame.cel.anchors[frame.clip === 14 ? 'palm' : 'edge']!;
      glint(c, { x: point[0], y: point[1] }, 42, f.reducedMotion ? 0.42 : 0.9);
    }
  }
  c.restore();
}

// Implement the same practice scene contract as S13 on a 2D canvas. The
// shared controller owns input, bullet spread, cover, defense and interaction.
export async function loadPaper2d(wall: HTMLImageElement, setPoster: (url: string) => void): Promise<DuelScene> {
  const atlas = await loadAtlas();
  setPoster(poster(atlas, wall));
  let last: ReturnType<typeof projectPaper> | undefined;
  let muzzle: Point = { x: 0, y: 0 };
  let debug: unknown;
  return {
    sight(a, vp, cam) {
      return projectPaper(a, atlas, vp, cam);
    },
    pick(a, vp, cam) {
      const p = vp && cam ? projectPaper(a, atlas, vp, cam) : last;
      return p?.stab() ?? {};
    },
    draw(c, f) {
      const { engine: a, width, height, impact } = f;
      const e = a.enemies[0],
        s = e.revival!;
      const p = (last = projectPaper(a, atlas, f.viewport, f.cam));
      worldPass(c, f, atlas, p);
      const edge = p.anchor('edge');
      const guarded = impact && impact.timer > 0 && (impact.kind === 'block' || impact.kind === 'parry');
      const blade = a.preciseStab && !a.parryCommitted ? a.meleePreview(p.stab(), true) : undefined;
      const gun = f.visorHands!.draw(c, f, guarded ? edge : undefined, blade);
      muzzle = drawVisorWeaponDischarge(
        c,
        width,
        height,
        f.weapon,
        f.aim,
        f.screenAim,
        a.drawFraction,
        !!a.activeAmmo?.mag,
        !!f.reducedMotion,
        true,
        gun,
      );
      const action = a.interaction;
      if (action?.kind === 'kick' || action?.kind === 'finish') {
        drawInteraction(
          c,
          a,
          width,
          height,
          p.anchor(action.kind === 'kick' ? 'body' : 'head'),
          f.reducedMotion,
          true,
          f.spriteBank,
        );
      }
      const hit = p.sample();
      const { frame, unit, anchor } = p;
      debug = {
        renderer: 'canvas2d',
        position: [p.x, 0, -p.z],
        part: hit?.part,
        eye: hit?.eye,
        pose: f.visorHands!.pose,
        exchange: {
          phase: s.phase,
          eye: s.eye,
          torn: !!s.torn,
          clip: frame.clip,
          frame: frame.frame,
          tile: frame.index,
          hand: unit(anchor('palm')),
          edge: unit(edge),
          void: unit(anchor('gap')),
          eyes: (['right', 'left'] as const).map((side) => ({
            side,
            white: !s.eye,
            torn: s.eye === side,
            ...unit(anchor(side)),
          })),
        },
      };
      if (hit)
        return {
          enemy: e,
          part: hit.part,
          eye: hit.eye,
          partScreenPos: f.screenAim,
          headScreenPos: anchor('head'),
          executable: !!(e.downMs || e.proneMs || a.getExecutionTarget() === e),
        };
    },
    contact(a, event) {
      const e = a.enemies[0],
        room = a.corridor!;
      const hit = captureContact(
        room,
        event.wx ?? 640,
        event.wy ?? 360,
        e.visualDistance,
        a.tactical!.crouchProgress,
      );
      return { ...hit, labelSide: hit.x > room.x ? 1 : -1 };
    },
    partAt(x, y) {
      return last?.sample({ x: x * last.vp.width, y: y * last.vp.height })?.part ?? null;
    },
    partPoint(part) {
      return last?.partPoint(part) ?? { x: 0.5, y: 0.5 };
    },
    muzzle: () => muzzle,
    snapshot: () => debug,
    dispose() {
      last = undefined;
      atlas.dispose();
    },
  };
}
