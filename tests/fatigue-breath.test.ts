import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FATIGUE_BREATH,
  cameraBreath,
  fatigueIntensity,
  fatigueWalkScale,
} from '../packages/modules/depth-combat/engine/fatigue-breath.ts';

test('全局喘息 · 体力充足保持原移速，低体力线性减速且不低于下限', () => {
  assert.equal(fatigueWalkScale(100, 100), 1);
  assert.equal(fatigueWalkScale(25, 100), 1, '25% 为阈值起点，不减速');
  assert.ok(fatigueWalkScale(20, 100) < 1 && fatigueWalkScale(20, 100) > FATIGUE_BREATH.walkFloor);
  assert.equal(fatigueWalkScale(0, 100), FATIGUE_BREATH.walkFloor);
  assert.equal(fatigueWalkScale(100, 0), 1, '无体力上限时保持默认');
  assert.equal(fatigueIntensity(0, 100), 1);
  assert.equal(fatigueIntensity(100, 100), 0);
});

test('全局喘息 · 平时即有轻微镜头起伏，低体力幅度明显增大，低动态收敛', () => {
  let calmPeak = 0;
  let tiredPeak = 0;
  for (let ms = 0; ms < 12000; ms += 50) {
    const calm = cameraBreath(ms, 100, 100);
    const tired = cameraBreath(ms, 10, 100);
    calmPeak = Math.max(calmPeak, Math.abs(calm.camY));
    tiredPeak = Math.max(tiredPeak, Math.abs(tired.camY));
  }
  assert.ok(calmPeak >= FATIGUE_BREATH.calmAmpPx * 0.95, `平时应有轻微喘息，实测 ${calmPeak}`);
  assert.ok(tiredPeak > calmPeak * 1.6, `低体力喘息应明显放大，实测 ${tiredPeak} vs ${calmPeak}`);
  const reduced = cameraBreath(1000, 10, 100, true);
  const normal = cameraBreath(1000, 10, 100, false);
  assert.ok(Math.abs(reduced.camY) < Math.abs(normal.camY), '低动态应收敛镜头起伏');
});
