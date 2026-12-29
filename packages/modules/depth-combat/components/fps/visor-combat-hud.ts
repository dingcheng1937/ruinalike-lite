import {
  attackWindupMs,
  inspectPartRpgIntel,
  type ArenaEnemy,
  type ArenaIncomingAxe,
  type FpsArenaEngine,
} from '../../engine/fps-arena-engine.ts';
import type { FpsAimState } from '../../engine/fps-ballistics.ts';
import type { FpsWeaponSpec } from '../../engine/fps-weapons.ts';
import type { Part } from '../../engine/track.ts';

type Ink = CanvasRenderingContext2D;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

export interface VisorHoveredTarget {
  enemy: ArenaEnemy;
  part: Part;
  partScreenPos: { x: number; y: number };
  headScreenPos: { x: number; y: number };
  executable: boolean;
}

export interface VisorHudRenderInput {
  engine: FpsArenaEngine;
  weapon: FpsWeaponSpec;
  weaponIcon?: HTMLImageElement | null;
  aim: FpsAimState;
  screenAim: { x: number; y: number };
  width: number;
  height: number;
  now: number;
  hurtPulse: number;
  inScope: boolean;
  reducedMotion?: boolean;
  hoveredTarget?: VisorHoveredTarget;
  hoveredAxe?: { axe: ArenaIncomingAxe; screenPos: { x: number; y: number }; inYellow: boolean };
  hoveredProp?: { kind: 'barrel' | 'electric_box'; screenPos: { x: number; y: number } };
}

function weaponParadigmLabel(w: FpsWeaponSpec): string {
  if (w.paradigm === 'melee') return 'TACTICAL MELEE // 近战副槽';
  if (w.drawSeconds) return 'SILENT BOW // 静音蓄力弓';
  if (w.id === 'crossbow') return 'AUTO-CROSSBOW // 战术自动弩';
  if (w.resType === 'heat') return 'HEAVY TECH // 蓄热重火';
  if (w.resType === 'mana') return 'ANOMALY // 异常法器';
  if (w.pellets > 1) return 'BUCKSHOT // 近距霰弹';
  if (w.optic === 'scope') return 'PRECISION // 精确狙击';
  return 'BALLISTIC // 现代实弹';
}

/**
 * Diegetic FPS-RPG Tactical Visor Overlay:
 * - Optical frame brackets & Bullet-Time (Tactical Focus 0.30x) scan mode banner
 * - Clean bottom-left Biometrics (HP / Stamina / Focus [X]) replacing left-hand watch
 * - Clean bottom-right Active Weapon & Mod Synergy Card + Backup Blade Condition
 * - Real-time RPG Part Weakness Scanner & non-spammy RPG Combat Callout Feed
 */
export function drawTacticalVisorHud(c: Ink, input: VisorHudRenderInput): void {
  const {
    engine,
    weapon,
    weaponIcon,
    aim,
    screenAim,
    width,
    height,
    now,
    hurtPulse,
    inScope,
    reducedMotion,
    hoveredTarget,
    hoveredAxe,
    hoveredProp,
  } = input;

  const focusState = engine.rpgFocus;
  const focusActive = focusState.active;

  c.save();

  // 1. Tactical Focus (Bullet-Time) Optical Tint & Peripheral Visor Frame
  if (focusActive) {
    const tint = c.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.28,
      width * 0.5,
      height * 0.5,
      width * 0.68,
    );
    tint.addColorStop(0, 'rgba(8, 47, 73, 0)');
    tint.addColorStop(0.75, 'rgba(14, 116, 144, 0.14)');
    tint.addColorStop(1, 'rgba(6, 78, 99, 0.36)');
    c.fillStyle = tint;
    c.fillRect(0, 0, width, height);

    if (!reducedMotion) {
      c.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      c.lineWidth = 1;
      const offset = Math.floor((now * 0.04) % 8);
      for (let y = offset; y < height; y += 8) {
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(width, y);
        c.stroke();
      }
    }
  }

  // Subtle visor optical corner brackets
  if (!inScope) {
    const m = 18;
    const armLen = 24;
    c.strokeStyle = hurtPulse > 0.05
      ? `rgba(248, 113, 113, ${0.4 + hurtPulse * 0.5})`
      : focusActive
        ? 'rgba(56, 189, 248, 0.62)'
        : 'rgba(148, 163, 184, 0.28)';
    c.lineWidth = 1.5;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const ox = sx === -1 ? m : width - m;
        const oy = sy === -1 ? m : height - m;
        c.beginPath();
        c.moveTo(ox - sx * armLen, oy);
        c.lineTo(ox, oy);
        c.lineTo(ox, oy - sy * armLen);
        c.stroke();
      }
    }
  }

  // Top-center Tactical Focus Mode Pill
  if (focusActive) {
    const cx = width * 0.5;
    const topY = 26;
    c.save();
    c.fillStyle = 'rgba(8, 25, 40, 0.88)';
    c.strokeStyle = '#38bdf8';
    c.lineWidth = 1.5;
    c.beginPath();
    c.roundRect(cx - 148, topY - 13, 296, 26, 13);
    c.fill();
    c.stroke();
    c.fillStyle = '#7dd3fc';
    c.font = 'bold 11.5px "JetBrains Mono", Consolas, monospace';
    c.textAlign = 'center';
    c.fillText(
      `◈ TACTICAL FOCUS 0.30× · 部位扫描中 [X 关闭]`,
      cx,
      topY + 4,
    );
    c.restore();
  }

  // 2. Real-Time FPS-RPG Part Weakness Scanner (near reticle, zero body occlusion)
  if (hoveredAxe) {
    drawQuickTargetTag(
      c,
      hoveredAxe.screenPos.x,
      hoveredAxe.screenPos.y - 26,
      hoveredAxe.inYellow ? '[SPACE] 精防弹斧 / 射击凌空击落!' : '飞斧逼近 · 射击击落返资源',
      hoveredAxe.inYellow ? '#fde047' : '#fb923c',
    );
  } else if (hoveredProp) {
    drawQuickTargetTag(
      c,
      hoveredProp.screenPos.x,
      hoveredProp.screenPos.y - 24,
      hoveredProp.kind === 'barrel' ? '爆燃油桶 · 射击引爆范围灼烧' : '高压电箱 · 射击触发电弧削盾',
      hoveredProp.kind === 'barrel' ? '#fb923c' : '#38bdf8',
    );
  } else if (hoveredTarget && (aim.adsProgress > 0.15 || focusActive || weapon.paradigm === 'melee')) {
    drawEnemyPartScanner(c, engine, weapon, hoveredTarget, screenAim, width, height, focusActive);
  }

  // 3. Mid-Right RPG Combat Callout Feed (Crit / Limb / Mod Synergy / Parry / Execute)
  drawRpgCalloutFeed(c, engine, width, height);

  // 4. Bottom-Left Tactical Biometrics Rail (HP / Stamina / Focus [X])
  drawBiometricsPanel(c, engine, width, height, hurtPulse);

  // 5. Bottom-Right Active Weapon, Mod Synergy & Backup Melee Card
  drawWeaponTacticalCard(c, engine, weapon, weaponIcon ?? null, aim, width, height);

  c.restore();
}

function drawQuickTargetTag(
  c: Ink,
  x: number,
  y: number,
  text: string,
  accent: string,
): void {
  c.save();
  c.font = 'bold 11px "JetBrains Mono", Consolas, monospace';
  const w = Math.max(140, c.measureText(text).width + 20);
  c.fillStyle = 'rgba(9, 14, 24, 0.86)';
  c.strokeStyle = accent;
  c.lineWidth = 1.4;
  c.beginPath();
  c.roundRect(x - w / 2, y - 12, w, 22, 4);
  c.fill();
  c.stroke();
  c.fillStyle = accent;
  c.textAlign = 'center';
  c.fillText(text, x, y + 3);
  c.restore();
}

function drawEnemyPartScanner(
  c: Ink,
  engine: FpsArenaEngine,
  weapon: FpsWeaponSpec,
  target: VisorHoveredTarget,
  screenAim: { x: number; y: number },
  width: number,
  height: number,
  focusActive: boolean,
): void {
  const { enemy, part, partScreenPos, executable } = target;
  const intel = inspectPartRpgIntel(enemy, part, weapon);

  // Surgical part bracket around targeted part
  c.save();
  const r = focusActive ? 17 : 13;
  c.strokeStyle = intel.accent;
  c.lineWidth = focusActive ? 2 : 1.6;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      c.beginPath();
      c.moveTo(partScreenPos.x + sx * r, partScreenPos.y + sy * (r - 6));
      c.lineTo(partScreenPos.x + sx * r, partScreenPos.y + sy * r);
      c.lineTo(partScreenPos.x + sx * (r - 6), partScreenPos.y + sy * r);
      c.stroke();
    }
  }

  // Offset tactical card to the right (or left if near right screen edge) of reticle
  const cardW = 228;
  const cardH = 74;
  const placeLeft = screenAim.x > width * 0.66;
  const cardX = placeLeft
    ? Math.max(18, screenAim.x - 52 - cardW)
    : Math.min(width - cardW - 18, screenAim.x + 52);
  const cardY = Math.max(52, Math.min(height - 175, screenAim.y - cardH * 0.5));

  // Connector leader line
  c.strokeStyle = `${intel.accent}88`;
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(partScreenPos.x + (placeLeft ? -r : r), partScreenPos.y);
  c.lineTo(placeLeft ? cardX + cardW : cardX, cardY + 22);
  c.stroke();

  // Scanner panel background
  c.fillStyle = 'rgba(8, 13, 23, 0.88)';
  c.strokeStyle = executable ? '#facc15' : intel.accent;
  c.lineWidth = 1.4;
  c.beginPath();
  c.roundRect(cardX, cardY, cardW, cardH, 5);
  c.fill();
  c.stroke();

  // Header: Enemy name + distance + HP/Shield ratio
  const foeName = enemy.revealed ? enemy.spec.name : '未知个体';
  c.fillStyle = '#f8fafc';
  c.font = 'bold 11.5px "JetBrains Mono", Consolas, monospace';
  c.textAlign = 'left';
  c.fillText(`${foeName} · ${enemy.distance.toFixed(1)}m`, cardX + 9, cardY + 16);

  // Status badges
  const tags: string[] = [];
  if (executable) tags.push('[F]终结');
  else if (enemy.shieldHp > 0) tags.push(`盾${Math.ceil(enemy.shieldHp)}`);
  if (enemy.frozenTimer > 0) tags.push('冻结');
  if (enemy.burnTimer > 0) tags.push('灼烧');
  if (enemy.chargeMs > 0) {
    const inParry = engine.isEnemyInYellowWindow(enemy);
    tags.push(inParry ? '◈精防!' : `蓄力${Math.round((100 * enemy.chargeMs) / Math.max(1, attackWindupMs(enemy)))}%`);
  }
  if (tags.length) {
    c.fillStyle = executable ? '#fde047' : '#7dd3fc';
    c.font = 'bold 10px "JetBrains Mono", Consolas, monospace';
    c.textAlign = 'right';
    c.fillText(tags.slice(0, 2).join(' '), cardX + cardW - 8, cardY + 16);
  }

  // Enemy HP & Stance micro-bars
  const hpPct = clamp01(enemy.hp / Math.max(1, enemy.spec.maxHp));
  const stPct = clamp01(enemy.stance / Math.max(1, enemy.spec.maxStance));
  c.fillStyle = 'rgba(30, 41, 59, 0.95)';
  c.fillRect(cardX + 9, cardY + 23, cardW - 18, 5);
  c.fillStyle = enemy.shieldHp > 0 ? '#38bdf8' : '#ef4444';
  c.fillRect(cardX + 9, cardY + 23, (cardW - 18) * hpPct, 5);

  c.fillStyle = 'rgba(30, 41, 59, 0.95)';
  c.fillRect(cardX + 9, cardY + 30, cardW - 18, 3);
  c.fillStyle = '#fbbf24';
  c.fillRect(cardX + 9, cardY + 30, (cardW - 18) * stPct, 3);

  // Targeted Part RPG Role & Tactical Advice
  c.fillStyle = intel.accent;
  c.font = 'bold 11px "JetBrains Mono", Consolas, monospace';
  c.textAlign = 'left';
  c.fillText(
    `▶ ${intel.partName} [${intel.roleTag}]${intel.outOfRange ? ' · 超射程' : ''}`,
    cardX + 9,
    cardY + 47,
  );

  c.fillStyle = '#cbd5e1';
  c.font = '10px "Microsoft YaHei", sans-serif';
  c.fillText(intel.advice, cardX + 9, cardY + 64, cardW - 18);

  c.restore();
}

function drawRpgCalloutFeed(
  c: Ink,
  engine: FpsArenaEngine,
  width: number,
  height: number,
): void {
  const feed = engine.rpgFocus.callouts;
  if (!feed.length) return;
  const nowWall = engine.rpgFocus.wallTimeMs;
  const baseX = width - 22;
  let curY = Math.max(96, height * 0.24);

  c.save();
  for (const item of feed) {
    const ageMs = Math.max(0, nowWall - item.wallTimeMs);
    if (ageMs > 2800) continue;
    const alpha = ageMs < 2100 ? 1 : 1 - (ageMs - 2100) / 700;
    c.globalAlpha = clamp01(alpha);

    const text = `${item.title}  ${item.detail}`;
    c.font = 'bold 11px "JetBrains Mono", "Microsoft YaHei", monospace';
    const w = Math.min(270, c.measureText(text).width + 22);
    const x = baseX - w;

    c.fillStyle = 'rgba(8, 13, 23, 0.82)';
    c.fillRect(x, curY - 13, w, 23);
    c.fillStyle = item.accent;
    c.fillRect(baseX - 3, curY - 13, 3, 23);

    c.textAlign = 'left';
    c.fillStyle = item.accent;
    c.fillText(item.title, x + 8, curY + 2);
    const titleW = c.measureText(item.title).width;
    c.fillStyle = '#e2e8f0';
    c.font = '10.5px "JetBrains Mono", "Microsoft YaHei", monospace';
    c.fillText(item.detail, x + 14 + titleW, curY + 2, w - titleW - 22);

    curY += 27;
  }
  c.restore();
}

function drawBiometricsPanel(
  c: Ink,
  engine: FpsArenaEngine,
  _width: number,
  height: number,
  hurtPulse: number,
): void {
  const x = 22;
  const h = 84;
  const y = height - h - 18;
  const w = 224;

  const hpRatio = clamp01(engine.hp / Math.max(1, engine.maxHp));
  const stRatio = clamp01(engine.stamina / Math.max(1, engine.maxStamina));
  const focusRatio = engine.rpgFocus.ratio;
  const focusOn = engine.rpgFocus.active;

  c.save();
  c.fillStyle = 'rgba(8, 13, 23, 0.84)';
  c.strokeStyle =
    hurtPulse > 0.05
      ? '#ef4444'
      : hpRatio < 0.3
        ? '#f97316'
        : 'rgba(100, 116, 139, 0.45)';
  c.lineWidth = 1.4;
  c.beginPath();
  c.roundRect(x, y, w, h, 6);
  c.fill();
  c.stroke();

  const barX = x + 62;
  const barW = w - 74;

  // HP Bar
  c.font = 'bold 11px "JetBrains Mono", Consolas, monospace';
  c.textAlign = 'left';
  c.fillStyle = hpRatio < 0.3 ? '#fca5a5' : '#e2e8f0';
  c.fillText(`HP ${String(Math.max(0, Math.ceil(engine.hp))).padStart(3, ' ')}`, x + 10, y + 21);
  c.fillStyle = 'rgba(30, 41, 59, 0.95)';
  c.fillRect(barX, y + 12, barW, 10);
  c.fillStyle = hpRatio < 0.3 ? '#ef4444' : '#22c55e';
  c.fillRect(barX, y + 12, barW * hpRatio, 10);

  // Stamina Bar + Block(20) tick
  c.fillStyle = stRatio < 0.2 ? '#fdba74' : '#cbd5e1';
  c.fillText(`STM ${String(Math.round(engine.stamina)).padStart(2, ' ')}`, x + 10, y + 46);
  c.fillStyle = 'rgba(30, 41, 59, 0.95)';
  c.fillRect(barX, y + 38, barW, 8);
  c.fillStyle = stRatio < 0.2 ? '#f97316' : '#eab308';
  c.fillRect(barX, y + 38, barW * stRatio, 8);
  // 20-stamina normal guard threshold tick
  const blockTickX = barX + barW * (20 / Math.max(1, engine.maxStamina));
  c.fillStyle = 'rgba(255,255,255,0.55)';
  c.fillRect(blockTickX, y + 37, 1.5, 10);

  // Tactical Focus [X] Bullet-Time Bar
  c.fillStyle = focusOn ? '#67e8f9' : '#93c5fd';
  c.fillText(`FOC[X]`, x + 10, y + 70);
  c.fillStyle = 'rgba(30, 41, 59, 0.95)';
  c.fillRect(barX, y + 62, barW, 8);
  c.fillStyle = focusOn ? '#22d3ee' : '#38bdf8';
  c.fillRect(barX, y + 62, barW * focusRatio, 8);

  c.restore();
}

function drawWeaponTacticalCard(
  c: Ink,
  engine: FpsArenaEngine,
  weapon: FpsWeaponSpec,
  weaponIcon: HTMLImageElement | null,
  aim: FpsAimState,
  width: number,
  height: number,
): void {
  const w = 264;
  const h = 88;
  const x = width - w - 22;
  const y = height - h - 18;

  c.save();
  c.fillStyle = 'rgba(8, 13, 23, 0.86)';
  c.strokeStyle = aim.reloading ? '#fbbf24' : 'rgba(100, 116, 139, 0.48)';
  c.lineWidth = 1.4;
  c.beginPath();
  c.roundRect(x, y, w, h, 6);
  c.fill();
  c.stroke();

  // Optional static high-detail weapon icon box (leverages ComfyUI's strongest static art)
  const textLeft = weaponIcon && weaponIcon.complete && weaponIcon.naturalWidth > 0 ? x + 66 : x + 12;
  if (textLeft > x + 12 && weaponIcon) {
    c.fillStyle = 'rgba(15, 23, 42, 0.9)';
    c.beginPath();
    c.roundRect(x + 8, y + 10, 50, 50, 4);
    c.fill();
    const iw = weaponIcon.naturalWidth;
    const ih = weaponIcon.naturalHeight;
    const scale = Math.min(44 / iw, 44 / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    c.drawImage(weaponIcon, x + 8 + (50 - dw) / 2, y + 10 + (50 - dh) / 2, dw, dh);
  }

  // Paradigm & Weapon Name
  c.textAlign = 'left';
  c.fillStyle = '#7dd3fc';
  c.font = 'bold 9.5px "JetBrains Mono", Consolas, monospace';
  c.fillText(weaponParadigmLabel(weapon), textLeft, y + 17);

  const unarmed = engine.unarmed;
  c.fillStyle = '#f8fafc';
  c.font = 'bold 13.5px "Microsoft YaHei", sans-serif';
  c.fillText(unarmed ? '空手架势 [V 切回]' : weapon.name, textLeft, y + 36);

  // Ammo / Heat / Mana / Durability primary counter on the right
  const pool = engine.activeAmmo;
  c.textAlign = 'right';
  if (unarmed) {
    c.font = 'bold 15px "JetBrains Mono", Consolas, monospace';
    c.fillStyle = '#cbd5e1';
    c.fillText('FIST', x + w - 12, y + 36);
  } else if (weapon.paradigm === 'melee') {
    c.font = 'bold 18px "JetBrains Mono", Consolas, monospace';
    c.fillStyle = engine.meleePercent <= 25 ? '#fb923c' : '#fde047';
    c.fillText(`${engine.meleePercent}%`, x + w - 12, y + 36);
  } else if (weapon.resType === 'ammo' && pool) {
    c.font = 'bold 20px "JetBrains Mono", Consolas, monospace';
    c.fillStyle = pool.mag <= 0 ? '#f87171' : '#f8fafc';
    c.fillText(
      `${String(pool.mag).padStart(2, '0')}/${String(pool.reserve).padStart(2, '0')}`,
      x + w - 12,
      y + 36,
    );
  } else if (weapon.resType === 'heat') {
    c.font = 'bold 16px "JetBrains Mono", Consolas, monospace';
    c.fillStyle = aim.overheated ? '#ef4444' : '#fb923c';
    c.fillText(`HEAT ${Math.round(aim.heat)}%`, x + w - 12, y + 36);
  } else if (weapon.resType === 'mana') {
    c.font = 'bold 16px "JetBrains Mono", Consolas, monospace';
    c.fillStyle = '#c084fc';
    c.fillText(`MP ${Math.round(aim.mana)}`, x + w - 12, y + 36);
  }

  // Reload progress bar or Mod / Backup Melee footer
  if (aim.reloading && aim.reloadDuration > 0) {
    const pct = clamp01(1 - aim.reloadTimer / aim.reloadDuration);
    c.fillStyle = 'rgba(30, 41, 59, 0.95)';
    c.fillRect(textLeft, y + 46, x + w - 12 - textLeft, 7);
    c.fillStyle = '#fbbf24';
    c.fillRect(textLeft, y + 46, (x + w - 12 - textLeft) * pct, 7);
  } else {
    // Active RPG Mod Chips
    const mods: string[] = [];
    if (weapon.hasLaser) mods.push('★红点');
    if (weapon.ap) mods.push('★破甲');
    if (weapon.badge) mods.push(weapon.badge);
    for (const link of engine.activeModLinks.slice(0, 2)) {
      if (mods.length < 3) mods.push(link);
    }
    c.textAlign = 'left';
    c.font = '10px "JetBrains Mono", "Microsoft YaHei", monospace';
    c.fillStyle = mods.length ? '#fcd34d' : '#94a3b8';
    c.fillText(
      mods.length ? mods.slice(0, 3).join(' · ') : '标准特勤构筑',
      textLeft,
      y + 53,
      x + w - 12 - textLeft,
    );
  }

  // Bottom sub-rail: Backup Melee Condition + F4 Visor Mode Switch Hint
  c.fillStyle = 'rgba(51, 65, 85, 0.5)';
  c.fillRect(x + 10, y + 63, w - 20, 1);

  c.textAlign = 'left';
  c.font = '10px "JetBrains Mono", "Microsoft YaHei", monospace';
  c.fillStyle = engine.meleePercent <= 20 ? '#fca5a5' : '#cbd5e1';
  c.fillText(
    `近战[${engine.meleeName}] ${engine.meleePercent}% · [Space]精防`,
    x + 10,
    y + 78,
  );

  c.textAlign = 'right';
  c.fillStyle = '#64748b';
  c.fillText('[F4]目镜', x + w - 10, y + 78);

  c.restore();
}
