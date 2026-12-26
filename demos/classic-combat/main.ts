import { runLab } from '../classic-fps/lab.ts';
import { createHands } from './hands.ts';
import { ranges, Trial, weapons } from './trial.ts';
import { targetDisplay } from './visuals.ts';

const el = (id: string) => document.getElementById(id)!;
const set = (id: string, text: string | number) => {
  if (el(id).textContent !== String(text)) el(id).textContent = String(text);
};
const urlWeapon = Number(new URLSearchParams(location.search).get('weapon'));
const choose = weapons.map((w, i) => {
  const button = document.createElement('button');
  const key = document.createElement('kbd');
  const label = document.createElement('small');
  key.textContent = String(i + 1);
  label.textContent = w.label;
  button.append(key, w.name, label);
  el('weapons').append(button);
  return button;
});

runLab(ranges, (view, refresh) => {
  const hands = createHands();
  let c: Trial;
  let display: ReturnType<typeof targetDisplay>;
  const pick = (id: number) => {
    c.select(id);
    if (!document.body.classList.contains('active')) c.switching = 0;
    refresh();
  };
  choose.forEach((button, i) => button.addEventListener('click', () => pick(i + 1)));
  function state() {
    const { weapon, attacks, hits, kills, damage, hp, ready, phase, outcome } = c;
    const targets = c.dummies.map(({ x, z, hp }) => ({ x, z, hp }));
    return { weapon, attacks, hits, kills, damage, hp, ready, phase, outcome, targets, projectiles: c.rounds.length };
  }
  if (navigator.webdriver) (window as Window & { __classicCombat?: typeof state }).__classicCombat = state;

  return {
    get finished() { return !!c?.outcome; },
    release() { c?.release(); },
    reset(field, zone, changed) {
      if (changed) display = targetDisplay(view);
      const initial = !c && weapons[urlWeapon - 1] ? urlWeapon : undefined;
      c = new Trial(field, zone, changed ? initial : c.weapon);
      const distance = c.dummies[0].z - field.startZ;
      return Math.atan2(1.315 - 1.56, distance);
    },
    trigger(held, pose) { c.trigger(held, pose); },
    select(code) {
      if (/^Digit[1-5]$/.test(code)) pick(Number(code.at(-1)));
    },
    step(dt, pose) { c.step(dt, pose); },
    beforeDraw(pose) { display(c, pose); },
    render(pose, speed) {
      set('distance', c.aimedDistance(pose)?.toFixed(2) ?? '—');
      const switchProgress = 1 - c.switching / .23;
      hands.draw(view.renderer, {
        weapon: c.weapon, phase: c.phase, time: c.time, speed, switchProgress,
      });
      const selected = weapons[c.weapon - 1];
      choose.forEach((button, i) => {
        const pressed = String(i === c.weapon - 1);
        if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
      });
      set('slot', c.weapon);
      set('weapon', selected.name);
      set('action', selected.tip);
      el('progress').style.transform = 'scaleX(' + (c.switching ? switchProgress : c.phase) + ')';
      el('hitmark').style.opacity = String(Math.min(1, c.marker * 15));
      el('wound').style.opacity = String(c.hurt / .36);
      set('feedback', c.feedbackTime > 0 ? c.feedback : '');
      el('vital').hidden = c.zone !== 3;
      set('health', c.hp);
      set('kills', c.zone === 3 ? c.kills + '/4' : c.kills);
      set('hits', c.hits + '/' + c.attacks);
      set('damage', c.damage);
      el('result').hidden = !c.outcome;
      if (c.outcome) {
        set('ending', c.outcome === 'won' ? '对抗完成' : '训练中止');
        set('summary', c.time.toFixed(1) + ' 秒　·　击破 ' + c.kills + '/4　·　命中 ' + c.hits + '/' + c.attacks);
      }
    },
  };
});
