import type { VisorHudRenderer, VisorHudRenderInput } from '../../../packages/modules/depth-combat/components/fps/visor-combat-hud';
import { clamp, type Ink } from './hand-cels';

const paper = '#ffefd4', gold = '#ffc154', mint = '#8eeddf', red = '#ff8361';
const labels = { head: '头部', hand: '持械手', body: '躯干', legs: '膝部' };

function type(c: Ink, value: string, x: number, y: number, size: number, color = paper, align: CanvasTextAlign = 'left') {
  c.fillStyle = color;
  c.font = 'bold ' + size + 'px "Microsoft YaHei", sans-serif';
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(value, x, y);
}

function meter(c: Ink, x: number, y: number, width: number, fraction: number, color: string) {
  c.fillStyle = '#0b181bea';
  c.fillRect(x - 2, y - 2, width + 4, 9);
  c.fillStyle = '#536163';
  c.fillRect(x, y, width, 5);
  c.fillStyle = color;
  c.fillRect(x, y, width * clamp(fraction), 5);
}

function status(f: VisorHudRenderInput) {
  const a = f.engine;
  const knee = a.getExecutionTarget(), prone = a.getProneFinishTarget();
  const kick = a.kickReady;
  const stabReady = !!(f.melee?.ready && f.melee.part && a.playerAction.phase === 'idle');
  const hint = kick || prone ? '' : a.meleeWarningFor(stabReady) ||
    (knee && a.stamina < a.kickCost ? '体力不足' : '');
  const prompt = hint || (kick ? 'F  追踢' : prone ? a.canFinish ? 'F  ' + a.proneFinish.label : a.finishWarning
    : f.grabWarning ? 'E  蹲避' : '');
  return { prompt, hint, reloading: a.playerAction.isReloading, kick, stabReady, focus: f.focusTarget };
}

function draw(c: Ink, f: VisorHudRenderInput, view: ReturnType<typeof status>) {
  const { engine: a, width, height, reducedMotion, aim, focusTarget: pick } = f;
  const ammo = a.activeAmmo!;
  const u = Math.min(width / 1040, height / 720), w = width / u, h = height / u;
  const stamina = a.stamina / a.maxStamina, exertion = clamp(1 - stamina / .31);
  const focus = a.rpgFocus;
  c.save();
  c.scale(u, u);
  if (focus.active || exertion > 0) {
    const pulse = reducedMotion ? 0 : Math.sin(focus.wallTimeMs * .009) * .025;
    const vignette = c.createRadialGradient(w/2,h/2, h * .32, w/2,h/2,w * (.56 + pulse));
    vignette.addColorStop(0, '#00000000');
    vignette.addColorStop(1, focus.active ? '#013e49cf' : 'rgba(33,9,4,' + (.65 * exertion) + ')');
    c.fillStyle = vignette;
    c.fillRect(0,0,w,h);
  }
  const shade = c.createLinearGradient(0,h - 86,0,h);
  shade.addColorStop(0, '#010b0e00');
  shade.addColorStop(1, '#010b0ecd');
  c.fillStyle = shade;
  c.fillRect(0,h - 86,w,86);
  c.shadowColor = '#030911';
  c.shadowBlur = 4;
  c.shadowOffsetY = 1;
  const life = a.hp / a.maxHp;
  type(c, '生命  ' + Math.ceil(a.hp), 32, h - 92, 16, life < .32 ? red : paper);
  meter(c, 32, h - 77, 158, life, life < .32 ? red : mint);
  type(c, '体力  ' + Math.floor(a.stamina), w - 32, h - 92, 16, exertion > 0 ? red : paper, 'right');
  meter(c, w - 190, h - 77, 158, stamina, exertion > 0 ? red : gold);
  type(c, String(ammo.mag).padStart(2,'0'), 31, h-39, 38, ammo.mag ? paper : red);
  type(c, ' /  ' + String(ammo.reserve).padStart(2,'0'), 81, h-35, 19, '#bdd0c8');
  if (view.reloading) {
    meter(c, 142, h-39, 85, 1 - aim.reloadTimer / Math.max(.01, aim.reloadDuration), gold);
  } else if (!ammo.mag) type(c, ammo.reserve ? 'R 换弹' : '弹尽', 145, h-36, 18, gold);
  else {
    c.fillStyle = gold;
    for (let i = 0; i < ammo.mag; i++) {
      c.fillRect(142 + i * 9, h - 44, 5, 13);
      c.fillRect(143 + i * 9, h - 47, 3, 3);
    }
  }
  type(c, view.reloading ? '托弹匣' : a.knife ? '短刀' : '空手', w - 94, h-35, 19, '#bdd0c8', 'right');
  type(c, String(a.knife).padStart(2, '0'), w-31, h-39, 36, a.knife < 10 ? red : paper, 'right');
  if (a.guardRecoveryMs > 0) meter(c, w-208, h-38, 54, 1 - a.guardRecoveryMs / a.guardCooldownMs, '#94b7bd');
  const x = f.screenAim.x / u, y = f.screenAim.y / u;
  if (focus.active || (a.paired?.focus && focus.ratio < .999)) {
    const beam = 186;
    meter(c, (w-beam)/2, h-34, beam, focus.ratio, focus.value < 15 ? red : mint);
    if (focus.active) type(c, '专注   ×' + focus.worldScale.toFixed(2), w/2, h-54, 16, mint, 'center');
  }
  if (pick && focus.active) {
    const px = pick.x / u, py = pick.y / u, s = pick.aligned ? 22 : 29;
    const tone = pick.aligned && f.weaponRaised ? mint : gold;
    c.strokeStyle = tone;
    c.lineWidth = 2;
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      c.beginPath();
      c.moveTo(px + (s-10)*i, py + s*j);
      c.lineTo(px + s*i, py + s*j);
      c.lineTo(px + s*i, py + (s-10)*j);
      c.stroke();
    }
    const label = pick.eye ? (pick.eye === 'right' ? '右眼' : '左眼') : labels[pick.part];
    type(c, label, px + s + 10, py, 17, tone);
  }
  if (!f.guarding && !a.parryCommitted && !view.reloading && !f.meleeActive && !a.interaction) {
    c.beginPath();
    c.arc(x, y, f.weaponRaised ? 2.4 : 1.8, 0, Math.PI * 2);
    c.fillStyle = f.weaponRaised ? '#fff9db' : '#fff9dbb5';
    c.fill();
    if (view.stabReady && !view.kick) {
      c.beginPath();
      c.moveTo(x - 5, y + 9);
      c.lineTo(x, y + 15);
      c.lineTo(x + 5, y + 9);
      c.strokeStyle = mint;
      c.lineWidth = 2;
      c.stroke();
    }
    if (f.weaponRaised) {
      const radius = 6 + (1 - aim.focusProgress) * 12;
      c.strokeStyle = aim.focusProgress >= .85 ? mint : paper;
      c.lineWidth = 1.6;
      c.beginPath();
      c.arc(x, y, radius, -.68, .68);
      c.moveTo(x + Math.cos(Math.PI - .68)*radius, y + Math.sin(Math.PI - .68)*radius);
      c.arc(x, y, radius, Math.PI - .68, Math.PI + .68);
      c.stroke();
    }
  }
  if (view.prompt) {
    const tone = view.hint ? red : gold;
    const advance = w/2, baseline = h - 95;
    c.fillStyle = '#061113dc';
    c.fillRect(advance - 104, baseline - 20, 208, 40);
    c.fillStyle = tone;
    c.fillRect(advance-104, baseline-20, 4,40);
    type(c, view.prompt, advance, baseline, 20, tone, 'center');
  }
  c.restore();
}

export function createAnatomyHud(blind = false): VisorHudRenderer {
  let latest: ReturnType<typeof status> | undefined;
  const render: VisorHudRenderer = (c, f) => {
    latest = status(f);
    // Keep input instructions for grabs and explicit failure reasons. Let the
    // player infer a confirmed opening from the attacker's posture alone.
    if (blind && latest.prompt.startsWith('F ')) latest.prompt = '';
    if (blind) latest.stabReady = false;
    draw(c, f, latest);
  };
  render.integratedSight = true;
  render.directionalImpact = true;
  render.snapshot = () => latest;
  return render;
}
