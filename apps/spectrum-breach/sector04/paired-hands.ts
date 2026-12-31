import type { VisorHands } from '../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import { drawContactInk } from '../../../packages/modules/depth-combat/components/fps/contact-ink';
import type { FpsArenaEngine } from '../../../packages/modules/depth-combat/engine/fps-arena-engine';
import { EXECUTION_CONTACT_MS } from '../../../packages/modules/depth-combat/engine/melee';
import { clamp, ease, loadSheets, mix, stamp, type Ink } from './hand-cels';
import { handMotion } from './hand-motion';
import { drawPistol } from './pistol-ink';

// Closed-form critically damped spring. Its state never feeds the input or simulation.
class Spring {
  value = 0;
  velocity = 0;
  advance(goal: number, hz: number, dt: number) {
    const offset = this.value - goal;
    const k = this.velocity + hz * offset;
    const decay = Math.exp(-hz * dt);
    this.value = goal + (offset + dt * k) * decay;
    this.velocity = (this.velocity - dt * hz * k) * decay;
    return this.value;
  }
}

function light(c: Ink, x: number, y: number, radius: number, strength: number) {
  if (strength <= 0) return;
  c.save();
  c.globalCompositeOperation = 'screen';
  c.globalAlpha = clamp(strength);
  const glow = c.createRadialGradient(x, y, 0, x, y, radius);
  glow.addColorStop(0, '#fff4b8');
  glow.addColorStop(.19, '#ffa03a94');
  glow.addColorStop(.57, '#f677303d');
  glow.addColorStop(1, '#ff733000');
  c.fillStyle = glow;
  c.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  c.restore();
}

function rig(a: FpsArenaEngine) {
  return {
    owner: a, at: a.rpgFocus.wallTimeMs, lift: new Spring(), recoil: new Spring(),
    fatigue: new Spring(), ready: new Spring(), lastShot: -Infinity, shots: a.stats.shotsFired,
    contact: undefined as { x: number; y: number } | undefined,
  };
}

export async function loadPairedHands(): Promise<VisorHands> {
  const art = await loadSheets();
  let state: ReturnType<typeof rig> | undefined;
  let pose = 'hidden';
  return {
    get pose() { return pose; },
    draw(c, f, contact, blade) {
      const { engine: a, aim, width, height, impact, reducedMotion } = f;
      const action = a.interaction;
      const close = action?.kind === 'kick' || action?.kind === 'finish';
      const finish = action?.kind === 'finish' && action.finish?.kind === 'knife';
      const after = finish ? action.ms - EXECUTION_CONTACT_MS.finish : -Infinity;
      const drive = ease(1 + after / 160) * (1 - ease((after - 55) / 245));
      const lift = close ? Math.sin(action.ms / action.duration * Math.PI) : 0;
      const kick = finish ? 0 : lift;
      const motion = close ? { kind: 'ready', weapon: a.activeWeapon.id } as const : handMotion(a);
      if (!state || state.owner !== a) state = rig(a);
      if (motion.kind === 'hidden') {
        pose = a.interaction?.kind ?? 'hidden';
        return;
      }
      const now = a.rpgFocus.wallTimeMs;
      const dt = Math.min(.08, (now - state.at) / 1000);
      state.at = now;
      const u = Math.min(width / 1100, height / 720);
      const cx = width / 2;
      const top = height - 720 * u;
      const low = reducedMotion ? 0 : 1;
      const fatigue = state.fatigue.advance(clamp(1 - a.stamina / 38), 12, dt);
      const ready = state.ready.advance(blade?.ready && blade.part ? 1 : 0, 36, dt);
      if (a.stats.shotsFired !== state.shots) {
        state.shots = a.stats.shotsFired;
        state.lastShot = now;
        state.recoil.velocity -= 1660;
      }
      const recoil = state.recoil.advance(0, 24, dt) * low;
      const flash = low * (1 - ease((now - state.lastShot) / 80));
      const swing = motion.kind === 'swing', wind = motion.kind === 'windup';
      const parry = impact?.kind === 'parry';
      const defended = (parry || impact?.kind === 'block') && (impact?.timer ?? 0) > 0;
      const age = defended ? (0.32 - impact!.timer) * 1000 : Infinity;
      const held = motion.kind === 'guard' || a.parryCommitted;
      const block = held || age < (parry ? 165 : 92);
      const stop = parry ? 60 : 28;
      const rebound = Math.sin(ease((age - stop) / (parry ? 170 : 140)) * Math.PI) * low;
      const guard = state.lift.advance(block ? 1 : 0, block ? 56 : 44, dt);
      // An active edge reaches the interception line immediately. A released
      // ordinary guard never visually lingers across the next contact.
      const guardWeight = block ? Math.max(.82, guard) : Math.min(.22, guard);
      const ads = ease(aim.adsProgress) * (1 - guardWeight);
      const breath = low * (1 - ads) * (Math.sin(now * .0033) * 3.1 +
        (a.corridor?.moved ? Math.sin(now * .016) * 5 : 0) + Math.sin(now * .052) * fatigue * 3);
      const lower = guardWeight * 100 + (swing || wind ? 68 : 0) + fatigue * 39 * (1 - ads) + 110 * lift;
      const sx = (f.screenAim.x - cx) / u;
      const sy = (f.screenAim.y - top) / u;
      c.save();
      c.translate(cx, top);
      c.scale(u, u);
      c.save();
      c.translate(-lift * 103, lower + breath + recoil);
      c.scale(-1, 1);
      const gun = drawPistol(c, art, f, motion, -sx, sy, true);
      c.restore();
      const muzzleX = -gun.x - lift * 103, muzzleY = gun.y + lower + breath + recoil;
      const swap = motion.kind === 'reload' ? motion.progress : 0;
      const hide = ease(swap / .12) * (1 - ease((swap - .85) / .15));
      let knife = 'ready';
      if (hide < 1) {
        const rigid = swing && f.meleePose?.contact === 'solid';
        const hit = swing && f.meleePose?.contact === 'enemy';
        const hold = rigid ? 42 : hit ? 54 : 0;
        const elapsed = swing ? motion.contactMs : 0;
        const out = finish ? drive : wind ? ease(motion.progress) : swing
          ? 1 - ease((elapsed - hold) / Math.max(1, a.playerAction.active!.recoveryTotalMs - hold)) : 0;
        const missed = swing && f.meleePose?.contact === 'miss';
        const short = missed || (wind && !blade?.part && !blade?.obstacles.length);
        const bare = !finish && !swing && a.hands?.right === 'empty';
        const stab = out > .62;
        const cel = bare ? 'fist' : stab ? 'stab' : 'knife';
        const scale = mix(.72, .92, guardWeight) + out * (finish ? .31 : .08);
        const poised = ready * (1 - out) * (1 - ads);
        const angle = mix(.055 - out * .29 - poised * .18, -.71, guardWeight) + rebound * (parry ? -.17 : .16);
        let x = mix(388 + ads * 37 - out * 258 - poised * 25, 210, guardWeight);
        let y = mix(582 + breath + ads * 44 - out * 135 - poised * 37, 522, guardWeight);
        x += 110 * kick;
        y += 430 * hide + fatigue * 48 * (1 - guardWeight) + rebound * (parry ? -60 : 58) + 117 * kick;
        if (finish) {
          x += 112 * lift * (1 - drive);
          y -= 82 * lift * (1 - drive);
        }
        if (stab && !block) {
          // Painted tip (142, 86) relative to the extended forearm's grip.
          // The shared precision stab samples the centre ray at the contact tick.
          const t = ease((out - .62) / .38);
          const bounce = rigid ? 54 * Math.sin(Math.PI * ease((elapsed - hold) / 135)) : 0;
          x = mix(x, 162 * scale * Math.cos(angle) - 173 * scale * Math.sin(angle), t) + bounce;
          y = mix(y, (height / 2 - top) / u + scale * (162 * Math.sin(angle) + 173 * Math.cos(angle)), t) + bounce * .72;
        }
        // Keep a short thrust below and outside the sight. Only a physical
        // stop (body or cover) plants the tip on the sampled pixel.
        if (short) {
          x += out * 206;
          y += out * 116;
        }
        if (!defended) state.contact = undefined;
        if (contact && defended && (age <= stop || !state.contact)) {
          state.contact = { x: (contact.x - cx) / u, y: (contact.y - top) / u };
        }
        if (block && state.contact) {
          // Registered mid-edge of tools.webp relative to the wrist pivot.
          const t = 1 - ease((age - stop) / 75);
          const dx = scale * (-78 * Math.cos(angle) + 216 * Math.sin(angle));
          const dy = scale * (-78 * Math.sin(angle) - 216 * Math.cos(angle));
          x = mix(x, state.contact.x - dx, t);
          y = mix(y, state.contact.y - dy, t);
        }
        if (cel === 'knife' && guardWeight > .2) {
          // The cuff is cropped for a vertical pose. Continue its fabric past
          // the viewport when the wrist rolls inward for a horizontal block.
          c.save();
          c.translate(x, y);
          c.rotate(angle);
          c.scale(scale, -scale);
          c.drawImage(art.tools, 297, 609, 324, 14, -13, -642, 324, 410);
          c.restore();
        }
        stamp(c, art, cel, x, y, scale, angle);
        knife = bare ? 'empty' : block ? parry && defended ? 'parry' : 'guard' :
          swing ? f.meleePose?.contact ?? 'swing' : wind ? 'thrust' : 'ready';
        if (defended && !reducedMotion && state.contact) {
          drawContactInk(c, parry ? 'parry' : 'block', 1 - age / 185,
            state.contact.x, state.contact.y, parry ? 146 : 108);
        }
      }
      // One short light pulse, composited across the corridor, target and knuckles.
      light(c, muzzleX, muzzleY, 1040, flash * .76);
      light(c, muzzleX, muzzleY + 80, 235, flash * .58);
      c.restore();
      pose = close ? action.kind : 'pistol-' + gun.pose + '/' + (swap ? 'magazine' : knife);
      return { x: cx + muzzleX * u, y: top + muzzleY * u };
    },
  };
}
