import {
  attackWindupMs,
  inspectPartRpgIntel,
  type ArenaEnemy,
  type ArenaEvent,
  type ArenaIncomingAxe,
  type ArenaSlotEntry,
  type FpsArenaEngine,
} from '../../engine/fps-arena-engine.ts';
import type { FpsAimState } from '../../engine/fps-ballistics.ts';
import type { FpsWeaponSpec } from '../../engine/fps-weapons.ts';
import type { Part } from '../../engine/track.ts';
import type { EyeSide } from '../../engine/enemy-revival.ts';

type Ink = CanvasRenderingContext2D;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

export interface VisorHoveredTarget {
  enemy: ArenaEnemy;
  eye?: EyeSide;
  part: Part;
  partScreenPos: { x: number; y: number };
  headScreenPos: { x: number; y: number };
  executable: boolean;
}

export interface VisorSwitchNotice {
  label: string;
  hint: string;
  accent: string;
  remainingRatio: number; // 1 -> 0
}

export interface FocusTarget {
  eye?: EyeSide;
  uid: string;
  part: 'head' | 'hand' | 'body' | 'legs';
  x: number;
  y: number;
  aligned: boolean;
}

export interface VisorHudRenderInput {
  focusTarget?: FocusTarget;
  engine: FpsArenaEngine;
  weapon: FpsWeaponSpec;
  weaponIcon?: HTMLImageElement | null;
  resolveItemIcon?: (itemId: string, name: string) => HTMLImageElement | null;
  aim: FpsAimState;
  screenAim: { x: number; y: number };
  width: number;
  height: number;
  now: number;
  hurtPulse: number;
  inScope: boolean;
  reducedMotion?: boolean;
  guarding?: boolean;
  meleeCharging?: boolean;
  meleeActive?: boolean;
  meleeHeavy?: boolean;
  crouching?: boolean;
  dodging?: boolean;
  dodgeCooldownRatio?: number;
  grabWarning?: boolean;
  defenseResult?: string;
  switchNotice?: VisorSwitchNotice;
  /** The same pixels, geometry and windup as the active strike. No second aim test in the skin. */
  melee?: ReturnType<FpsArenaEngine['meleePreview']>;
  weaponRaised?: boolean;
  hoveredTarget?: VisorHoveredTarget;
  hoveredAxe?: { axe: ArenaIncomingAxe; screenPos: { x: number; y: number }; inYellow: boolean };
  hoveredProp?: { kind: 'barrel' | 'electric_box'; screenPos: { x: number; y: number } };
}

/** Optional extensions for a drill that draws its own sight and transient contact cues. */
export interface VisorHudRenderer {
  (c: Ink, input: VisorHudRenderInput): void;
  integratedSight?: boolean;
  directionalImpact?: boolean;
  observe?(engine: FpsArenaEngine, events: readonly ArenaEvent[]): void;
  snapshot?(): unknown;
}

interface SlotTheme {
  accent: string;
  bg: string;
  tag: string;
  controls: string;
}

function slotTheme(engine: FpsArenaEngine, slot: ArenaSlotEntry): SlotTheme {
  if (slot.kind === 'heal') {
    return { accent: '#10b981', bg: 'rgba(6, 46, 36, 0.92)', tag: '医疗补给', controls: '左键立即使用' };
  }
  if (slot.kind === 'flash') {
    return { accent: '#38bdf8', bg: 'rgba(8, 36, 56, 0.92)', tag: '战术投掷', controls: '右键瞄准 · 左键投掷' };
  }
  const spec = engine.activeSpecs[slot.key] ?? (slot.weaponId ? engine.activeSpecs[slot.weaponId] : undefined);
  if (!spec || slot.weaponId === 'unarmed') {
    return { accent: '#94a3b8', bg: 'rgba(24, 32, 46, 0.9)', tag: '空手格斗', controls: '左键出拳 · 空格防御' };
  }
  if (spec.paradigm === 'melee') {
    return { accent: '#f97316', bg: 'rgba(54, 22, 8, 0.92)', tag: '近战兵器', controls: '左轻击(蓝) · 右重击(火)' };
  }
  if (spec.drawSeconds || spec.id === 'crossbow') {
    return {
      accent: '#38bdf8',
      bg: 'rgba(8, 34, 52, 0.92)',
      tag: spec.drawSeconds ? '静音蓄力弓' : '自动战术弩',
      controls: spec.drawSeconds ? '右瞄准 · 按住左拉满放箭' : '右瞄准 · 左发射(自动上弦)',
    };
  }
  if (spec.resType === 'heat' || spec.resType === 'mana') {
    return { accent: '#a855f7', bg: 'rgba(38, 16, 58, 0.92)', tag: '异常重火', controls: '右瞄准 · 左蓄能发射' };
  }
  return { accent: '#f59e0b', bg: 'rgba(46, 28, 6, 0.92)', tag: '现代枪械', controls: '右瞄准收束 · 左射击 · R换弹' };
}

export function slotReadout(engine: FpsArenaEngine, slot: ArenaSlotEntry, aim: FpsAimState, digits = 2): {
  text: string;
  empty: boolean;
} {
  if (slot.kind === 'heal') {
    const cnt = engine.healCount;
    return { text: `×${cnt}`, empty: cnt <= 0 };
  }
  if (slot.kind === 'flash') {
    const cnt = engine.flashCount;
    return { text: `×${cnt}`, empty: cnt <= 0 };
  }
  const spec = engine.activeSpecs[slot.key] ?? (slot.weaponId ? engine.activeSpecs[slot.weaponId] : undefined);
  if (!spec || slot.weaponId === 'unarmed') {
    return { text: '空手', empty: false };
  }
  if (spec.paradigm === 'melee') {
    if (slot.caseUid) {
      const inst = engine.board.placed.find((i) => i.uid === slot.caseUid);
      // Unused equipment may have no durability stored yet. The legacy combat knife
      // keeps its own reserve even while a different melee weapon is selected.
      if (engine.realtime && inst && !engine.fieldEquipment && inst.durability === undefined) {
        const pct = inst.id === 'combat_knife'
          ? Math.round(100 * engine.knifeReserve / Math.max(1, engine.maxKnife)) : 100;
        return { text: `${pct}%`, empty: pct <= 0 };
      }
      if (inst && inst.durability !== undefined) {
        const cap =
          engine.equipmentCaps.get(inst.uid) ??
          (inst.id === 'simple_knife' ? 36 : inst.id === 'combat_knife' ? 100 : 60);
        const pct = Math.max(0, Math.min(100, Math.round((100 * inst.durability) / Math.max(1, cap))));
        return { text: `${pct}%`, empty: pct <= 0 };
      }
    }
    return { text: `${engine.meleePercent}%`, empty: engine.meleePercent <= 0 };
  }
  if (spec.resType === 'ammo') {
    const pool = engine.ammoPools[slot.key] ?? engine.ammoPools[spec.id];
    if (pool) {
      return {
        text: `${String(pool.mag).padStart(digits, '0')}/${String(pool.reserve).padStart(digits, '0')}`,
        empty: pool.mag <= 0 && pool.reserve <= 0,
      };
    }
  }
  if (spec.resType === 'heat') {
    return { text: `热${Math.round(aim.heat)}%`, empty: aim.overheated };
  }
  if (spec.resType === 'mana') {
    return { text: `魔${Math.round(aim.mana)}`, empty: aim.mana < 10 };
  }
  return { text: '就绪', empty: false };
}

/**
 * Redesigned Ergonomic FPS-RPG Tactical Visor HUD:
 * 1. Lower-Center All-Equipped Weapons & Items Dock (active weapon dramatically lifted & highlighted)
 * 2. Integrated Biometrics Pod (HP / Stamina / Focus [X]) in central peripheral cone
 * 3. Live Color-Coded Action Signifier Strip at bottom so every action is unmistakably distinct
 * 4. High-visibility Opportunistic Action Banner ([F] Kick / [F] Heavy Non-Lethal Finisher)
 * 5. Real-time Part Weakness Scanner + Mid-Right RPG Callout Feed
 */
export function drawTacticalVisorHud(c: Ink, input: VisorHudRenderInput): void {
  const {
    engine,
    weapon,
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

  // 1. Tactical Focus (Bullet-Time 0.30x) Optical Scan Tint & Corner Frame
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
    tint.addColorStop(1, 'rgba(6, 78, 99, 0.38)');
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

  // Optical visor corner brackets
  if (!inScope) {
    const m = 16;
    const armLen = 22;
    c.strokeStyle =
      hurtPulse > 0.05
        ? `rgba(248, 113, 113, ${0.45 + hurtPulse * 0.5})`
        : focusActive
          ? 'rgba(56, 189, 248, 0.68)'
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

  // Top-center Tactical Focus Pill
  if (focusActive) {
    const cx = width * 0.5;
    const topY = 24;
    c.save();
    c.fillStyle = 'rgba(8, 25, 40, 0.9)';
    c.strokeStyle = '#22d3ee';
    c.lineWidth = 1.6;
    c.beginPath();
    c.roundRect(cx - 156, topY - 13, 312, 26, 13);
    c.fill();
    c.stroke();
    c.fillStyle = '#a5f3fc';
    c.font = 'bold 11.5px "JetBrains Mono", "Microsoft YaHei", monospace';
    c.textAlign = 'center';
    c.fillText(`◈ 战术专注 0.30× 慢动作 · 部位弱点扫描 [X 关闭]`, cx, topY + 4);
    c.restore();
  }

  // 2. High-Visibility Opportunistic Finisher / Kick Callout Banner
  const kickTarget = !engine.interaction ? engine.getExecutionTarget() : null;
  const proneTarget = !engine.interaction && !kickTarget ? engine.getProneFinishTarget() : null;
  if (kickTarget || proneTarget) {
    const isFinish = Boolean(proneTarget);
    const pulse = reducedMotion ? 1 : 0.78 + 0.22 * Math.sin(now * 0.015);
    const cx = width * 0.5;
    const cy = height * 0.22;
    const accent = isFinish ? '#ef4444' : '#facc15';
    const text = isFinish
      ? engine.canFinish
        ? `☠ 按 [F] ${engine.proneFinish.label}重创 (高额重伤 · 不致死)`
        : `⚠ ${engine.finishWarning}`
      : `⚡ 按 [F] 破势震退踢 · 击倒创造重创窗口!`;
    c.save();
    c.globalAlpha = pulse;
    c.font = 'bold 13px "JetBrains Mono", "Microsoft YaHei", monospace';
    const bw = Math.max(240, c.measureText(text).width + 32);
    c.fillStyle = isFinish ? 'rgba(54, 10, 14, 0.92)' : 'rgba(46, 32, 6, 0.92)';
    c.strokeStyle = accent;
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(cx - bw / 2, cy - 17, bw, 34, 6);
    c.fill();
    c.stroke();
    c.fillStyle = isFinish ? '#fecaca' : '#fef08a';
    c.textAlign = 'center';
    c.fillText(text, cx, cy + 5);
    c.restore();
  }

  // 3. Real-Time Part Weakness Scanner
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

  // 4. Mid-Right RPG Combat Callout Feed
  drawRpgCalloutFeed(c, engine, width, height);

  // 5. Lower-Center All-Equipped Weapons & Items Dock + Biometrics Pod + Weapon Switch Banner
  if (!inScope) {
    drawLowerCommandDock(c, input);
    drawActionSignifierStrip(c, input, Boolean(kickTarget), Boolean(proneTarget && engine.canFinish));
  }

  c.restore();
}

function drawLowerCommandDock(c: Ink, input: VisorHudRenderInput): void {
  const { engine, aim, width, height, hurtPulse, resolveItemIcon, switchNotice } = input;
  const slots = engine.slots;
  const unarmed = engine.unarmed;

  // Compact Biometrics Pod + All Equipped Weapons/Items Dock centered in lower peripheral cone
  const bioW = 166;
  const bioGap = 10;
  const slotGap = 6;
  const activeW = 136;
  const inactiveW = 82;
  const unarmedW = 62;
  const baseH = 66;
  const activeH = 82;
  const activeLift = 14;

  // Responsive shrink on narrow viewports so dock always fits cleanly
  const rawSlotsWidth =
    slots.reduce(
      (acc, _s, idx) => acc + (!unarmed && idx === engine.activeSlotIndex ? activeW : inactiveW),
      0,
    ) +
    Math.max(0, slots.length - 1) * slotGap +
    slotGap +
    unarmedW;
  const maxAllowed = Math.max(460, width - 32);
  const scale = Math.min(1, maxAllowed / (bioW + bioGap + rawSlotsWidth));

  const totalW = (bioW + bioGap + rawSlotsWidth) * scale;
  const dockLeft = Math.round((width - totalW) * 0.5);
  const dockBottom = height - 34; // sits cleanly above the 24px Action Signifier Strip

  c.save();
  c.translate(dockLeft, dockBottom);
  c.scale(scale, scale);

  // A. Equipped Passive Case Items / Ammo / Mods Shelf (cleanly above lifted Active pill)
  drawEquippedCaseShelf(c, engine, bioW + bioGap, -activeH - activeLift - 38, rawSlotsWidth, resolveItemIcon);

  // B. Weapon Switch Flash Banner (brief, crisp confirmation when pressing 1-8 or V)
  if (switchNotice && switchNotice.remainingRatio > 0.02) {
    const centerX = bioW + bioGap + rawSlotsWidth * 0.5;
    const bannerY = -activeH - activeLift - 64;
    c.save();
    c.globalAlpha = Math.min(1, switchNotice.remainingRatio * 2.2);
    const fullText = `▶ ${switchNotice.label}  ·  ${switchNotice.hint}`;
    c.font = 'bold 11.5px "JetBrains Mono", "Microsoft YaHei", monospace';
    const bw = Math.max(210, c.measureText(fullText).width + 28);
    c.fillStyle = 'rgba(8, 13, 23, 0.92)';
    c.strokeStyle = switchNotice.accent;
    c.lineWidth = 1.6;
    c.beginPath();
    c.roundRect(centerX - bw / 2, bannerY - 12, bw, 24, 12);
    c.fill();
    c.stroke();
    c.fillStyle = switchNotice.accent;
    c.textAlign = 'center';
    c.fillText(fullText, centerX, bannerY + 4);
    c.restore();
  }

  // C. Compact Biometrics Pod (HP / Stamina / Focus [X]) right beside the weapon dock
  drawCompactBiometricsPod(c, engine, 0, -baseH, bioW, baseH, hurtPulse);

  // D. All Equipped Weapons & Items Slots Row (Active slot lifted & enlarged!)
  let curX = bioW + bioGap;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const isActive = !unarmed && i === engine.activeSlotIndex;
    const cardW = isActive ? activeW : inactiveW;
    const cardH = isActive ? activeH : baseH;
    const cardY = isActive ? -activeH - activeLift : -baseH;
    const theme = slotTheme(engine, slot);
    const readout = slotReadout(engine, slot, aim);
    const iconId = slot.weaponId ?? (slot.kind === 'heal' ? 'spray' : slot.key);
    const icon = resolveItemIcon?.(iconId, slot.label) ?? null;

    c.save();

    // Soft glow behind active weapon card
    if (isActive) {
      c.shadowColor = theme.accent;
      c.shadowBlur = 18;
    }

    // Card Background & Border
    c.fillStyle = isActive ? theme.bg : 'rgba(9, 14, 24, 0.84)';
    c.strokeStyle = isActive
      ? theme.accent
      : readout.empty
        ? 'rgba(239, 68, 68, 0.45)'
        : 'rgba(100, 116, 139, 0.42)';
    c.lineWidth = isActive ? 2.2 : 1.2;
    c.beginPath();
    c.roundRect(curX, cardY, cardW, cardH, 6);
    c.fill();
    c.stroke();
    c.shadowBlur = 0;

    // Luminous top accent bar on Active weapon
    if (isActive) {
      c.fillStyle = theme.accent;
      c.fillRect(curX + 4, cardY + 1, cardW - 8, 3.5);

      // Floating "当前装备" pill above active card
      c.fillStyle = theme.accent;
      c.beginPath();
      c.roundRect(curX + cardW * 0.5 - 32, cardY - 15, 64, 14, 7);
      c.fill();
      c.fillStyle = '#090d16';
      c.font = 'bold 9px "JetBrains Mono", "Microsoft YaHei", monospace';
      c.textAlign = 'center';
      c.fillText('▲ 当前装备', curX + cardW * 0.5, cardY - 5);
    }

    // Keycap number badge ([1]..[N])
    c.fillStyle = isActive ? theme.accent : 'rgba(30, 41, 59, 0.95)';
    c.beginPath();
    c.roundRect(curX + 5, cardY + 6, 16, 15, 3);
    c.fill();
    c.fillStyle = isActive ? '#090d16' : '#cbd5e1';
    c.font = 'bold 10px "JetBrains Mono", Consolas, monospace';
    c.textAlign = 'center';
    c.fillText(String(i + 1), curX + 13, cardY + 17);

    // Weapon/Item Icon
    if (icon && icon.complete && icon.naturalWidth > 0) {
      const boxW = isActive ? 48 : 34;
      const boxH = isActive ? 34 : 26;
      const boxX = isActive ? curX + 26 : curX + (cardW - boxW) * 0.5 + 4;
      const boxY = isActive ? cardY + 8 : cardY + 6;
      const s = Math.min(boxW / icon.naturalWidth, boxH / icon.naturalHeight);
      const dw = icon.naturalWidth * s;
      const dh = icon.naturalHeight * s;
      c.drawImage(icon, boxX + (boxW - dw) / 2, boxY + (boxH - dh) / 2, dw, dh);
    }

    // Reload overlay bar directly on active weapon card
    if (isActive && aim.reloading && aim.reloadDuration > 0) {
      const pct = clamp01(1 - aim.reloadTimer / aim.reloadDuration);
      c.fillStyle = 'rgba(251, 191, 36, 0.25)';
      c.fillRect(curX + 2, cardY + cardH - 18, (cardW - 4) * pct, 16);
    }

    if (isActive) {
      // Big high-contrast resource readout on top-right of active card
      c.textAlign = 'right';
      c.font = 'bold 16px "JetBrains Mono", Consolas, monospace';
      c.fillStyle = readout.empty ? '#f87171' : '#ffffff';
      c.fillText(readout.text, curX + cardW - 8, cardY + 25);

      // Category tag
      c.font = 'bold 9px "JetBrains Mono", "Microsoft YaHei", monospace';
      c.fillStyle = theme.accent;
      c.fillText(theme.tag, curX + cardW - 8, cardY + 40);

      // Full Weapon Name
      c.textAlign = 'left';
      c.fillStyle = '#f8fafc';
      c.font = 'bold 12px "Microsoft YaHei", sans-serif';
      c.fillText(slot.label, curX + 8, cardY + 59, cardW - 16);

      // Active weapon quick control hint strip inside bottom of card
      c.fillStyle = 'rgba(2, 6, 23, 0.52)';
      c.fillRect(curX + 3, cardY + cardH - 16, cardW - 6, 13);
      c.fillStyle = '#e2e8f0';
      c.font = '9px "Microsoft YaHei", sans-serif';
      c.textAlign = 'center';
      c.fillText(theme.controls, curX + cardW * 0.5, cardY + cardH - 6, cardW - 10);
    } else {
      // Compact Name & Resource for inactive slots
      c.textAlign = 'center';
      c.fillStyle = readout.empty ? '#fca5a5' : '#cbd5e1';
      c.font = 'bold 10px "Microsoft YaHei", sans-serif';
      c.fillText(slot.label, curX + cardW * 0.5, cardY + 45, cardW - 8);

      c.font = 'bold 11px "JetBrains Mono", Consolas, monospace';
      c.fillStyle = readout.empty ? '#f87171' : '#f8fafc';
      c.fillText(readout.text, curX + cardW * 0.5, cardY + 60, cardW - 8);
    }

    c.restore();
    curX += cardW + slotGap;
  }

  // E. [V] Unarmed / Quick-Toggle Card on the right end of the dock
  const vY = unarmed ? -baseH - activeLift : -baseH;
  const vH = unarmed ? baseH + activeLift : baseH;
  c.save();
  c.fillStyle = unarmed ? 'rgba(51, 65, 85, 0.94)' : 'rgba(9, 14, 24, 0.78)';
  c.strokeStyle = unarmed ? '#f8fafc' : 'rgba(100, 116, 139, 0.36)';
  c.lineWidth = unarmed ? 2 : 1.1;
  c.beginPath();
  c.roundRect(curX, vY, unarmedW, vH, 6);
  c.fill();
  c.stroke();

  c.fillStyle = unarmed ? '#f8fafc' : 'rgba(30, 41, 59, 0.95)';
  c.beginPath();
  c.roundRect(curX + 5, vY + 6, 16, 15, 3);
  c.fill();
  c.fillStyle = unarmed ? '#090d16' : '#cbd5e1';
  c.font = 'bold 10px "JetBrains Mono", Consolas, monospace';
  c.textAlign = 'center';
  c.fillText('V', curX + 13, vY + 17);

  c.fillStyle = unarmed ? '#ffffff' : '#94a3b8';
  c.font = 'bold 10.5px "Microsoft YaHei", sans-serif';
  c.fillText(unarmed ? '空手中' : '切空手', curX + unarmedW * 0.5, vY + (unarmed ? 46 : 42));
  c.font = '9px "JetBrains Mono", "Microsoft YaHei", monospace';
  c.fillStyle = unarmed ? '#fde047' : '#64748b';
  c.fillText(unarmed ? 'V 持械' : '徒手', curX + unarmedW * 0.5, vY + (unarmed ? 62 : 57));
  c.restore();

  c.restore();
}

function drawEquippedCaseShelf(
  c: Ink,
  engine: FpsArenaEngine,
  x: number,
  y: number,
  maxWidth: number,
  resolveItemIcon?: (itemId: string, name: string) => HTMLImageElement | null,
): void {
  // Collect all non-weapon equipped items (ammo, mods, shields, materials) from the player's case
  const weaponOrSlotIds = new Set(
    engine.slots.map((s) => s.weaponId).filter((v): v is string => Boolean(v)),
  );
  const grouped = new Map<string, { id: string; name: string; count: number; isMod: boolean }>();
  for (const inst of engine.board.placed) {
    if (weaponOrSlotIds.has(inst.id)) continue;
    const def = engine.board.getDef(inst);
    const name = def?.name ?? inst.id;
    const isMod = def?.type === 'attachment';
    const prev = grouped.get(inst.id);
    if (prev) prev.count += inst.count ?? 1;
    else grouped.set(inst.id, { id: inst.id, name, count: inst.count ?? 1, isMod });
  }
  const entries = [...grouped.values()];
  if (!entries.length) return;

  const activeAmmoId = engine.activeWeapon.caseAmmoId;
  let curX = x;
  c.save();
  c.font = 'bold 9.5px "JetBrains Mono", "Microsoft YaHei", monospace';

  for (const entry of entries) {
    const isMatchedAmmo = Boolean(activeAmmoId && entry.id === activeAmmoId);
    const shortName = entry.name.length > 6 ? entry.name.slice(0, 6) : entry.name;
    const label = entry.count > 1 ? `${shortName}×${entry.count}` : shortName;
    const icon = resolveItemIcon?.(entry.id, entry.name) ?? null;
    const hasIcon = Boolean(icon && icon.complete && icon.naturalWidth > 0);
    const pillW = Math.ceil(c.measureText(label).width + (hasIcon ? 26 : 12));
    if (curX + pillW > x + maxWidth) break;

    c.fillStyle = isMatchedAmmo
      ? 'rgba(54, 34, 6, 0.88)'
      : entry.isMod
        ? 'rgba(38, 16, 58, 0.85)'
        : 'rgba(9, 14, 24, 0.76)';
    c.strokeStyle = isMatchedAmmo
      ? '#f59e0b'
      : entry.isMod
        ? '#c084fc'
        : 'rgba(100, 116, 139, 0.35)';
    c.lineWidth = isMatchedAmmo ? 1.3 : 1;
    c.beginPath();
    c.roundRect(curX, y, pillW, 19, 4);
    c.fill();
    c.stroke();

    if (hasIcon && icon) {
      const s = Math.min(14 / icon.naturalWidth, 14 / icon.naturalHeight);
      const dw = icon.naturalWidth * s;
      const dh = icon.naturalHeight * s;
      c.drawImage(icon, curX + 4 + (14 - dw) / 2, y + 2.5 + (14 - dh) / 2, dw, dh);
    }

    c.textAlign = 'left';
    c.fillStyle = isMatchedAmmo ? '#fde68a' : entry.isMod ? '#e9d5ff' : '#cbd5e1';
    c.fillText(label, curX + (hasIcon ? 21 : 6), y + 13);
    curX += pillW + 5;
  }
  c.restore();
}

function drawCompactBiometricsPod(
  c: Ink,
  engine: FpsArenaEngine,
  x: number,
  y: number,
  w: number,
  h: number,
  hurtPulse: number,
): void {
  const hpRatio = clamp01(engine.hp / Math.max(1, engine.maxHp));
  const stRatio = clamp01(engine.stamina / Math.max(1, engine.maxStamina));
  const focusRatio = engine.rpgFocus.ratio;
  const focusOn = engine.rpgFocus.active;

  c.save();
  c.fillStyle = 'rgba(8, 13, 23, 0.88)';
  c.strokeStyle =
    hurtPulse > 0.05
      ? '#ef4444'
      : hpRatio < 0.3
        ? '#f97316'
        : focusOn
          ? '#22d3ee'
          : 'rgba(100, 116, 139, 0.45)';
  c.lineWidth = hurtPulse > 0.05 || focusOn ? 1.8 : 1.2;
  c.beginPath();
  c.roundRect(x, y, w, h, 6);
  c.fill();
  c.stroke();

  const barX = x + 46;
  const barW = w - 54;

  // HP
  c.font = 'bold 10px "JetBrains Mono", Consolas, monospace';
  c.textAlign = 'left';
  c.fillStyle = hpRatio < 0.3 ? '#fca5a5' : '#86efac';
  c.fillText(`HP ${Math.max(0, Math.ceil(engine.hp))}`, x + 7, y + 17);
  c.fillStyle = 'rgba(30, 41, 59, 0.95)';
  c.fillRect(barX, y + 9, barW, 9);
  c.fillStyle = hpRatio < 0.3 ? '#ef4444' : '#22c55e';
  c.fillRect(barX, y + 9, barW * hpRatio, 9);

  // Stamina + 20-block tick
  c.fillStyle = stRatio < 0.2 ? '#fdba74' : '#fde047';
  c.fillText(`体 ${Math.round(engine.stamina)}`, x + 7, y + 37);
  c.fillStyle = 'rgba(30, 41, 59, 0.95)';
  c.fillRect(barX, y + 29, barW, 8);
  c.fillStyle = stRatio < 0.2 ? '#f97316' : '#eab308';
  c.fillRect(barX, y + 29, barW * stRatio, 8);
  const blockTickX = barX + barW * (20 / Math.max(1, engine.maxStamina));
  c.fillStyle = 'rgba(255,255,255,0.65)';
  c.fillRect(blockTickX, y + 28, 1.5, 10);

  // Focus [X]
  c.fillStyle = focusOn ? '#67e8f9' : '#7dd3fc';
  c.fillText(`专 ${Math.round(engine.rpgFocus.value)}`, x + 7, y + 56);
  c.fillStyle = 'rgba(30, 41, 59, 0.95)';
  c.fillRect(barX, y + 48, barW, 8);
  c.fillStyle = focusOn ? '#22d3ee' : '#38bdf8';
  c.fillRect(barX, y + 48, barW * focusRatio, 8);

  c.restore();
}

/**
 * Bottom-most live Action Signifier Strip:
 * Gives every combat operation its own distinct color pill & live active glow
 * so players can immediately distinguish Firing / Aiming / Light / Heavy / Guard / Dodge / Crouch / Finisher / Focus.
 */
function drawActionSignifierStrip(
  c: Ink,
  input: VisorHudRenderInput,
  kickReady: boolean,
  finishReady: boolean,
): void {
  const { engine, weapon, aim, width, height } = input;
  const isMelee = engine.unarmed || weapon.paradigm === 'melee';
  const isBow = Boolean(weapon.drawSeconds);
  const pool = engine.activeAmmo;
  const ammoEmpty = weapon.resType === 'ammo' && !!pool && pool.mag <= 0;

  interface ActionPill {
    key: string;
    label: string;
    accent: string;
    active: boolean;
    urgent?: boolean;
  }

  const pills: ActionPill[] = [
    {
      key: '左键',
      label: engine.unarmed ? '出拳' : isMelee ? '轻击' : isBow ? '蓄力箭' : '射击',
      accent: isMelee ? '#38bdf8' : '#f59e0b',
      active: Boolean(
        (isMelee && input.meleeActive && !input.meleeHeavy) ||
          (!isMelee && aim.flashTimer > 0) ||
          (isBow && engine.drawFraction > 0.02),
      ),
    },
    {
      key: '右键',
      label: isMelee ? '蓄力重击' : '瞄准扫描',
      accent: isMelee ? '#f97316' : '#fde047',
      active: Boolean(
        (isMelee && (input.meleeCharging || (input.meleeActive && input.meleeHeavy))) ||
          (!isMelee && aim.adsProgress > 0.2),
      ),
    },
    {
      key: 'R',
      label: aim.reloading ? '装填中' : '装填',
      accent: '#fbbf24',
      active: aim.reloading,
      urgent: ammoEmpty && !aim.reloading,
    },
    {
      key: 'Space',
      label: input.guarding ? '格挡中' : '格挡/精防',
      accent: '#3b82f6',
      active: Boolean(input.guarding),
    },
    {
      key: 'Shift',
      label: input.dodging ? '闪避中' : '闪避',
      accent: '#34d399',
      active: Boolean(input.dodging),
    },
    {
      key: 'E',
      label: input.grabWarning ? '快蹲避!' : input.crouching ? '蹲伏中' : '蹲伏',
      accent: input.grabWarning ? '#fb923c' : '#2dd4bf',
      active: Boolean(input.crouching),
      urgent: Boolean(input.grabWarning),
    },
    {
      key: 'F',
      label: finishReady ? '重创处决!' : kickReady ? '震退踢!' : '震退/重创',
      accent: finishReady ? '#ef4444' : '#facc15',
      active: finishReady || kickReady,
      urgent: finishReady || kickReady,
    },
    {
      key: 'X',
      label: engine.rpgFocus.active ? '专注 0.3×' : '战术专注',
      accent: '#22d3ee',
      active: engine.rpgFocus.active,
    },
  ];

  c.save();
  c.font = 'bold 10px "JetBrains Mono", "Microsoft YaHei", monospace';
  const gap = 6;
  const widths = pills.map((p) => Math.ceil(c.measureText(`${p.key} ${p.label}`).width + 16));
  const totalW = widths.reduce((a, b) => a + b, 0) + gap * (pills.length - 1);
  const scale = Math.min(1, (width - 24) / Math.max(1, totalW));

  c.translate((width - totalW * scale) * 0.5, height - 24);
  c.scale(scale, scale);

  let x = 0;
  for (let i = 0; i < pills.length; i++) {
    const p = pills[i];
    const pw = widths[i];
    const lit = p.active || p.urgent;

    c.fillStyle = lit ? `${p.accent}33` : 'rgba(8, 13, 23, 0.78)';
    c.strokeStyle = lit ? p.accent : 'rgba(100, 116, 139, 0.32)';
    c.lineWidth = lit ? 1.6 : 1;
    c.beginPath();
    c.roundRect(x, 0, pw, 19, 4);
    c.fill();
    c.stroke();

    // Accent dot
    c.fillStyle = p.accent;
    c.fillRect(x + 3, 4, 2.5, 11);

    c.textAlign = 'left';
    c.fillStyle = lit ? '#ffffff' : '#94a3b8';
    c.fillText(p.key, x + 9, 13);
    const kw = c.measureText(p.key).width;
    c.fillStyle = lit ? p.accent : '#cbd5e1';
    c.fillText(p.label, x + 13 + kw, 13);

    x += pw + gap;
  }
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
  c.font = 'bold 11px "JetBrains Mono", "Microsoft YaHei", monospace';
  const w = Math.max(140, c.measureText(text).width + 20);
  c.fillStyle = 'rgba(9, 14, 24, 0.88)';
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

  const cardW = 236;
  const cardH = 76;
  const placeLeft = screenAim.x > width * 0.66;
  const cardX = placeLeft
    ? Math.max(18, screenAim.x - 52 - cardW)
    : Math.min(width - cardW - 18, screenAim.x + 52);
  const cardY = Math.max(52, Math.min(height - 205, screenAim.y - cardH * 0.5));

  c.strokeStyle = `${intel.accent}88`;
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(partScreenPos.x + (placeLeft ? -r : r), partScreenPos.y);
  c.lineTo(placeLeft ? cardX + cardW : cardX, cardY + 22);
  c.stroke();

  c.fillStyle = 'rgba(8, 13, 23, 0.9)';
  c.strokeStyle = executable ? '#facc15' : intel.accent;
  c.lineWidth = 1.5;
  c.beginPath();
  c.roundRect(cardX, cardY, cardW, cardH, 5);
  c.fill();
  c.stroke();

  const foeName = enemy.revealed ? enemy.spec.name : '未知个体';
  c.fillStyle = '#f8fafc';
  c.font = 'bold 11.5px "JetBrains Mono", "Microsoft YaHei", monospace';
  c.textAlign = 'left';
  c.fillText(`${foeName} ${Math.ceil(enemy.hp)}/${enemy.spec.maxHp}`, cardX + 9, cardY + 16);

  const tags: string[] = [];
  if (executable) tags.push('[F]重创');
  else if (enemy.shieldHp > 0) tags.push(`盾${Math.ceil(enemy.shieldHp)}`);
  if (enemy.frozenTimer > 0) tags.push('冻结');
  if (enemy.burnTimer > 0) tags.push('灼烧');
  if (enemy.chargeMs > 0) {
    const inParry = engine.isEnemyInYellowWindow(enemy);
    tags.push(
      inParry
        ? '◈精防!'
        : `蓄力${Math.round((100 * enemy.chargeMs) / Math.max(1, attackWindupMs(enemy)))}%`,
    );
  }
  if (tags.length) {
    c.fillStyle = executable ? '#fde047' : '#7dd3fc';
    c.font = 'bold 10px "JetBrains Mono", "Microsoft YaHei", monospace';
    c.textAlign = 'right';
    c.fillText(tags.slice(0, 2).join(' '), cardX + cardW - 8, cardY + 16);
  }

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

  c.fillStyle = intel.accent;
  c.font = 'bold 11px "JetBrains Mono", "Microsoft YaHei", monospace';
  c.textAlign = 'left';
  c.fillText(
    `▶ ${intel.partName} [${intel.roleTag}]${intel.outOfRange ? ' · 超距' : ''}`,
    cardX + 9,
    cardY + 48,
  );

  c.fillStyle = '#cbd5e1';
  c.font = '10px "Microsoft YaHei", sans-serif';
  c.fillText(intel.advice, cardX + 9, cardY + 66, cardW - 18);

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
  const baseX = width - 18;
  let curY = Math.max(82, height * 0.18);

  c.save();
  for (const item of feed) {
    const ageMs = Math.max(0, nowWall - item.wallTimeMs);
    if (ageMs > 2800) continue;
    const alpha = ageMs < 2100 ? 1 : 1 - (ageMs - 2100) / 700;
    c.globalAlpha = clamp01(alpha);

    const text = `${item.title}  ${item.detail}`;
    c.font = 'bold 11px "JetBrains Mono", "Microsoft YaHei", monospace';
    const w = Math.min(280, c.measureText(text).width + 22);
    const x = baseX - w;

    c.fillStyle = 'rgba(8, 13, 23, 0.85)';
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
