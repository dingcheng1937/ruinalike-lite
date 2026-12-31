import type { FpsArenaEngine } from '../../engine/fps-arena-engine.ts';
import type { FpsAimState } from '../../engine/fps-ballistics.ts';

// Read the actual raise, cycle and draw state. Never start another timer.
export function archeryReadout(c: FpsArenaEngine, aim: FpsAimState, raised: boolean,
  raising: boolean, needsRelease: boolean) {
  const bow = !!c.activeWeapon.drawSeconds;
  if (!bow && c.activeWeapon.id !== 'crossbow') return;
  if (!bow && aim.reloading) {
    return { label: '上弦中', progress: 1 - aim.reloadTimer / aim.reloadDuration };
  }
  const ammo = c.activeAmmo;
  if (!ammo?.mag) {
    if (!bow && ammo?.reserve) return { label: '自动上弦中' };
    return;
  }
  if (aim.fireCooldown > 0) return;
  if (!raised) {
    if (c.stats.shotsFired) return;
    return { label: raising ? '瞄准中…' : '按住右键瞄准' };
  }
  if (needsRelease) return { label: bow ? '松开左键，再按住拉弓' : '松开左键，再按发射' };
  if (!bow) return c.stats.shotsFired ? undefined : { label: '左键发射' };
  const progress = c.drawFraction;
  if (!progress) return c.stats.shotsFired ? undefined : { label: '按住左键拉弓' };
  return { label: progress >= 1 ? '满弓 · 松开放箭' : '拉弓中', progress };
}

export function ammoReadout(c: FpsArenaEngine | null, aim: FpsAimState, showFieldGuide: boolean) {
  if (!c) return { main: '--', sub: '', empty: false };
  const w = c.activeWeapon;
  if (c.activeSlot.kind === 'heal') {
    return { main: String(c.activeSlot.count ?? 0), sub: '份', empty: !c.activeSlot.count };
  }
  if (w.resType === 'ammo') {
    const pool = c.activeAmmo;
    const durability = c.activeItem?.durability;
    let sub = pool ? `/ ${pool.reserve}` : '';
    if (durability === 0) {
      sub = c.meleeFeatures.manualHolsterOnly ? '数字键换武器 · V 徒手' : showFieldGuide ? '换武器 · 战后修理' : '换武器或撤退修理';
    } else if (w.drawSeconds) {
      const arrows = Math.min(durability ?? 0, (pool?.mag ?? 0) + (pool?.reserve ?? 0));
      const percent = showFieldGuide ? Math.floor(c.drawFraction * 100) : Math.round(c.drawFraction * 100);
      sub = (showFieldGuide || c.meleeFeatures.manualHolsterOnly) && !arrows
        ? c.meleeFeatures.manualHolsterOnly ? '无木箭 · 1–3 换近战' : '无木箭 · 按 V 近战'
        : `耐 ${durability ?? 0} · 可射 ${arrows} · 蓄力 ${percent}%`;
    } else if (w.id === 'crossbow') {
      const empty = c.meleeFeatures.manualHolsterOnly ? '无弩矢 · 切武器或 V 空手' : showFieldGuide ? '无弩矢 · 切武器' : '自动上弦';
      const status = aim.reloading
        ? `自动上弦 ${Math.round((1 - aim.reloadTimer / aim.reloadDuration) * 100)}%`
        : pool?.mag ? '已上弦' : pool?.reserve ? '准备自动上弦' : empty;
      sub = `${w.ap ? '破甲 · ' : ''}${status} · 耐 ${durability}`;
    }
    return {
      main: durability === 0 ? '已损坏' : String(pool?.mag ?? 0).padStart(2, '0'),
      sub,
      empty: !!pool && pool.mag <= 0,
    };
  }
  if (w.resType === 'heat') {
    return { main: `${Math.round(aim.heat)}%`, sub: aim.overheated ? '过热' : 'HEAT', empty: aim.overheated };
  }
  if (w.resType === 'mana') {
    return { main: String(Math.round(aim.mana)), sub: 'MANA', empty: aim.mana < 10 };
  }
  if (w.resType === 'consumable') {
    return { main: String(c.flashCount), sub: '枚', empty: c.flashCount <= 0 };
  }
  return { main: c.meleePercent + '%', sub: '耐久', empty: c.knife < 2 };
}
