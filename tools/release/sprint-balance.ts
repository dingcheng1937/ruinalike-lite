import { Run, seeds } from '../../games/rpd-last-roll/sprint/run.ts';
import { catalog, waves } from './sprint-kit.ts';
import assert from 'node:assert/strict';

// Replay the same rooms. Only aim choice and attachment placement differ.
for (const precise of [false, true])
  for (const built of [false, true]) {
    const results = [];
    for (const seed of seeds) {
      const r = new Run(catalog, waves, seed);
      if (built) {
        for (const [id, y] of [
          ['precision_core', 0],
          ['ward', 1],
        ] as const) {
          const item = r.board.tray.find((i) => i.id === id)!;
          assert.ok(r.board.placeFromTray(item.uid, 0, y, 0).ok);
        }
      }
      while (r.phase === 'prep') {
        r.start();
        assert.equal(r.phase, 'fight');
        const b = r.fight;
        b.toggle();
        while (!b.outcome && b.time < 120000) {
          const g = b.guns.find((x) => x.active);
          const next = b.guns.find((x) => (x.ammo ? b.ammo[x.ammo] > 0 : b.knife > 0));
          if (next && next !== g) b.switchTo(next.uid);
          else if (g) {
            const e = b.living[0];
            const part =
              precise && e.distance <= 5
                ? 'head'
                : e.spec.ranged && e.charge && e.hp > 20
                  ? 'hand'
                  : 'body';
            b.target(g.uid, e.uid, part);
          }
          b.advance(100);
        }
        assert.ok(b.outcome);
        r.finish(b);
        if (r.reports.length === 1) r.take(r.choices.findIndex((x) => x.wave?.id === 'charge'));
        else if (r.reports.length === 2) r.take(r.choices.findIndex((x) => x.cost));
      }
      results.push({
        win: Number(r.load.hp > 0),
        hp: r.load.hp,
        ammo: r.reports.reduce((n, x) => n + x.pistol + x.shotgun, 0),
        procs: r.reports.reduce((n, x) => n + x.triggers, 0),
      });
    }
    const mean = (key: keyof (typeof results)[number]) =>
      (results.reduce((n, x) => n + x[key], 0) / results.length).toFixed(1);
    console.log(
      precise ? '近距瞄头' : '躯干优先',
      built ? '精准＋护盾' : '基础',
      '胜场',
      results.filter((x) => x.win).length,
      '平均余血',
      mean('hp'),
      '耗弹',
      mean('ammo'),
      '触发',
      mean('procs'),
    );
  }
