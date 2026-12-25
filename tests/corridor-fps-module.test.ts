import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startArena, configuredWave } from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { corridorFixture } from './corridor-fixture.ts';
import {
  loadGameBundleFromDisk,
  runGameWalkthrough,
} from '../tools/walkthrough/run-walkthrough.ts';
import { createGameSession } from '../packages/core/engine/session.ts';
import { hydrateSaveData } from '../packages/core/engine/save.ts';
import type { HeadlessModuleHooks } from '../packages/core/engine/module-hooks.ts';
import { gridCaseHooks } from '../packages/modules/grid-case/hooks.ts';
import {
  corridorFpsHooks,
  FPS_ID,
  type CorridorBattle,
  type CorridorState,
} from '../packages/modules/corridor-fps/hooks.ts';
import { SaveStateDataSchema } from '../packages/schema/save.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruina-fps-'));
after(() => {
  if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith('ruina-fps-'))
    fs.rmSync(root, { recursive: true, force: true });
});
const dir = corridorFixture(root);
const fresh = () => loadGameBundleFromDisk(dir).bundle;
function interactive(play: (b: CorridorBattle) => void): HeadlessModuleHooks {
  return {
    ...corridorFpsHooks,
    inkTags: {
      fpsCombat: (key, ctx) =>
        corridorFpsHooks.inkTags!.fpsCombat(key, {
          ...ctx,
          openInteraction: async <T>(channel: string, payload: unknown) => {
            assert.equal(channel, FPS_ID);
            const battle = payload as CorridorBattle;
            play(battle);
            assert.ok(battle.arena.outcome);
            return true as T;
          },
        }),
    },
  };
}
test('无头脚本走完撤退、报告、取得物品和胜利出口', async () => {
  const result = await runGameWalkthrough(root, 'fps-test');
  assert.equal(result.ok, true, result.failure?.message ?? '无头走查失败');
  assert.equal(result.stepsExecuted, 4);
});
test('同型敌人击杀与伤势、弹匣、刀耐久、生命跨存档保留，补给只发一次', async () => {
  const bundle = fresh();
  const fps = bundle.corridorFps!;
  fps.encounters.mixed.waves = fps.encounters.near.waves;
  fps.encounters.mixed.clueRules = [
    {
      when: { requireFile: 'report' },
      enemy: 'infected',
      effect: { kind: 'damage_mult', mult: 2 },
    },
  ];
  let visits = 0,
    injury = 0;
  const modules = [
    gridCaseHooks,
    interactive(({ arena: a, notices }) => {
      const [first, second] = a.enemies;
      if (++visits === 1) {
        assert.deepEqual(notices, []);
        a.hp = 76;
        a.knife = 81;
        first.hp = 0;
        a.fireWeapon(a.activeWeapon, [{ enemyUid: second.uid, part: 'body' }]);
        injury = second.hp;
        assert.ok(injury > 0 && injury < second.spec.maxHp);
        a.corridor!.z = -5;
        a.step(5);
        assert.equal(a.outcome, 'evacuated');
      } else {
        assert.equal(a.hp, 76);
        assert.equal(a.knife, 81);
        assert.equal(a.activeAmmo?.mag, 0);
        assert.equal(a.countGridAmmo('pistol_round'), 0);
        assert.deepEqual(
          a.livingEnemies.map((e) => e.uid),
          ['E2'],
        );
        assert.equal(second.hp, injury);
        assert.equal(second.damageTakenMult, 2);
        second.hp = 0;
        a.step(0.01);
        a.corridor!.z = -5;
        a.step(3);
        assert.equal(a.outcome, 'victory');
      }
    }),
  ];
  const session = createGameSession(bundle, { modules });
  await session.start();
  await session.clickHotspot('fight');
  assert.equal(session.getFlag('result'), 2);
  const data = SaveStateDataSchema.parse(JSON.parse(JSON.stringify(session.exportStateData())));
  const stored = data.moduleState![FPS_ID] as CorridorState;
  assert.equal(stored.encounters.mixed.remaining?.[0].uid, 'E2');
  const resumed = createGameSession(bundle, { modules });
  resumed.importStateData(hydrateSaveData(data, bundle));
  await resumed.clickHotspot('read');
  await resumed.clickHotspot('fight');
  assert.equal(resumed.getFlag('result'), 1);
  await resumed.clickHotspot('fight');
  assert.equal(visits, 2);
  const final = resumed.exportStateData();
  const board = AttacheCaseBoard.deserialize(final.moduleState!['grid-case'], bundle.gridCase);
  assert.equal(board.tray.filter((x) => x.id === 'green_herb').length, 1);
  assert.equal(stored.encounters.mixed.remaining?.[0].hp, injury);
});
test('旧存档缺少模块状态可进入战斗，阵亡先写入 0 生命再进入失败节点', async () => {
  const bundle = fresh(),
    s = createGameSession(bundle, { modules: [gridCaseHooks, corridorFpsHooks] });
  await s.start();
  const old = s.exportStateData();
  delete old.moduleState;
  s.importStateData(hydrateSaveData(old, bundle));
  await s.clickHotspot('fight', { interactionOptions: { combatOutcome: 'defeated' } });
  assert.equal(s.getFlag('status.hp'), 0);
  assert.equal(s.getFlag('result'), 3);
  assert.equal((s.exportStateData().moduleState![FPS_ID] as CorridorState).knife, 100);
});
test('第二波撤退只恢复当前波，已破坏的手和腿不复原', async () => {
  const bundle = fresh();
  const enc = bundle.corridorFps!.encounters.mixed;
  enc.waves = [bundle.corridorFps!.encounters.near.waves[0], enc.waves[0]];
  let count = 0;
  const s = createGameSession(bundle, {
    modules: [
      gridCaseHooks,
      interactive(({ arena: a, more }) => {
        count++;
        if (count === 1) {
          assert.equal(more, true);
          a.outcome = 'victory';
          return;
        }
        assert.equal(more, false);
        const enemy = a.enemies[1];
        if (count === 2) {
          for (const part of ['hand', 'legs'] as const)
            for (let i = 0; i < 2; i++)
              a.fireWeapon(a.activeWeapon, [{ enemyUid: enemy.uid, part }], {
                consumeResource: false,
              });
          assert.equal(enemy.spec.ranged, false);
          a.outcome = 'evacuated';
        } else {
          assert.equal(enemy.spec.ranged, false);
          assert.deepEqual(enemy.limbHits, { hand: 2, legs: 2 });
          a.outcome = 'victory';
        }
      }),
    ],
  });
  await s.start();
  await s.clickHotspot('fps_test_spot_key');
  await s.clickHotspot('fight');
  await s.clickHotspot('fight');
  assert.equal(count, 3);
});

test('YAML light attack controls real contact range, cost and feedback independently of thrust', () => {
  const bundle = fresh();
  const fps = bundle.corridorFps!;
  const action = fps.weapons.combat_knife.melee!.light;
  action.reach = 1.8;
  action.damage = 30;
  action.hitCost = 3;
  action.hitstopMs = 32;
  const board = new AttacheCaseBoard(bundle.gridCase!);
  const a = startArena({ grid:bundle.gridCase!, board, catalog:fps, hp:100,maxHp:100,
    knife:50,seed:42,wave:configuredWave(fps,'near',fps.encounters.near.waves[0]) });
  const foe = a.enemies[0];
  foe.lanePosition = 0;
  foe.distance = 2.3;
  assert.equal(a.triggerQuickKnife()[0].kind,'safe');
  foe.distance = 1.55;
  a.elapsedMs += action.recoveryMs;
  const ev = a.triggerQuickKnife()[0];
  assert.equal(ev.dmg,24);
  assert.equal(ev.meleeStopMs,32);
  assert.equal(a.knife,47);
  assert.equal(a.meleeAction('thrust').damage,38);
});
