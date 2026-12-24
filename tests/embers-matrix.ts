// Headless balance probe. Pass the actual hit locations as the engine input;
// projection, pointer control and visibility are checked separately in Playwright.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import {
  benchmark,
  builds,
  defaults,
  type Build,
  type Expedition,
} from '../apps/spectrum-breach/embers/expedition.ts';
import { parseMode } from '../apps/spectrum-breach/embers/workshop.ts';
import { transferKit } from '../packages/modules/depth-combat/engine/field-kit.ts';
import assert from 'node:assert/strict';
const c = parseMode(
  readFileSync(new URL('../apps/spectrum-breach/embers/mode.yaml', import.meta.url), 'utf8'),
);
function prepare(r: Expedition, build: Build) {
  if (r.needsSupply)
    r.pick(
      build === 'pistol' ? 'parts' : build === 'bow' || build === 'crossbow' ? 'sticks' : 'repair',
    );
  const medicine = r.all.find((i) => c.healing[i.id]);
  if (medicine && r.hp <= 60) r.use(medicine.uid, 'heal');
  for (const i of r.gear)
    if (i.durability !== undefined && i.durability < 3) r.use(i.uid, 'repair');
  const ammo = build === 'bow' ? 'arrow' : build === 'crossbow' ? 'bolt' : 'pistol_round';
  if (build !== 'knife') {
    const old = r.gear.find((i) => i.id === ammo);
    if (old) transferKit(r.board, old.uid);
    r.make(ammo);
    const stack = r.board.tray.find((i) => i.id === ammo);
    if (stack) transferKit(r.board, stack.uid);
    if (build === 'crossbow') r.preload(r.gear.find((i) => i.id === 'crossbow')!.uid, 'bolt');
  }
  if (r.aidOptions.length) r.rescue(r.aidOptions[0]);
}
function play(r: Expedition, build: Build) {
  prepare(r, build);
  r.start();
  const a = r.battle!.arena,
    p = a.corridor!;
  let cause = '主武器',
    time = 0,
    ready = 0;
  const moves = ['KeyA', 'KeyD', 'KeyW', 'KeyS'] as const;
  let previous = '';
  for (let j = 0; j < 1200 && !a.outcome; j++) {
    const foe = a.frontEnemy;
    time += 0.1;
    let dir = '';
    if (!foe) dir = 'KeyS';
    else if (a.canStruggle) a.struggle();
    else if (!a.interaction) {
      const pool = a.activeAmmo;
      if (pool && (pool.mag || pool.reserve) && a.activeItem?.durability !== 0) {
        if (time >= ready) {
          if (!pool.mag) {
            ready = time + a.activeWeapon.reloadTime;
            a.completeReload();
          } else {
            const t = a.livingEnemies.find((e) => e.spec.ranged) ?? foe;
            a.fireWeapon(
              a.activeWeapon,
              [{ enemyUid: t.uid, part: t.spec.ranged && t.chargeMs > 0 ? 'hand' : 'head' }],
              { focused: true },
            );
            ready = time + (a.activeWeapon.drawSeconds ?? 0.42) + 0.22;
          }
        }
      } else {
        const blade = a.slots.findIndex((i) => i.weaponId === 'combat_knife');
        if (pool && blade >= 0) {
          cause = a.activeItem?.durability === 0 ? '耐久耗尽换刀' : '弹药耗尽换刀';
          a.selectSlot(blade);
        }
        const dx = (foe.lanePosition ?? 0) - p.x;
        dir = Math.abs(dx) > 0.55 ? (dx < 0 ? 'KeyA' : 'KeyD') : 'KeyW';
        if (foe.distance < 2.7 && time >= ready) {
          a.triggerQuickKnife(a.knife ? 'thrust' : 'light');
          ready = time + 0.52;
        }
      }
    }
    if (previous !== dir) {
      for (const key of moves) p.key(key, key === dir);
      previous = dir;
    }
    a.step(0.1);
  }
  assert.ok(a.outcome, '战斗超时 ' + build + ' ' + r.stageIndex);
  r.settle();
  return {
    ...r.log.at(-1),
    reason: cause,
    ammo: r.gear.filter((i) => r.catalog.items[i.id].type === 'ammo').map((i) => [i.id, i.count]),
  };
}
const rows = [];
for (const drop of ['random', 'fixed', 'empty'] as const)
  for (const build of Object.keys(builds) as Build[]) {
    const r = benchmark(c, 211, { ...defaults, drop }, build),
      waves = [];
    while (!r.result) waves.push(play(r, build));
    rows.push({ build, drop, result: r.result, waves });
  }
const elites = [];
for (const elite of ['brute', 'regenerator', 'shield_guard'] as const) {
  const r = benchmark(c, 211, { ...defaults, elite }, 'crossbow');
  while (!r.result) play(r, 'crossbow');
  elites.push({ elite, log: r.log });
}
mkdirSync('artifacts/reports/embers', { recursive: true });
writeFileSync(
  'artifacts/reports/embers/matrix.json',
  JSON.stringify({ seed: 211, rows, elites }, null, 2) + '\n',
);
console.log(
  rows.map((r) => [r.build, r.drop, r.result, r.waves.length]),
  elites.map((e) => [e.elite, e.log.length]),
);
