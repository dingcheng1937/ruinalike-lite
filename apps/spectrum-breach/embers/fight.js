import { TacticalPlayer } from '../../../packages/combat-core/tactical.ts';
import { projectTacticalEnemy } from '../../../packages/combat-space/tactical-projection.ts';
import { foes, enemies, linked, heal, load, names, slot, ready, spend, weapons } from './run.ts';
import { draw } from './paint.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (e, p) => Math.hypot(e.z - p.z, e.x - p.position);
function spawn(s) {
  return enemies(s.step, s.variant).map((type, i, all) => {
    const [, hp, wind, damage, speed] = foes[type];
    const x = all.length === 1 ? 0 : all.length === 2 ? [-0.64, 1.05][i] : [-1.08, 0.26, 1.35][i];
    return {
      type,
      hp,
      max: hp,
      x,
      z: all.length === 1 ? 4.6 : all.length === 2 ? [3.5, 6.3][i] : [3.2, 5.9, 7.4][i],
      wind,
      damage,
      speed,
      rest: 0,
      charge: 0,
      stun: 0,
      shield: type === 'shield' ? 110 : 0,
      regen: 0,
      noHeal: 0,
      open: 0,
      quiet: 0,
      flash: 0,
      down: 0,
      stance: type === 'brute' ? 65 : 55,
      hitAt: 0,
    };
  });
}
export function startBattle(canvas, s, finish, stop) {
  const ctx = canvas.getContext('2d');
  const p = new TacticalPlayer();
  p.z = 0;
  const keys = new Set(),
    mouse = { x: 640, y: 320 };
  const active = weapons.filter((k) => slot(s, k));
  let main = active.includes(s.main) ? s.main : active[0] || 'fist';
  let t = 0,
    cd = 0,
    aim = false,
    drawStart = -1,
    raised = 0,
    focus = 0,
    guard = -1,
    locked = 0,
    reload = 0,
    total = 0,
    bowDelay = 0,
    partial = false;
  let swipe = 0,
    recoil = 0,
    red = 0,
    marker = 0,
    msg = '',
    msgTime = 0,
    exit = 0,
    retreat = 0,
    chase = 0,
    back = 0,
    grab = 0,
    grabTime = 0,
    counter = null,
    counterEnd = 0,
    stopped = false,
    paused = false,
    readyClock = 1.3;
  const units = s.saved ? structuredClone(JSON.parse(JSON.stringify(s.saved))) : spawn(s);
  const axes = [],
    flying = [];
  const linkedMod = linked(s) ? s.mod : null;
  const mod = (k) => linkedMod === k;
  const hand = () => slot(s, 'knife') && ready(s, 'knife');
  const full = () => (s.up === 'bow1' ? 0.6 : 0.8);
  const living = () => units.filter((e) => e.hp > 0);
  const say = (text, sec = 1.1) => {
    msg = text;
    msgTime = sec;
  };
  const stamina = (k) => s.dur[k] ?? 0;
  function cancel() {
    if (main === 'cross' && reload > 0 && reload <= total / 2 && mod('cross0')) partial = true;
    reload = 0;
    drawStart = -1;
    aim = false;
    focus = 0;
    raised = 0;
  }
  function change(k) {
    if (grab || t < locked) return;
    if (!active.includes(k) && k !== 'fist') return;
    cancel();
    guard = -1;
    main = k;
    cd = Math.max(cd, t + 0.16);
    say(k === 'fist' ? '徒手' : names[k], 0.55);
  }
  function project(e) {
    const d = Math.max(1.7, e.z - p.z);
    const a = projectTacticalEnemy(e.x - p.position, d, 1280, 720, p.crouchProgress);
    const h = a.height * (e.type === 'pup' ? 0.85 : 1.31);
    const x = clamp(a.x, h * 0.15, 1280 - h * 0.15);
    return { x, y: a.y - h * 0.96, h, w: (h * 8) / 15, foot: a.y };
  }
  function target() {
    for (const e of living().sort((a, b) => a.z - b.z)) {
      const { x, y, h, w } = project(e);
      const px = (mouse.x - x) / w,
        py = (mouse.y - y) / h;
      if (Math.abs(px) > 0.37 || py < 0.21 || py > 1) continue;
      const part =
        py > 0.68
          ? 'legs'
          : Math.abs(px) > 0.17 || (e.type === 'thrower' && e.charge && py < 0.32)
            ? 'hand'
            : py < 0.39
              ? 'head'
              : 'body';
      return { e, part };
    }
    return {};
  }
  function stun(e, d) {
    e.stun = Math.max(e.stun, d);
    e.charge = 0;
    e.rest = 0;
    e.delayed = false;
  }
  function hurt(e, amount, part, precise, ap = false, breakPower = 0) {
    if (!e || e.hp <= 0) return;
    marker = 0.15;
    e.flash = 0.095;
    if (e.shield > 0 && e.open <= 0) {
      e.shield = Math.max(0, e.shield - Math.round(amount * (ap ? 2.5 : 0.3)));
      e.quiet = 0;
      if (!e.shield) {
        stun(e, 2.4);
        say('护盾击碎');
      } else say('护盾吸收 · 诱敌精防');
      return;
    }
    e.hp = Math.max(0, e.hp - amount);
    if (!e.hp) {
      s.kills++;
      e.down = 1;
      return;
    }
    if (e.type === 'regen' && precise && part === 'head') {
      e.noHeal = 2;
      say('再生被抑制');
    }
    if (e.type === 'thrower' && e.charge && (breakPower >= 25 || (precise && part === 'hand'))) {
      stun(e, 1.4);
      say('投掷打断');
    } else if (
      precise &&
      part === 'legs' &&
      !e.delayed &&
      !e.grabbing &&
      ['walker', 'pup'].includes(e.type)
    ) {
      e.delayed = true;
      e.stun += 0.8;
      say('腿部受创 · 延迟攻击');
    }
    e.stance -= breakPower;
    if (e.stance <= 0) {
      stun(e, 1.2);
      e.stance = e.type === 'brute' ? 65 : 55;
      say('失衡 · F 踢开');
    }
  }
  function attackPlayer(amount, e, canBlock = true) {
    if (canBlock && guard >= 0 && t >= locked) {
      const perfect = t - guard <= 0.26;
      if (hand()) {
        let cost = perfect ? 0 : s.up === 'knife1' ? 1 : 2;
        if (cost === 2 && mod('knife0') && !s.usedGrip) {
          cost = 1;
          s.usedGrip = true;
        }
        if (stamina('knife') >= cost) {
          s.dur.knife -= cost;
          if (perfect) {
            s.parries++;
            say('精准格挡' + (main === 'knife' && e ? ' · 左键反刺' : ''));
            cd = t + 0.15;
            if (e) {
              stun(e, 1.4);
              e.open = 1.5;
              if (main === 'knife') {
                counter = e;
                counterEnd = t + (mod('knife1') ? 0.95 : 0.6);
              }
            }
          } else {
            locked = t + 0.8;
            say('格挡 · 松键再防');
          }
          guard = -1;
          return;
        }
      } else amount = Math.ceil(amount * (perfect ? 0.15 : 0.5));
      guard = -1;
    }
    s.hp = Math.max(0, s.hp - amount);
    red = 0.38;
    say('受伤  −' + amount, 0.65);
  }
  function strike(kick = false) {
    if (t < cd || grab || t < locked || guard >= 0) return;
    cancel();
    const e = living().sort((a, b) => dist(a, p) - dist(b, p))[0];
    const armed = hand();
    const riposte = armed && main === 'knife' && counter === e && t <= counterEnd;
    cd = t + (armed ? 0.4 : 0.5);
    swipe = 0.3;
    if (!e || dist(e, p) > (kick ? 2.4 : 2.05)) {
      say('距离太远 · W 前进', 0.6);
      return;
    }
    if (kick) {
      if (!e.stun) {
        say('先让敌人失衡');
        return;
      }
      if (main === 'knife' && armed && s.dur.knife >= 2 && e.hp <= 40) {
        s.dur.knife -= 2;
        hurt(e, 40);
        counter = null;
        say('处决');
        return;
      }
      e.z += 2.2;
      stun(e, 1.25);
      hurt(e, 15);
      counter = null;
      return;
    }
    if (armed) s.dur.knife--;
    flying.push({ life: 0.15, e, amount: armed ? (riposte ? 40 : 20) : 10, kind: 'slash' });
    counter = null;
    if (riposte) say('反刺 · 40');
    if (armed && !s.dur.knife) say('刀已损坏 · 切换徒手');
  }
  function shoot() {
    if (paused || readyClock || t < cd || reload || grab || t < locked || guard >= 0) return;
    if (main === 'knife' || main === 'fist') {
      strike();
      return;
    }
    if (!aim) {
      say('按住右键举起武器', 0.8);
      return;
    }
    if (raised < 0) {
      say('正在举起', 0.35);
      return;
    }
    if (!ready(s, main)) {
      say('已损坏 · 切换武器');
      return;
    }
    if (main === 'bow') {
      if (!slot(s, 'arrow')) return say('缺少装备栏木箭');
      if (drawStart < 0 && t >= bowDelay) drawStart = t;
      return;
    }
    if ((main === 'gun' && !s.mag) || (main === 'cross' && !s.loaded)) {
      say('R 装填');
      return;
    }
    const { e, part } = target();
    s.shots++;
    recoil = 0.16;
    if (main === 'gun') {
      s.mag--;
      cd = t + (s.up === 'gun0' ? 0.26 : 0.32);
      if (e) {
        s.hits++;
        hurt(e, 40, part, focus >= 0.65 * (mod('gun0') ? 0.45 : 1), false, 12);
      }
    } else {
      s.dur.cross--;
      cd = t + 0.12;
      flying.push({
        life: e ? Math.max(0.08, (e.z - p.z) / 22) : 0.33,
        e,
        part,
        amount: 50,
        precise: true,
        ap: s.loaded === 'ap',
        power: s.up === 'cross0' ? 35 : 25,
      });
      s.loaded = null;
      aim = false;
    }
    focus = 0;
  }
  function release() {
    if (drawStart < 0) return;
    const elapsed = t - drawStart;
    drawStart = -1;
    if (elapsed < 0.35) {
      say('蓄力不足 · 按住左键', 0.65);
      return;
    }
    const charged = elapsed >= full();
    const { e, part } = target();
    spend(s, 'arrow');
    s.dur.bow--;
    s.shots++;
    cd = t + 0.12;
    recoil = 0.1;
    bowDelay = t + (mod('bow0') ? 0.1 : 0.2);
    flying.push({
      life: e ? Math.max(0.08, (e.z - p.z) / 20) : 0.35,
      e,
      part,
      amount: charged ? 30 : 15,
      precise: charged,
      power: charged ? 15 : 6,
    });
    if (!s.dur.bow) say('弓已损坏 · V 快刀');
  }
  function raise() {
    if (
      aim ||
      reload ||
      guard >= 0 ||
      t < locked ||
      grab ||
      t < cd ||
      main === 'knife' ||
      main === 'fist'
    )
      return;
    aim = true;
    raised = -((main === 'gun' && s.up === 'gun1') ||
    (main === 'cross' && mod('cross1') && !s.usedSight)
      ? 0.1
      : 0.2);
    if (main === 'cross') s.usedSight = true;
    focus = 0;
  }
  function takeKey(k) {
    if (k === 'Escape' || k === 'Tab') {
      pause(!paused);
      return;
    }
    if (paused || readyClock) return;
    if (grab) {
      if (k === 'KeyF') {
        grab--;
        if (!grab) {
          locked = t + 0.2;
          say('挣脱成功');
        }
      }
      return;
    }
    if (t < locked) return;
    if (k.startsWith('Digit')) change(weapons[Number(k.at(-1)) - 1]);
    if (k === 'Space' && guard < 0 && t >= cd) {
      cancel();
      guard = t;
    }
    if (k === 'KeyV') strike();
    if (k === 'KeyF') strike(true);
    if (k === 'KeyH') say(heal(s) ? '已治疗' : '无可用药物或生命已满');
    if (k === 'KeyR' && !reload && guard < 0 && ['gun', 'cross'].includes(main)) {
      if (
        main === 'gun'
          ? s.mag >= 6 || !slot(s, 'ammo')
          : s.loaded || (!slot(s, 'bolt') && !slot(s, 'ap')) || !s.dur.cross
      ) {
        say('已装填或没有备用弹药');
        return;
      }
      cancel();
      total = main === 'gun' ? (mod('gun1') ? 1.15 : 1.55) : s.up === 'cross1' ? 1.35 : 1.8;
      reload = partial && main === 'cross' ? total / 2 : total;
      if (main === 'cross') partial = false;
    }
  }
  function tick(dt) {
    if (paused || stopped) return;
    if (readyClock > 0) {
      readyClock = Math.max(0, readyClock - dt);
      return;
    }
    t += dt;
    s.clock += dt;
    const live = living();
    if (!s.hp) {
      end('dead');
      return;
    }
    if (!live.length) {
      exit += dt;
      if (exit >= 3) end('win');
      return;
    }
    if (grab) {
      grabTime -= dt;
      if (grabTime <= 0) {
        attackPlayer(4, null, false);
        grabTime = 0.5;
      }
    }
    p.guardHeld = guard >= 0;
    p.crouching = keys.has('KeyE');
    p.direction = grab || t < locked ? 0 : Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    p.aiming = aim;
    p.step(dt * (drawStart < 0 ? 1 : mod('bow1') ? 0.9 : 0.7));
    const move = grab || t < locked ? 0 : Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
    const front = Math.min(...live.map((e) => e.z));
    p.z = clamp(p.z + move * dt * (aim ? 1.6 : 2.8), -3, front - 1.55);
    const outside = p.z <= -2.4;
    back = move < 0 ? back + dt : Math.max(0, back - dt * 0.5);
    chase = outside || back >= 2 ? 2 : Math.max(0, chase - dt);
    if (!grab) retreat = clamp(retreat + (outside ? dt : -dt * 0.5), 0, 5);
    if (reload) {
      reload = Math.max(0, reload - dt);
      if (!reload) {
        load(s, main);
        say('装填完成', 0.45);
      }
    }
    if (keys.has('Aim')) raise();
    if (aim) {
      raised += dt;
      if (raised >= 0) focus += dt;
    }
    for (const a of flying) {
      a.life -= dt;
      if (a.life <= 0 && !a.done) {
        a.done = true;
        if (a.e?.hp > 0) {
          if (!a.kind) s.hits++;
          hurt(a.e, a.amount, a.part, a.precise, a.ap, a.power);
        }
      }
    }
    for (const a of axes) {
      a.life -= dt;
      if (a.life <= 0 && !a.done) {
        a.done = true;
        if (Math.abs(a.x - p.position) < 0.62 && !p.crouching) attackPlayer(25, null);
      }
    }
    for (const arr of [flying, axes]) while (arr.length && arr[0].done) arr.shift();
    for (const e of units) {
      e.down = Math.max(0, e.down - dt);
      e.flash = Math.max(0, e.flash - dt);
      if (!e.hp) continue;
      e.open = Math.max(0, e.open - dt);
      e.noHeal = Math.max(0, e.noHeal - dt);
      e.quiet += dt;
      if (e.type === 'regen' && !e.noHeal && e.hp < e.max) {
        e.regen += dt;
        if (e.regen >= 0.5) {
          e.hp = Math.min(e.max, e.hp + 9);
          e.regen = 0;
        }
      }
      if (e.type === 'shield' && e.quiet >= 4.2) e.shield = Math.min(110, e.shield + dt * 22);
      if (e.stun > 0) {
        e.stun -= dt;
        continue;
      }
      e.stun = 0;
      if (e.rest > 0) {
        e.rest -= dt;
        continue;
      }
      const ranged = e.type === 'thrower',
        rage = (e.type === 'brute' && e.hp <= 75) || chase > 0;
      if (e.charge > 0) {
        e.charge -= dt;
        if (e.charge <= 0) {
          e.charge = 0;
          e.delayed = false;
          if (ranged) axes.push({ x: p.position, life: 0.6, source: e });
          else if (dist(e, p) < 2.35 && Math.abs(e.lock - p.position) < 0.92) {
            if (e.grabbing) {
              if (p.crouching) {
                stun(e, 1);
                say('蹲避成功');
              } else if (!grab) {
                cancel();
                guard = -1;
                grab = 5;
                grabTime = 0.5;
              }
            } else attackPlayer(e.damage, e);
          } else if (e.type === 'shield') e.open = 1.5;
          e.rest = ranged ? 3.6 : rage ? 0.72 : 1.45;
        }
        continue;
      }
      if (dist(e, p) < (ranged ? 8.5 : 1.9)) {
        e.lock = p.position;
        e.grabbing = !ranged && outside && Math.random() < 0.6;
        e.span = e.grabbing ? 0.68 : e.wind * (rage ? 0.76 : 1);
        e.charge = e.span;
      } else {
        e.z = Math.max(p.z + 1.55, e.z - e.speed * dt * (rage ? 2.7 : 1));
        if (!ranged) e.x += clamp(p.position - e.x, -1, 1) * dt * (e.z - p.z < 3.4 ? 1.35 : 0.15);
      }
    }
    if (s.hp <= 0) end('dead');
    else if (retreat >= 5 && living().length) end('retreat');
  }
  function state() {
    return {
      s,
      p,
      t,
      mouse,
      units,
      axes,
      project,
      main,
      active,
      readyClock,
      focus,
      focusTime: 0.65 * (mod('gun0') ? 0.45 : 1),
      aim,
      raised,
      drawStart,
      full: full(),
      guard,
      locked,
      reload,
      total,
      partial,
      swipe,
      recoil,
      red,
      marker,
      msg: msgTime > 0 ? msg : '',
      exit,
      retreat,
      chase,
      back,
      grab,
      canCounter: counter?.hp > 0 && counterEnd >= t,
      hand: hand(),
      paused,
    };
  }
  function advance(ms) {
    let remaining = ms / 1000;
    while (remaining > 0 && !stopped) {
      const dt = Math.min(0.016, remaining);
      tick(dt);
      if (!paused) {
        swipe = Math.max(0, swipe - dt);
        marker = Math.max(0, marker - dt);
        red = Math.max(0, red - dt);
        recoil = Math.max(0, recoil - dt);
        msgTime = Math.max(0, msgTime - dt);
      }
      remaining -= dt;
    }
    if (!stopped) draw(ctx, state());
  }
  function pause(flag) {
    paused = flag;
    keys.clear();
    guard = -1;
    cancel();
    stop(flag);
  }
  function end(result) {
    stopped = true;
    cleanup();
    if (result === 'retreat') {
      s.saved = units.map((e) => ({ ...e, charge: 0, rest: 0.6, stun: 0 }));
      s.retreats++;
      s.evaded = true;
    }
    finish(result);
  }
  const ac = new AbortController();
  function on(el, event, fn) {
    el.addEventListener(event, fn, { signal: ac.signal });
  }
  function point(e) {
    const r = canvas.getBoundingClientRect();
    mouse.x = ((e.clientX - r.left) * 1280) / r.width;
    mouse.y = ((e.clientY - r.top) * 720) / r.height;
  }
  on(canvas, 'contextmenu', (e) => e.preventDefault());
  on(canvas, 'mousemove', point);
  on(canvas, 'mousedown', (e) => {
    if (paused) return;
    point(e);
    if (e.button === 2) {
      keys.add('Aim');
      if (!readyClock) raise();
    }
    if (e.button === 0) shoot();
  });
  on(window, 'mouseup', (e) => {
    if (paused) return;
    if (e.button === 2) {
      keys.delete('Aim');
      aim = false;
      drawStart = -1;
      focus = 0;
    }
    if (e.button === 0) release();
  });
  on(canvas, 'wheel', (e) => {
    e.preventDefault();
    if (active.length && !paused && !grab)
      change(
        active[(active.indexOf(main) + (e.deltaY > 0 ? 1 : -1) + active.length) % active.length],
      );
  });
  on(window, 'keydown', (e) => {
    if (['Tab', 'Space', 'KeyF'].includes(e.code)) e.preventDefault();
    if (!e.repeat) {
      keys.add(e.code);
      takeKey(e.code);
    }
  });
  on(window, 'keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'Space') guard = -1;
  });
  on(window, 'blur', () => pause(true));
  let frame,
    last = performance.now();
  function loop(now) {
    advance(Math.min(80, now - last));
    last = now;
    if (!stopped) frame = requestAnimationFrame(loop);
  }
  function cleanup() {
    ac.abort();
    cancelAnimationFrame(frame);
  }
  frame = requestAnimationFrame(loop);
  return { advance, pause, cleanup, state };
}
