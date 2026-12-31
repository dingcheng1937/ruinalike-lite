import { slotReadout, type VisorHudRenderInput } from '../../../packages/modules/depth-combat/components/fps/visor-combat-hud.ts';
import { ATTACK_COST, MELEE } from '../../../packages/modules/depth-combat/engine/melee.ts';
import { DUEL_GUARD, duelGuardPhase } from '../../../packages/modules/depth-combat/engine/melee-duel.ts';
import { labels } from '../../../packages/modules/depth-combat/engine/track.ts';

type Ink = CanvasRenderingContext2D;
const paper = '#fff0d3';
const gold = '#ffb532';
const cyan = '#76ebdf';
const red = '#ff7863';
const ink = '#08161b';
const slate = '#09181df5';
const edge = '#d5c8a9';
export const names: Record<string, string> = {
  simple_knife: '小刀', flare: '闪光', sls_pistol: '手枪', crossbow: '简易弩', bow: '木弓', combat_knife: '战术刀', steel_pipe: '钢管',
  hand_axe: '短斧', heal: '草药', unarmed: '徒手',
};
const iconIndex = ['sls_pistol', 'crossbow', 'bow', 'combat_knife', 'hand_axe', 'steel_pipe', 'heal', 'unarmed', 'guard'];

export function sprite(c: Ink, sheet: HTMLImageElement, id: string, x: number, y: number, w: number, h: number) {
  const index = iconIndex.indexOf(id === 'simple_knife' ? 'combat_knife' : id);
  if (index < 0 || !sheet.naturalWidth) {
    text(c, names[id] ?? '装备', x, y, 16, paper, 'center', w);
    return;
  }
  const sw = sheet.naturalWidth / 3, sh = sheet.naturalHeight / 3;
  const scale = Math.min(w / sw, h / sh);
  c.drawImage(sheet, (index % 3) * sw, Math.floor(index / 3) * sh, sw, sh,
    x - sw*scale/2, y - sh*scale/2, sw*scale, sh*scale);
}

function plate(c: Ink, x: number, y: number, w: number, h: number, color = slate, stroke = edge, cut = 9) {
  c.beginPath();
  c.moveTo(x+cut,y);
  c.lineTo(x+w-cut,y);
  c.lineTo(x+w,y+cut);
  c.lineTo(x+w,y+h-cut);
  c.lineTo(x+w-cut,y+h);
  c.lineTo(x+cut,y+h);
  c.lineTo(x,y+h-cut);
  c.lineTo(x,y+cut);
  c.closePath();
  c.fillStyle = color;
  c.fill();
  c.strokeStyle = stroke;
  c.lineWidth = 1.8;
  c.stroke();
}

export function text(c: Ink, s: string, x: number, y: number, size: number, color = paper,
  align: CanvasTextAlign = 'left', maxWidth = 460) {
  c.fillStyle = color;
  c.font = '900 ' + size + 'px Arial, "Microsoft YaHei", sans-serif';
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(s, x, y, maxWidth);
}

export function meter(c: Ink, x: number, y: number, w: number, h: number, ratio: number, color: string) {
  c.fillStyle = '#394240';
  c.fillRect(x,y,w,h);
  c.fillStyle = color;
  c.fillRect(x,y,Math.max(0, Math.min(1, ratio)) * w,h);
}

function vitals(c: Ink, input: VisorHudRenderInput) {
  const { engine: a, hurtPulse } = input;
  plate(c, 0, -88, 268, 88, hurtPulse > .1 ? '#4d2020' : slate, hurtPulse > .1 ? red : edge);
  const hp = a.hp / a.maxHp;
  const st = a.stamina / a.maxStamina;
  for (const [row, value] of [a.hp, a.stamina].entries()) {
    const y = row ? -26 : -61;
    text(c, row ? '体力' : '生命', 14, y, 20);
    text(c, String(Math.max(0, Math.ceil(value))), 111, y, 25, paper, 'right', 44);
    meter(c, 122, y-8, 129, 16, row ? st : hp, row ? cyan : hp < .3 ? red : '#c6df75');
  }
  c.fillStyle = '#fdf2d8';
  c.fillRect(122 + 129 * MELEE.block / a.maxStamina, -37, 2.5, 22);
}

function guard(c: Ink, input: VisorHudRenderInput, sheet: HTMLImageElement, x: number) {
  const { engine: a, guarding, defenseResult } = input;
  const blocked = a.guardBrokenMs > 0 || a.guardNeedsRelease;
  const busy = a.defenseLocked || a.playerAction.isSwitching;
  const state = blocked ? '破防' : guarding ? '格挡中' : busy ? '出招中'
    : a.stamina < MELEE.parry ? '力竭' : a.stamina < MELEE.block ? '仅精防' : '格挡';
  const color = blocked ? red : guarding || defenseResult ? cyan : edge;
  plate(c, x, -88, 171, 88, guarding ? '#103842' : slate, color);
  sprite(c, sheet, 'guard', x + 38, -44, 89, 60);
  text(c, defenseResult || state, x + 113, -55, 25, guarding || defenseResult ? cyan : paper, 'center', 94);
  text(c, blocked ? '松开空格' : '空格', x + 113, -26, 18, color, 'center');
}

function belt(c: Ink, input: VisorHudRenderInput, sheet: HTMLImageElement) {
  const { engine: a, aim } = input;
  const slots = a.slots;
  const fists = a.holstered || (a.unarmed && a.activeWeapon.paradigm === 'melee');
  const inactive = Math.min(132, (744 - slots.length * 6 - 178) / slots.length);
  let x = 282;
  for (let i = 0; i <= slots.length; i++) {
    const slot = slots[i];
    const selected = fists ? !slot : i === a.activeSlotIndex;
    const id = slot?.weaponId ?? slot?.kind ?? 'unarmed';
    const key = slot ? String(i + 1) : 'V';
    const read = slot ? slotReadout(a,slot,aim,1) : { text: '', empty: false };
    const w = selected ? 178 : inactive;
    const y = selected ? -105 : -88;
    const h = selected ? 105 : 88;
    const fill = selected ? '#ffb327' : slate;
    plate(c,x,y,w,h,fill,selected ? '#fff3c3' : edge);
    if (selected) {
      plate(c,x+4,y+4,w-8,h-8,fill,'#472909',6);
      c.fillStyle = '#241a0cea';
      c.fillRect(x+7,-37,w-14,30);
    }
    const iconX = x + w * .5 + (selected ? 6 : 4);
    sprite(c, sheet, id, iconX, selected ? -71 : -54,
      w - 14, selected ? 62 : 54);
    const fg = read.empty ? red : paper;
    text(c,key,x + 15,y + 17,20,selected ? ink : gold,'center');
    if (selected) {
      text(c,names[id] ?? slot?.label ?? '',x + 13,-21,22,paper,'left',89);
      text(c,read.text,x+w-13,-21,22,read.empty ? red : gold,'right',69);
    } else {
      text(c,read.text || names[id],x+w/2,-16,19,fg,'center',w-8);
    }
    x += w + 6;
  }
  guard(c,input,sheet,x+8);
}

// Both visor layouts use the visible guard and the next actual contact.
// A delayed heavy can arrive after the gold parry window has already closed.
export function duelDefenseHint({ engine: a, melee }: VisorHudRenderInput):
    { label: string; key?: string; tone: 'cold' | 'warm' | 'danger' } | undefined {
  if (!a.meleeDuel) return;
  const foe = a.livingEnemies[0];
  if (!foe) return;
  const attack = foe.tacticalAttack;
  if (attack?.retaliation && !attack.isGrab) {
    if (a.defenseLocked) return { label: '反劈 · 收招中', tone: 'danger' };
    if (a.tactical?.guardHeld && (foe.defended === 'perfect' || a.stamina >= MELEE.block))
      return { label: '反劈 · 保持格挡', tone: 'cold' };
    const parry = a.guardRecoveryMs <= 0 && a.canAffordParry;
    if (a.guardBrokenMs || a.guardNeedsRelease || (!parry && a.stamina < MELEE.block))
      return { label: '反劈 · 拉开距离', tone: 'danger' };
    if (parry && a.isEnemyInYellowWindow(foe))
      return { label: '反劈 · 精防', key: '空格', tone: 'warm' };
    if (a.stamina < MELEE.block) return { label: '反劈 · 等闪光', tone: 'warm' };
    return { label: '反劈 · 格挡', key: '空格', tone: 'danger' };
  }
  const guard = duelGuardPhase(foe);
  if (!guard || a.activeSlot.kind !== 'weapon' || a.playerAction.isSwitching) return;
  const defense = melee?.duel?.defense;
  if (foe.duelGuard?.reply) return { label: foe.duelGuard.reply === 'grab' ? '准备冲抓' : '准备反劈', tone: 'danger' };
  if (defense === 'low' && melee?.ready) return { label: '腿部露出 · 刺击', tone: 'cold' };
  if (defense === 'break' && melee?.ready) return { label: '松开右键破防', tone: 'cold' };
  if (guard === 'parry') return { label: '敌方精防 · 收手', tone: 'warm' };
  if (a.unarmed || melee?.action === a.fistAction) return { label: '架防 · 拉开距离', tone: 'cold' };
  const kind = a.meleeSpec.kind;
  const charge = a.meleeCharge;
  if (charge && !defense) return;
  const { heavy, full } = ATTACK_COST[kind];
  const low = Math.floor(a.stamina) < heavy + Math.ceil((full - heavy) * DUEL_GUARD.breakPower);
  if (melee?.duel?.zone === 'haft') return { label: '架防 · 退离斧柄区', tone: 'cold' };
  if (kind === 'knife' && !charge) return { label: '架防 · 瞄准腿部', tone: 'cold' };
  if (low) return { label: '架防 · 暂缓进攻', tone: 'cold' };
  return charge ? { label: '架防 · 继续蓄力', tone: 'cold' }
    : { label: '架防 · 蓄力破防', key: '右键', tone: 'cold' };
}

function actionHint(input: VisorHudRenderInput): [string, string] | undefined {
  const { engine: a, aim, weapon, grabWarning } = input;
  if (a.outcome || a.interaction || a.grabbedByUid) return;
  if (input.dodging) return ['闪避中', cyan];
  if (grabWarning && !input.crouching) return [a.meleeDuel && a.livingEnemies[0]?.tacticalAttack?.retaliation
    ? '冲抓　E 蹲避' : '扑抓　E 蹲避', red];
  if (a.getExecutionTarget()) return ['F　反踢', cyan];
  if (a.getProneFinishTarget()) return [a.canFinish ? 'F　重创' : a.finishWarning, gold];
  if (a.incomingAxes.length && !input.crouching) {
    return input.hoveredAxe && aim.adsProgress > .5 && weapon.paradigm !== 'melee' ? ['左键截击　E 蹲避', gold] : ['飞斧　E 蹲避', gold];
  }
  if (a.meleeWarning) return [a.meleeWarning, red];
  const defense = duelDefenseHint(input);
  if (defense) return [defense.key ? defense.key + '　' + defense.label : defense.label,
    defense.tone === 'danger' ? red : defense.tone === 'cold' ? cyan : gold];
  const prone = a.livingEnemies.find(e => e.proneMs && e.proneMs > 0);
  if (prone) return [prone.distance > 1.9 ? '靠近倒地敌人　F 重创' : '正对倒地敌人　F 重创', gold];
  if (a.corridor?.yard?.fixedBarrel && a.meleeCharge?.power === 1) return ['满蓄 · 松开右键', gold];
  if (a.meleeCharge) return [a.meleeCharge.ready ? '松开右键重击' : '重击蓄力', gold];
  if (weapon.drawSeconds && a.drawFraction > 0) return [a.drawFraction >= .95 ? '满弓　松开左键' : '拉弓蓄力', gold];
  if (a.playerAction.isSwitching) return ['切换中', paper];
  if (a.activeSlot.kind === 'heal') return ['左键　使用草药', cyan];
  if (a.playerAction.isReloading || aim.reloading) return [weapon.id === 'crossbow' ? '上弦中' : '装填中', gold];
  if (weapon.resType === 'ammo' && a.activeAmmo?.mag === 0) {
    return a.activeAmmo.reserve > 0 ? ['R　装填', gold] : ['弹药耗尽', red];
  }
  if (input.crouching) return ['蹲伏中　E 起身', cyan];
  if (input.switchNotice) {
    return [weapon.paradigm === 'melee' ? '左键轻击　右键蓄力'
      : weapon.drawSeconds ? '右键瞄准　按住左键拉弓' : '右键瞄准　左键射击', paper];
  }
}

// In the duel only the knife can pick a limb. Keep the reticle and the
// original equipment strip on the same contact prediction as the engine.
export function duelReadout({ engine: a, melee }: VisorHudRenderInput) {
  if (!a.meleeDuel || !melee || a.recoveringMelee || a.playerAction.isSwitching || a.tactical?.guardHeld) return;
  const { duel, part } = melee;
  if (!duel) return;
  if (duel.defense === 'parry') return '精防';
  if (duel.defense === 'block') return '架防';
  if (duel.defense === 'break') return '可破防';
  if (duel.defense === 'low') return '腿部 · 破绽';
  if (duel.defense === 'braced') return '扛击';
  if (duel.zone === 'haft') return '过近 · 斧柄';
  if (duel.counter && melee.ready) return '反击';
  if (duel.zone === 'edge') return '斧刃';
  if (duel.tool === 'pipe') return '削势';
  if (duel.tool === 'fist') return '拳击';
  if (duel.tool === 'axe') return '斧劈';
  if (part === 'head') return '头部 · 高伤';
  if (part === 'legs') return '腿部 · 减速';
  if (part === 'hand' && duel.interrupt && melee.ready) return '持械手 · 打断';
}

function focus(c: Ink, input: VisorHudRenderInput, w: number) {
  const { hoveredTarget: target, engine: a } = input;
  if (target && !a.interaction && !a.grabbedByUid) {
    const { enemy, part } = target;
    const shooting = input.weapon.paradigm !== 'melee' && a.activeSlot.kind === 'weapon';
    const advice = !shooting ? '' : part === 'head' ? '高伤' : part === 'legs' ? '减速'
      : part === 'hand' && enemy.chargeMs ? '打断' : '';
    plate(c,0,0,310,78,slate,'#9eb2a8');
    text(c,enemy.spec.name,14,23,22);
    text(c,enemy.distance.toFixed(1) + ' m',enemy.spec.name.length > 3 ? 114 : 94,23,18,'#c3d6d0');
    text(c, duelReadout(input) ?? labels[part] + (advice ? ' · ' + advice : ''),295,23,22,gold,'right',134);
    meter(c,14,45,182,12,enemy.hp/enemy.spec.maxHp,'#f47651');
    meter(c,14,61,182,6,enemy.stance/enemy.spec.maxStance,gold);
    text(c, Math.ceil(enemy.hp)+'/'+enemy.spec.maxHp,295,54,20,paper,'right');
  }

  const call = a.rpgFocus.callouts[0];
  if (call && a.elapsedMs - call.simTimeMs < 880) {
    const hit = call.dmg ? '  −' + call.dmg : '';
    const message = call.title + hit;
    const bw = Math.max(148, message.length * 22 + 24);
    plate(c,w-bw,0,bw,46,slate,gold);
    text(c,message,w-bw/2,24,22,paper,'center',bw-16);
  }
}

export function sectorHud(sheet: HTMLImageElement) {
  return (c: Ink, input: VisorHudRenderInput) => {
    const { engine, width, height } = input;
    const factor = Math.min(width / 1260, height / 640);
    const w = width / factor, h = height / factor;
    const count = engine.slots.length;
    const total = 282 + Math.min(744, 178 + count * 138) + 185;
    c.save();
    c.scale(factor, factor);
    c.translate(24, 24);
    focus(c,input,w-48);
    c.translate((w-total)/2-24,h-46);
    vitals(c,input);
    belt(c,input,sheet);
    const hint = actionHint(input);
    if (hint) {
      const [s, color] = hint;
      const bw = Math.max(154,s.length*23+36);
      const x = (total-bw)/2;
      plate(c,x,-162,bw,43,slate,color);
      text(c,s,total/2,-139,22,color,'center',bw-20);
      if (engine.meleeCharge || input.aim.reloading || engine.drawFraction > 0) {
        const ratio = engine.meleeCharge?.progress ?? (input.aim.reloading
          ? 1 - input.aim.reloadTimer / Math.max(.01,input.aim.reloadDuration) : engine.drawFraction);
        meter(c,x+10,-124,bw-20,4,ratio,color);
      }
    }
    c.restore();
  };
}
