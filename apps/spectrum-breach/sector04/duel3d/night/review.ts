import type { VisorHudRenderer } from '../../../../../packages/modules/depth-combat/components/fps/visor-combat-hud.ts';
import type { ArenaEvent, FpsArenaEngine } from '../../../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { labels } from '../../../../../packages/modules/depth-combat/engine/track.ts';

function snapshot(a: FpsArenaEngine, action: string, detail = '') {
  const ammo = a.activeAmmo;
  return {
    ms: a.elapsedMs, action, detail,
    hp: Math.max(0, Math.ceil(a.hp)), mag: ammo?.mag, reserve: ammo?.reserve,
    knife: a.knife, stamina: Math.floor(a.stamina),
    focus: a.paired?.focus ? Math.round(a.rpgFocus.value) : undefined,
  };
}

interface Review {
  rows: ReturnType<typeof snapshot>[];
  shots: number;
  reserveAtReload?: number;
  opening?: string;
  throwerUid?: string;
  marked?: boolean;
  phase?: string;
  lowId?: number;
  depth: number;
  backing: boolean;
}

// Each restart creates a new arena. Keep no engine, enemy or inventory references in the rows.
const reviews = new WeakMap<FpsArenaEngine, Review>();

function sample(a: FpsArenaEngine, events: readonly ArenaEvent[] = []) {
  if (a.paused) return;
  const depth = a.corridor?.z ?? 0;
  let review = reviews.get(a);
  if (!review || a.stats.shotsFired < review.shots || a.elapsedMs < (review.rows.at(-1)?.ms ?? 0)) {
    review = { rows: [], shots: 0, depth, backing: false };
    review.throwerUid = a.enemies.find(e => e.spec.ranged)?.uid;
    reviews.set(a, review);
  }
  const { rows } = review;
  const record = (action: string, detail?: string) => {
    rows.push(snapshot(a, action, detail));
  };
  const reserve = a.activeAmmo?.reserve;
  if (a.playerAction.isReloading && review.reserveAtReload === undefined) {
    review.reserveAtReload = reserve;
    record('开始换弹');
  } else if (!a.playerAction.isReloading && review.reserveAtReload !== undefined) {
    record(reserve !== undefined && reserve < review.reserveAtReload ? '换弹完成' : '换弹中断');
    review.reserveAtReload = undefined;
  }
  if (depth !== review.depth) {
    const backing = depth < review.depth;
    if (backing && !review.backing) record('向后移动');
    review.backing = backing;
    review.depth = depth;
  } else if (!a.corridor?.moved) review.backing = false;

  function target(uid?: string) {
    return a.enemies.length < 2 ? '' : a.enemies.find(e => e.uid === uid)?.spec.name ?? '';
  }
  // A flying axe is reported before the empty hitscan event batch for the very same shot.
  if (a.stats.shotsFired > review.shots) {
    review.shots = a.stats.shotsFired;
    const hit = events.find(e => e.part || e.kind === 'axe_intercept' || e.hitSource === 'wood');
    const where = hit?.part ? labels[hit.part] : hit?.kind === 'axe_intercept' ? '击落飞斧'
      : hit?.hitSource === 'wood' ? '木箱' : '未命中';
    const extra = [target(hit?.enemyUid), hit?.stoppedAttack && '打断',
      hit?.resourceRefund?.kind === 'ammo' && '返弹 +' + hit.resourceRefund.amount];
    record((review.shots === 1 ? '首枪' : '射击') + ' · ' + where, extra.filter(Boolean).join(' · '));
  }
  const front = a.enemies[0], state = front?.revival;
  if (state) {
    if (state.eye && !review.marked) {
      record(state.eye === 'right' ? '右眼点睛' : '左眼点睛', '双眼变黑');
      review.marked = true;
    }
    if (review.phase !== state.phase) {
      review.phase = state.phase;
      if (state.phase === 'fallen') record('脱手滑坐', state.eye ? '双眼变黑' : '双眼留白');
      if (state.phase === 'split') record('纸头爆开');
      if (state.phase === 'risen') record('异变起身');
      if (state.phase === 'defeated') record('击败异变体');
    }
    if (front.tacticalAttack?.height === 'low' && front.attackActionId !== review.lowId) {
      review.lowId = front.attackActionId;
      record('准备横扫');
    }
  }
  for (const e of events) {
    const who = state && e.strikeHeight === 'low' ? '贴地横扫' : target(e.enemyUid);
    if (state && e.strikeHeight === 'low' && (e.kind === 'safe' || e.kind === 'dodge')) record('避开横扫');
    if (e.isQuickKnife) record(e.kind === 'safe' ? '短刺落空' : e.hitSource === 'wood' ? '短刺木箱' : '短刺', who);
    else if (e.kind === 'execute') record(!e.isProneFinish ? '追踢命中' : e.sfx === 'kick' ? '踩踏命中' : '补刀命中', who);
    else if (e.kind === 'parry') record('精防', who);
    else if (e.kind === 'block' && e.enemyUid) record('格挡', who);
    else if (e.kind === 'hurt') record(e.hitSource === 'axe' ? '飞斧命中' : '受击', who);
    else if (e.kind === 'crouch_evade') record('蹲避', who);
    else if (e.kind === 'axe_throw') record('飞斧离手', who);
  }
  // Follow the actual change of attack profile, not a local count of hand hits.
  if (review.throwerUid) {
    const uid = review.throwerUid;
    const thrower = a.enemies.find(e => e.uid === uid);
    if (thrower && !thrower.spec.ranged) {
      record(thrower.spec.name + '转近战');
      review.throwerUid = undefined;
    }
  }
  // The opening ending does not tell us why the player didn't take it.
  const opening = a.kickReady ? '追踢'
    : a.getProneFinishTarget() && a.canFinish ? (a.proneFinish.kind === 'stomp' ? '踩踏' : '补刀') : undefined;
  if (opening !== review.opening) {
    if (review.opening && !a.interaction && !a.outcome) record(review.opening + '时机结束');
    if (opening) record('可' + opening);
    review.opening = opening;
  }
}

export function nightReview(a: FpsArenaEngine) {
  return [...reviews.get(a)?.rows ?? [], snapshot(a, a.outcome ? '结束' : '当前')];
}

export function withReview(hud: VisorHudRenderer): VisorHudRenderer {
  const draw: VisorHudRenderer = (ctx, frame) => {
    sample(frame.engine);
    hud(ctx, frame);
  };
  draw.integratedSight = hud.integratedSight;
  draw.directionalImpact = hud.directionalImpact;
  draw.snapshot = hud.snapshot;
  draw.observe = (a, events) => {
    hud.observe?.(a, events);
    sample(a, events);
  };
  return draw;
}
