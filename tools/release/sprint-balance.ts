import { Run, seeds } from '../../games/rpd-last-roll/sprint/run.ts';
import { catalog, waves } from './sprint-kit.ts';
import assert from 'node:assert/strict';
for (const interrupt of [false, true])
  for (const gear of ['shield', 'speed_loader', 'stock']) {
    for (const seed of seeds) {
      const r = new Run(catalog, waves, seed);
      while (r.phase !== 'end') {
        const b = r.fight;
        b.toggle();
        while (!b.outcome && b.time < 120000) {
          if (interrupt) {
            const e = b.living.find((f) => f.charge >= 100 && f.spec.ranged);
            const g = b.guns[0];
            if (e && !g.intercept && !b.blockReason(g, e)) b.intercept(e, g);
          }
          b.advance(50);
        }
        assert.ok(b.outcome);
        r.finish(b);
        if (r.phase !== 'loot') break;
        if (r.reports.length === 1 && gear !== 'stock') {
          r.take(0);
          assert.equal(r.begin(gear), '');
          assert.ok(r.commit(0, 0));
        } else r.take(r.reports.length === 1 ? 2 : 1);
        if (r.load.hp <= 70) r.heal();
        r.start();
      }
      console.log(
        interrupt ? '主动' : '自动',
        gear,
        seed,
        r.load.hp ? '胜' : '败' + r.reports.length,
        r.load.hp,
        r.load.ammo.pistol,
        r.load.ammo.shotgun,
        r.reports.reduce((n, s) => n + s.meds, 0),
        r.reports.map((s) => s.hurt + '/' + s.interrupts).join(' '),
      );
    }
  }
