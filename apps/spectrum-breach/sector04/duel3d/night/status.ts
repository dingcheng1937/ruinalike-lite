import type { VisorHudRenderer } from '../../../../../packages/modules/depth-combat/components/fps/visor-combat-hud';
import { createAnatomyHud } from '../../anatomy-hud';
import { SectorFeedback } from '../../hud-state';

type Arena = Parameters<VisorHudRenderer>[1]['engine'];
type Enemy = Arena['enemies'][number];
type Strip = { uid: string; hp: number; lost: number; at: number; mode: 'down' | 'melee' | 'ranged' };

// A 16 mm eye can occupy as little as two pixels. Mirror the confirmed
// wound here without painting over the head or promising a future roll.
function paperTell(c: CanvasRenderingContext2D, a: Arena, e: Enemy) {
  const s = e.revival!;
  const sweeping = e.tacticalAttack?.height === 'low';
  const release = sweeping && a.isEnemyInYellowWindow(e);
  const eyes = s.eye === 'left' ? '左眼点睛' : s.eye ? '右眼点睛' : s.torn ? '颌裂 · 未点睛' : '双眼留白';
  const text = s.phase === 'split' ? '纸头爆开' : s.phase === 'defeated' ? '异变体倒下' :
    s.phase === 'fallen' ? '滑坐  /  ' + eyes : sweeping ? (release ? '横扫  /  空格格挡' : '留意撑地的左手') :
    s.phase === 'risen' ? '异变  /  贴地横扫' : eyes;
  const color = release ? '#ffcd5c' : s.eye ? '#ffab7c' : '#d8eae8';
  c.save();
  c.translate(0, 99);
  c.fillStyle = '#06111de3';
  c.beginPath();
  c.moveTo(-216, -17); c.lineTo(8, -17); c.lineTo(8, 17); c.lineTo(-226, 17); c.fill();
  c.fillStyle = color;
  c.fillRect(5, -17, 3, 34);
  c.font = 'bold 17px "Microsoft YaHei", sans-serif';
  c.textBaseline = 'middle'; c.textAlign = 'right';
  c.fillText(text, -7, 1);
  for (const side of ['right', 'left'] as const) {
    const x = side === 'right' ? -194 : -164;
    c.beginPath();
    c.moveTo(x - 12, 0);
    c.quadraticCurveTo(x, -12, x + 12, 0);
    c.quadraticCurveTo(x, 12, x - 12, 0);
    c.fillStyle = s.eye ? '#000' : '#fff2cd'; c.fill();
    c.lineWidth = 1.4; c.strokeStyle = color; c.stroke();
    if (side === s.eye) {
      c.beginPath(); c.moveTo(x - 6, -10); c.lineTo(x - 1, -3);
      c.lineTo(x - 4, 0); c.lineTo(x + 4, 10);
      c.strokeStyle = '#ff7d50'; c.lineWidth = 2; c.stroke();
    }
  }
  c.restore();
}

function healthStrip(c: CanvasRenderingContext2D, e: Enemy, row: Strip, time: number, dual: boolean, focused: boolean) {
  const hp = Math.max(0, Math.ceil(e.hp));
  if (row.hp !== hp) {
    row.lost = row.hp - hp;
    row.hp = hp;
    row.at = time;
  }
  const age = time - row.at;
  if (age >= 740) row.lost = 0;
  const active = row.lost > 0;
  row.mode = hp <= 0 ? 'down' : e.spec.ranged ? 'ranged' : 'melee';
  const g = c.createLinearGradient(-290, 0, 0, 0);
  g.addColorStop(0, '#0a102000'); g.addColorStop(.32, '#030b14c9'); g.addColorStop(1,'#030b14fa');
  c.fillStyle = g;
  c.fillRect(-290, -8, 298, 49);
  c.shadowBlur = 3;
  c.shadowColor = '#010408';
  c.textBaseline = 'middle';
  c.textAlign = 'right';
  c.font = '900 17px "Microsoft YaHei", sans-serif';
  c.fillStyle = focused ? '#a5fff0' : '#fff4d9';
  c.fillText(e.spec.name, dual ? -168 : -151, 10);
  if (dual) {
    c.font = 'bold 15px "Microsoft YaHei", sans-serif';
    c.fillStyle = row.mode === 'down' ? '#99aaba' : row.mode === 'ranged' ? '#a9efff' : '#ffc980';
    c.fillText(row.mode === 'down' ? '已击败' : row.mode === 'ranged' ? '投掷' :
      e.spec.id === 'thrower' ? '转近战' : '近战', -109, 10);
    if (active) {
      c.fillStyle = '#ffd580';
      c.font = 'italic 900 20px Arial, sans-serif';
      c.fillText('−' + row.lost, -231, 9);
    }
  }
  c.font = 'italic 900 21px Arial, sans-serif';
  c.fillStyle = active ? '#ffad4f' : '#f2f7f1';
  c.fillText(String(hp), -59, 9);
  c.font = 'italic bold 16px Arial, sans-serif';
  c.fillStyle = '#a8bfca';
  c.fillText('/  ' + e.spec.maxHp, -7, 11);
  c.shadowBlur = 0;
  c.transform(1, 0, -.27, 1, 0, 0);
  const bar = dual ? 217 : 202, ratio = hp / e.spec.maxHp;
  c.fillStyle = '#354453';
  c.fillRect(-bar, 27, bar, 7);
  if (active) {
    c.fillStyle = '#ffdec3';
    c.fillRect(-bar, 27, bar * (ratio + row.lost / e.spec.maxHp * Math.min(1, (740 - age) / 410)), 7);
  }
  c.fillStyle = '#ff5937';
  c.fillRect(-bar, 27, bar * ratio, 7);
  c.fillStyle = '#07141d';
  for (let i = 1; i < 10; i++) c.fillRect(-bar * i / 10, 27, 2, 7);
}

export function nightHud(blind: boolean): VisorHudRenderer {
  const draw = createAnatomyHud(blind);
  if (blind) return draw;
  const feedback = new SectorFeedback();
  let owner: Arena | undefined;
  let strips: Strip[] = [];
  const render: VisorHudRenderer = (c, f) => {
    const a = f.engine, dual = a.enemies.length > 1;
    if (!a.enemies.length) return draw(c, f);
    // The order on screen never changes with depth or the current focus.
    if (owner !== a) {
      owner = a;
      strips = a.enemies.map(e => ({ uid: e.uid, hp: e.spec.maxHp, lost: 0, at: -Infinity, mode: 'melee' }));
    }
    const u = Math.min(f.width / 1040, f.height / 720), w = f.width / u, h = f.height / u;
    c.save();
    c.scale(u, u);
    // Darkened lower corners disappear under the existing ammunition and stamina dials.
    for (const side of [0, 1]) {
      c.save();
      if (side) { c.translate(w, 0); c.scale(-1, 1); }
      const g = c.createLinearGradient(0, 0, 243, 0);
      g.addColorStop(0, '#040d17d9');
      g.addColorStop(.82, '#06111bae');
      g.addColorStop(1, '#03181a00');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, h - 112); c.lineTo(248, h - 112); c.lineTo(209, h - 12); c.lineTo(0, h - 12);
      c.fill();
      c.fillStyle = side ? '#ffad35' : '#63efeb';
      for (let i = 0; i < 3; i++) c.fillRect(15, h - 99 + i * 7, 6, 4);
      c.restore();
    }
    c.translate(w - 33, 27);
    if (a.enemies[0].revival) paperTell(c, a, a.enemies[0]);
    for (const row of strips) {
      const enemy = a.enemies.find(e => e.uid === row.uid);
      if (!enemy) continue;
      c.save();
      healthStrip(c, enemy, row, a.elapsedMs, dual, dual && f.focusTarget?.uid === row.uid);
      c.restore();
      c.translate(0, 54);
    }
    const cue = feedback.current(a);
    const loss = !dual && strips[0].lost > 0 ? '−' + strips[0].lost : '';
    if (loss || cue) {
      c.translate(0, -54);
      c.transform(1, 0, -.27, 1, 0, 0);
      c.shadowColor = '#010408';
      c.shadowBlur = 5;
      c.textBaseline = 'middle';
      c.textAlign = 'right';
      c.font = '900 20px "Microsoft YaHei", sans-serif';
      c.fillStyle = loss ? '#ffd580' : cue?.tone === 'cold' ? '#8affff' : '#fff1d8';
      c.fillText(loss || cue!.label, 0, 60);
    }
    c.restore();
    draw(c, f);
    // This is the existing centre ray, before weapon spread. Manual aim
    // needs a little contrast because the white dot obscures an ivory eye.
    const face = f.hoveredTarget;
    if (!a.rpgFocus.active && f.weaponRaised && face?.part === 'head' &&
        face.enemy.revival?.phase === 'standing' && !face.enemy.revival.eye &&
        !a.playerAction.isReloading && !a.playerAction.fireCooldownMs && a.activeAmmo?.mag && !f.guarding) {
      c.save();
      c.translate(f.screenAim.x, f.screenAim.y);
      c.scale(u, u);
      c.fillStyle = '#02111ade';
      c.fillRect(32, -13, 55, 26);
      c.fillStyle = face.eye ? '#85fff0' : '#ffe0ab';
      c.fillRect(32, -13, 3, 26);
      c.font = 'bold 16px "Microsoft YaHei", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(face.eye === 'right' ? '右眼' : face.eye === 'left' ? '左眼' : '纸面', 60, 1);
      c.restore();
    }
    if (a.rpgFocus.active && f.focusTarget && a.activeAmmo?.mag && !a.playerAction.isReloading &&
        !a.playerAction.fireCooldownMs) {
      const ready = f.focusTarget.aligned && f.weaponRaised;
      c.save();
      c.font = 'bold ' + Math.round(15 * u) + 'px "Microsoft YaHei", sans-serif';
      c.fillStyle = ready ? '#a5fff0' : '#ffbe51';
      c.textAlign = 'center';
      c.shadowColor = '#000c1c';
      c.shadowBlur = 4;
      c.fillText(!f.weaponRaised ? '举枪中' : ready ? '左键  射击' : '瞄准中', f.width / 2, f.height - 77 * u);
      c.restore();
    }
  };
  render.integratedSight = draw.integratedSight;
  render.directionalImpact = draw.directionalImpact;
  render.observe = (a, events) => feedback.observe(a, events);
  render.snapshot = () => strips.length < 2 ? draw.snapshot?.() : {
    ...draw.snapshot?.() as object, opponents: strips.map(({ uid, hp, lost, mode }) => ({ uid, hp, lost, mode })),
  };
  return render;
}
