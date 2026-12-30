import type { ArenaEnemy, ArenaEvent } from './fps-arena-types.ts';
import type { FpsWeaponSpec } from './fps-weapons.ts';
import { labels, type Part } from './track.ts';

export const TACTICAL_FOCUS_SPEC = {
  max: 100,
  minToActivate: 15,
  worldTimeScale: 0.3,
  drainPerRealSec: 28,
  regenPerRealSec: 10,
  gainOnCrit: 14,
  gainOnParry: 28,
  gainOnExecute: 22,
  gainOnCombo: 18,
} as const;

export const RPG_COMBAT_PACING = {
  /** Enemy movement speed multiplier (halved: 0.5x). */
  enemySpeedMult: 0.5,
  /** Enemy attack windup & recovery cadence multiplier (halved: 0.5x). */
  enemyAttackSpeedMult: 0.5,
  /** Enemy Max HP multiplier (doubled: 2.0x) so RPG builds & part breaks matter. */
  enemyHpMult: 2.0,
  /** Flying projectile flight duration multiplier for readable tactical interception. */
  projectileDurationMult: 1.65,
  /** Non-lethal heavy finisher damage ratio against enemy max HP. */
  finisherHpRatio: 0.38,
  /** Hard cap ratio for a single heavy finisher hit. */
  finisherMaxHpRatio: 0.44,
  /** Minimum heavy finisher damage before difficulty/armor scaling. */
  finisherMinDamage: 76,
  /** Post-finisher enemy recovery stagger so surviving target cannot counter-slap immediately. */
  finisherSurviveRecoveryMs: 1150,
} as const;

export type RpgCalloutCategory =
  | 'crit'
  | 'limb'
  | 'armor'
  | 'parry'
  | 'execute'
  | 'synergy'
  | 'hazard';

export interface RpgCombatCallout {
  id: number;
  simTimeMs: number;
  wallTimeMs: number;
  category: RpgCalloutCategory;
  title: string;
  detail: string;
  accent: string;
  part?: Part;
  dmg?: number;
}

export interface PartRpgIntel {
  part: Part;
  partName: string;
  roleTag: string;
  advice: string;
  accent: string;
  outOfRange: boolean;
  executable: boolean;
}

/**
 * Pure headless Tactical Focus (bullet-time) state & RPG combat event translator.
 * Zero DOM / Vue dependencies; remains completely inert (1.0x scale) unless toggled.
 */
export class TacticalFocusController {
  value: number = TACTICAL_FOCUS_SPEC.max;
  readonly max: number = TACTICAL_FOCUS_SPEC.max;
  active = false;
  wallTimeMs = 0;

  private seq = 0;
  private readonly feed: RpgCombatCallout[] = [];
  private readonly maxFeedSize = 5;
  private seenEvents = new WeakSet<ArenaEvent>();

  get ratio(): number {
    return Math.max(0, Math.min(1, this.value / Math.max(1, this.max)));
  }

  get worldScale(): number {
    return this.active ? TACTICAL_FOCUS_SPEC.worldTimeScale : 1;
  }

  get callouts(): readonly RpgCombatCallout[] {
    return this.feed;
  }

  reset(): void {
    this.value = this.max;
    this.active = false;
    this.wallTimeMs = 0;
    this.seq = 0;
    this.feed.length = 0;
    this.seenEvents = new WeakSet<ArenaEvent>();
  }

  toggle(canActivate = true): boolean {
    if (this.active) {
      this.active = false;
      return false;
    }
    if (!canActivate || this.value < TACTICAL_FOCUS_SPEC.minToActivate) {
      return false;
    }
    this.active = true;
    return true;
  }

  deactivate(): void {
    this.active = false;
  }

  reward(amount: number): number {
    if (amount <= 0) return 0;
    const before = this.value;
    this.value = Math.min(this.max, this.value + amount);
    return Math.round(this.value - before);
  }

  /**
   * Steps real wall-clock milliseconds for focus drain/regen and returns
   * the effective simulation frame milliseconds to feed into CombatClock.
   */
  stepRealFrameMs(rawFrameMs: number, forceDeactivate = false): number {
    if (!Number.isFinite(rawFrameMs) || rawFrameMs <= 0) return 0;
    const clampedRealMs = Math.min(250, rawFrameMs);
    this.wallTimeMs += clampedRealMs;
    if (forceDeactivate && this.active) {
      this.active = false;
    }
    if (this.active) {
      const scaledMs = rawFrameMs * TACTICAL_FOCUS_SPEC.worldTimeScale;
      this.value = Math.max(
        0,
        this.value - (clampedRealMs / 1000) * TACTICAL_FOCUS_SPEC.drainPerRealSec,
      );
      if (this.value <= 0.01) {
        this.value = 0;
        this.active = false;
      }
      return scaledMs;
    }
    if (this.value < this.max) {
      this.value = Math.min(
        this.max,
        this.value + (clampedRealMs / 1000) * TACTICAL_FOCUS_SPEC.regenPerRealSec,
      );
    }
    return rawFrameMs;
  }

  private pushCallout(entry: Omit<RpgCombatCallout, 'id' | 'wallTimeMs'>): RpgCombatCallout {
    const item: RpgCombatCallout = {
      ...entry,
      id: ++this.seq,
      wallTimeMs: this.wallTimeMs,
    };
    this.feed.unshift(item);
    if (this.feed.length > this.maxFeedSize) {
      this.feed.length = this.maxFeedSize;
    }
    return item;
  }

  /**
   * Translates raw ArenaEvents from a frame/action into concise, non-spammy RPG callouts
   * while rewarding Tactical Focus on weakpoint crits, parries, executions, and elemental combos.
   */
  ingestEvents(events: readonly ArenaEvent[], simTimeMs: number): RpgCombatCallout[] {
    if (!events.length) return [];
    const added: RpgCombatCallout[] = [];

    let aggHitCount = 0;
    let aggHitDmg = 0;
    let aggCrit = false;
    let aggArmor = false;
    let aggPart: Part | undefined;
    let aggRefund = false;
    let stopped: boolean | undefined;
    let duelHit: ArenaEvent['duelHit'];

    for (const ev of events) {
      if (this.seenEvents.has(ev)) continue;
      this.seenEvents.add(ev);
      if (ev.kind === 'parry' || ev.kind === 'axe_intercept') {
        const gain = this.reward(TACTICAL_FOCUS_SPEC.gainOnParry);
        const modNote =
          ev.resourceRefund || ev.secondaryRefund ? ' · 星标返还' : '';
        added.push(
          this.pushCallout({
            simTimeMs,
            category: 'parry',
            title: ev.kind === 'axe_intercept' ? '凌空断斧' : '战术精防',
            detail: `${ev.label}${modNote}${gain > 0 ? ` · 专注 +${gain}` : ''}`,
            accent: ev.kind === 'axe_intercept' ? '#fbbf24' : '#38bdf8',
          }),
        );
      } else if (ev.kind === 'execute') {
        const gain = this.reward(TACTICAL_FOCUS_SPEC.gainOnExecute);
        added.push(
          this.pushCallout({
            simTimeMs,
            category: 'execute',
            title: ev.survivedFinish ? '倒地重创' : ev.isProneFinish ? '致命终结' : '破势震退',
            detail: `${ev.label}${gain > 0 ? ` · 专注 +${gain}` : ''}`,
            accent: ev.isProneFinish ? '#f87171' : '#fcd34d',
            dmg: ev.dmg,
          }),
        );
      } else if (ev.kind === 'shatter' || ev.kind === 'overload' || ev.kind === 'prop') {
        const gain = this.reward(TACTICAL_FOCUS_SPEC.gainOnCombo);
        const title =
          ev.kind === 'shatter'
            ? '碎冰暴击'
            : ev.kind === 'overload'
              ? '电弧过载'
              : '环境引爆';
        added.push(
          this.pushCallout({
            simTimeMs,
            category: ev.kind === 'prop' ? 'hazard' : 'synergy',
            title,
            detail: `${ev.label}${gain > 0 ? ` · 专注 +${gain}` : ''}`,
            accent: ev.kind === 'shatter' ? '#7dd3fc' : ev.kind === 'overload' ? '#e879f9' : '#fb923c',
            dmg: ev.dmg,
          }),
        );
      } else if (ev.kind === 'ricochet' || ev.kind === 'shield_absorb') {
        added.push(
          this.pushCallout({
            simTimeMs,
            category: 'armor',
            title: ev.kind === 'shield_absorb' ? '护盾吸收' : '装甲跳弹',
            detail:
              ev.kind === 'shield_absorb'
                ? `${ev.label} · 需破甲矢 / 电弧削盾`
                : `${ev.label} · 切换弱点或破甲武器`,
            accent: '#94a3b8',
          }),
        );
      } else if (ev.kind === 'hit') {
        duelHit ??= ev.duelHit;
        aggHitCount++;
        aggHitDmg += ev.dmg ?? 0;
        if (!ev.duelHit || !ev.isArmor) {
          if (ev.isCrit || ev.part === 'head' || ev.part === 'weak') aggCrit = true;
        }
        if (ev.isArmor) aggArmor = true;
        if (!aggPart || ev.part === 'head' || ev.part === 'weak') aggPart = ev.part;
        if (ev.resourceRefund || ev.secondaryRefund) aggRefund = true;
        if (ev.stoppedAttack !== undefined) stopped = stopped || ev.stoppedAttack;
      }
    }

    if (aggHitCount > 0) {
      const partLabel = aggPart ? labels[aggPart] : '躯干';
      const gain = aggCrit ? this.reward(TACTICAL_FOCUS_SPEC.gainOnCrit) : 0;
      const multiTag = aggHitCount > 1 ? ` ×${aggHitCount}` : '';
      const synTag = aggRefund ? ' · 星标联动' : '';
      const focusTag = gain > 0 ? ` · 专注 +${gain}` : '';
      if (duelHit) {
        added.push(this.pushCallout({
          simTimeMs, category: aggArmor ? 'armor' : aggCrit ? 'crit' : 'limb', title: duelHit.title,
          detail: aggHitDmg ? `${partLabel} -${aggHitDmg}` : duelHit.title,
          accent: aggArmor ? '#85d9ff' : '#ffbf50', part: aggPart, dmg: aggHitDmg,
        }));
      } else if (stopped) {
        added.push(this.pushCallout({
          simTimeMs, category: 'limb', title: '打断', detail: `${partLabel} -${aggHitDmg}`,
          accent: '#ffbf50', part: aggPart, dmg: aggHitDmg,
        }));
      } else if (aggArmor && !aggCrit) {
        added.push(
          this.pushCallout({
            simTimeMs,
            category: 'armor',
            title: `受甲减伤${multiTag}`,
            detail: `${partLabel} -${aggHitDmg}${synTag}`,
            accent: '#cbd5e1',
            part: aggPart,
            dmg: aggHitDmg,
          }),
        );
      } else if (aggCrit) {
        added.push(
          this.pushCallout({
            simTimeMs,
            category: 'crit',
            title: `要害暴击${multiTag}`,
            detail: `${partLabel} -${aggHitDmg}${synTag}${focusTag}`,
            accent: '#facc15',
            part: aggPart,
            dmg: aggHitDmg,
          }),
        );
      } else if (aggPart === 'hand' || aggPart === 'legs') {
        added.push(
          this.pushCallout({
            simTimeMs,
            category: 'limb',
            title: aggPart === 'hand'
              ? stopped === false ? '命中持械手' : `肢体打断${multiTag}`
              : `下肢削韧${multiTag}`,
            detail: `${partLabel} -${aggHitDmg}${synTag}`,
            accent: '#34d399',
            part: aggPart,
            dmg: aggHitDmg,
          }),
        );
      } else if (aggRefund || aggHitDmg >= 18 || stopped !== undefined) {
        added.push(
          this.pushCallout({
            simTimeMs,
            category: aggRefund ? 'synergy' : 'limb',
            title: aggRefund ? '配件协同' : `有效命中${multiTag}`,
            detail: `${partLabel} -${aggHitDmg}${synTag}`,
            accent: aggRefund ? '#a78bfa' : '#e2e8f0',
            part: aggPart,
            dmg: aggHitDmg,
          }),
        );
      }
    }

    return added;
  }
}

export function inspectPartRpgIntel(
  enemy: ArenaEnemy,
  part: Part,
  weapon: FpsWeaponSpec,
): PartRpgIntel {
  const partName = labels[part] ?? '躯干';
  const outOfRange = enemy.distance > weapon.range;
  const executable = Boolean(enemy.downMs > 0 || enemy.proneMs || enemy.stunMs > 0);

  if (enemy.shieldHp > 0 && !weapon.ap) {
    return {
      part,
      partName,
      roleTag: `SHIELD ${Math.ceil(enemy.shieldHp)}`,
      advice: '能量护盾覆盖 · 优先破甲弩矢 / 电箱 / 热能贯穿',
      accent: '#38bdf8',
      outOfRange,
      executable,
    };
  }

  if (part === 'head' || part === 'weak') {
    return {
      part,
      partName,
      roleTag: part === 'weak' ? 'EXPOSED CORE' : 'WEAKPOINT CRIT',
      advice: '高倍暴击要害 · 收束满焦命中回复战术专注',
      accent: '#facc15',
      outOfRange,
      executable,
    };
  }

  if (part === 'hand') {
    return {
      part,
      partName,
      roleTag: enemy.spec.ranged ? 'DISARM THROW' : 'LIMB INTERRUPT',
      advice: enemy.spec.ranged
        ? '打断投掷 / 射击前摇，封锁远程压制'
        : '削弱近战挥击判定，制造安全换弹窗口',
      accent: '#fb923c',
      outOfRange,
      executable,
    };
  }

  if (part === 'legs') {
    return {
      part,
      partName,
      roleTag: 'STAGGER → [F]',
      advice: '累积破势打跪目标，贴近按 [F] 触发黑闪终结',
      accent: '#34d399',
      outOfRange,
      executable,
    };
  }

  if (part === 'shell') {
    return {
      part,
      partName,
      roleTag: 'HEAVY SHELL',
      advice: '未知重甲外壳 · 建议扫描弱点或用元素/重火破防',
      accent: '#94a3b8',
      outOfRange,
      executable,
    };
  }

  return {
    part,
    partName,
    roleTag: enemy.frozenTimer > 0 ? 'FROZEN ×2.2+' : 'CENTER MASS',
    advice:
      enemy.frozenTimer > 0
        ? '冻结易伤状态 · 重击或高单发可触发碎冰倍伤'
        : '最大受弹面积 · 适合移动压制与连发叠异常',
    accent: enemy.frozenTimer > 0 ? '#7dd3fc' : '#e2e8f0',
    outOfRange,
    executable,
  };
}
