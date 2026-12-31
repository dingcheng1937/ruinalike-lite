import { lockMouse, aimAt, fireMouse } from './corridor-controls.mjs';
import { afterPrologueStorage } from './spectrum-profile.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';

// Full 5-room survival-craft extraction E2E:
// Verifies clean Room-1 bow/knife starter crafting (zero barrel props, bounded room),
// bow draw & melee combat, Room-2 scarce pistol milestone, high-markup barter shop,
// Room-5 sealed Warden Boss gate, safe extraction, and meta stash persistence.
// Each alternative spends real resources or declines extraction. Give it its own
// fresh save so it cannot affect the original five-room victory and stash checks.
export async function playIsolatedBranch(browser, url, runDir, branch) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    storageState: afterPrologueStorage(url),
  });
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  try {
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.getByTestId('title-mode-extraction').click();
    await playExtraction(page, runDir, branch);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

export async function playThreeBattles(page, runDir) {
  await playIsolatedBranch(page.context().browser(), page.url(), runDir, 'crossbow');
  return playExtraction(page, runDir, 'extract');
}

async function playExtraction(page, runDir, branch) {
  const testCrossbow = branch === 'crossbow';
  let sawContact = false;
  const debug = () => page.evaluate(() => window.__fpsRunDebug());
  const click = (id) => page.getByTestId(id).click();
  const step = (ms) => page.evaluate((t) => window.advanceTime(t), ms);
  const shot = async (name) => {
    if (testCrossbow && !name.startsWith('crossbow')) return;
    if (branch === 'deep' && !name.startsWith('deep-')) return;
    if (name.startsWith('draft') || name.startsWith('route')) {
      const images = page.locator('.fr-draft-art, .fr-route-img');
      assert.equal(await images.count(), 3);
      await images.evaluateAll((nodes) => Promise.all(nodes.map((image) => image.decode())));
    }
    await page.screenshot({ path: path.join(runDir, name + '.png') });
  };

  await page.getByTestId('spectrum-meta-locked').waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await page.getByTestId('spectrum-open-meta').count(), 0);

  // Default extraction mode: clean survival-craft opening (zero preset clutter)
  await page.getByTestId('title-survival-overview').waitFor({ state: 'visible', timeout: 3000 });
  await click('spectrum-start-run');
  await page.getByTestId('run-prep').waitFor({ state: 'visible', timeout: 5000 });
  const initial = await debug();
  assert.equal(initial.mode, 'extraction');
  assert.equal(initial.carryMax, 16);
  assert.equal(initial.seed, 17);
  assert.equal(initial.meta.unlocked, false);

  // Room 1 starts with empty gear and clean 6-item survival tray; craft knife + bow + arrows!
  await shot('prep-survival-room1');
  await click('kit-recipes');
  await page.getByTestId('run-craft-craft_arrow').focus();
  assert.match(await page.locator('.recipe-preview').innerText(), /木箭 ×4.*木条束.*余0/);
  assert.equal(await page.getByTestId('run-craft-craft_bolt').count(), 0);
  await page.locator('.panel .close').click();
  assert.deepEqual((await debug()).barterCandidates, initial.barterCandidates);
  await click('run-quick-starter');

  const equipped = (id) => page.getByTestId('grid-case-canvas').locator(`[data-item="${id}"]`);
  async function stowIfEquipped(id) {
    const gear = equipped(id);
    const count = await gear.count();
    for (let n = count; n > 0; n--) {
      await gear.first().click();
      await click('run-stow');
      assert.equal(await gear.count(), n - 1, `failed to stow ${id}`);
    }
  }

  async function equipFromStorage(itemId) {
    if (!(await debug()).tray.some((item) => item.id === itemId)) return false;
    const nextBtn = page.locator('.store .label button', { hasText: '›' });
    const prevBtn = page.locator('.store .label button', { hasText: '‹' });
    while ((await prevBtn.count()) > 0 && (await prevBtn.isEnabled())) {
      await prevBtn.click();
    }
    let item = page.getByTestId('storage-grid').locator(`[data-item="${itemId}"]`).first();
    while (!(await item.count()) && (await nextBtn.count()) && (await nextBtn.isEnabled())) {
      await nextBtn.click();
    }
    if (!(await item.count())) {
      const groundItem = page.getByTestId('kit-ground-tray').locator(`[data-item="${itemId}"]`).first();
      assert.ok(await groundItem.count(), `missing stored ${itemId}`);
      const uid = await groundItem.getAttribute('data-uid');
      await groundItem.click();
      await click('kit-pickup-ground');
      if ((await page.getByTestId('grid-case-canvas').locator(`[data-uid="${uid}"]`).count()) === 1) {
        return true;
      }
      item = page.getByTestId('storage-grid').locator(`[data-uid="${uid}"]`).first();
    }
    assert.ok(await item.count(), `missing stored ${itemId}`);
    const uid = await item.getAttribute('data-uid');
    await item.click();
    await click('run-equip');
    return (await page.getByTestId('grid-case-canvas').locator(`[data-uid="${uid}"]`).count()) === 1;
  }

  let estimate;
  for (let room = 0; room < 5; room++) {
    // Between rooms: repair damaged weapons, craft arrows/ammo, and equip milestone pistol & supplies
    if (room >= 1) {
      if (room === 1) {
        const beforeChoices = await debug();
        const quickRecipe = (id) => page.locator('footer [data-craft="' + id + '"]');
        assert.match(await quickRecipe('craft_arrow').innerText(), /木箭 ×4/);
        assert.match(await quickRecipe('craft_bolt').innerText(), /短弩矢 ×3/);
        await quickRecipe('craft_bolt').hover();
        assert.match(await page.getByTestId('kit-item-hint').innerText(), /木条束.*余/);
        assert.deepEqual((await debug()).barterCandidates, beforeChoices.barterCandidates);
        await shot('crossbow-choices');
        if (testCrossbow) {
          assert.match(await quickRecipe('craft_bolt').innerText(), /装备栏/);
          await quickRecipe('craft_bolt').click();
          assert.equal(await equipped('bolt').count(), 1);
          assert.match(await equipped('bolt').innerText(), /×3/);
          await page.keyboard.press('Control+z');
          const undone = await debug();
          assert.deepEqual(undone.layout, beforeChoices.layout);
          assert.deepEqual(undone.barterCandidates, beforeChoices.barterCandidates);
          assert.equal(await equipped('bolt').count(), 0);
        }
        await click('kit-recipes');
        await page.getByTestId('run-craft-craft_bolt').hover();
        assert.match(await page.locator('.recipe-preview').innerText(), /短弩矢 ×3.*木条束/);
        await shot('room2-recipes');
        await page.locator('.panel .close').click();
        if (testCrossbow) {
          for (const id of ['bow', 'arrow', 'sticks']) await stowIfEquipped(id);
          for (const recipe of ['craft_crossbow', 'craft_bolt']) {
            await click('kit-recipes');
            const craft = page.getByTestId('run-craft-' + recipe);
            assert.match(await craft.innerText(), recipe === 'craft_crossbow' ? /装备栏/ : /主背包/);
            await craft.click();
          }
          assert.equal(await equipped('crossbow').count(), 1);
          const warning = page.getByTestId('kit-departure');
          assert.match(await warning.innerText(), /短弩矢在主背包/);
          assert.ok(await page.getByTestId('run-start-combat').isEnabled());
          await shot('crossbow-stowed');
          assert.ok(await equipFromStorage('bolt'), 'three bolts must enter the equipped bags');
          assert.equal(await warning.count(), 0);
          await shot('crossbow-kit');
          await click('run-start-combat');
          await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
          const slot = (await debug()).combat.slots.indexOf('crossbow');
          assert.ok(slot >= 0, 'crafted crossbow must be usable in room 2');
          const tips = await page.getByTestId('extraction-controls').innerText();
          assert.match(tips, new RegExp((slot + 1) + '\\s+简易弩\\s+按住右键.*左键发射.*自动上弦'));
          await click('opening-slot-' + (slot + 1));
          assert.equal((await debug()).combat.activeWeaponId, 'crossbow');
          await step(0);
          await lockMouse(page);
          await page.mouse.down({ button: 'right' });
          await step(520);
          const before = (await debug()).combat;
          assert.equal(before.activeWeaponId, 'crossbow');
          assert.equal(before.ammoId, 'bolt');
          assert.deepEqual([before.ammo.mag, before.ammo.reserve, before.durability], [1, 2, 8]);
          await fireMouse(page);
          await step(100);
          const fired = (await debug()).combat;
          await page.mouse.up({ button: 'right' });
          assert.equal(fired.stats.shotsFired, 1);
          assert.deepEqual([fired.ammo.mag, fired.ammo.reserve, fired.durability], [0, 2, 7]);
          assert.ok(fired.reloading, 'the next bolt must start winding without pressing R');
          assert.match(await page.getByTestId('archery-guide').innerText(), /上弦中/);
          await shot('crossbow-fired');
          await step(640);
          const winding = (await debug()).combat;
          assert.ok(winding.reloading);
          assert.match(await page.getByTestId('archery-guide').innerText(), /上弦中/);
          assert.deepEqual([winding.ammo.mag, winding.ammo.reserve], [0, 2]);
          await shot('crossbow-winding');
          await step(1400);
          const loaded = (await debug()).combat;
          assert.deepEqual([loaded.ammo.mag, loaded.ammo.reserve, loaded.durability], [1, 1, 7]);
          assert.equal(await page.getByTestId('archery-guide').count(), 0);
          return;
        }
      }
      const repairable = page.locator('[data-testid="grid-case-canvas"] [data-item="simple_knife"], [data-testid="grid-case-canvas"] [data-item="bow"]');
      const n = await repairable.count();
      for (let k = 0; k < n; k++) {
        await repairable.nth(k).click();
        const repBtn = page.getByTestId('kit-repair-weapon');
        if ((await repBtn.count()) > 0 && (await repBtn.isEnabled())) {
          if (room === 1) assert.match(await page.getByTestId('kit-item-hint').innerText(), /修理后耐久.*余/);
          await repBtn.click();
        }
      }
      for (const [mat, recipe] of [['sticks', 'craft_arrow'], ['ammo_parts', 'craft_pistol_ammo']]) {
        const matEl = page.locator(`[data-testid="storage-grid"] [data-item="${mat}"]`).first();
        if ((await matEl.count()) > 0) {
          await matEl.click();
          const craftBtn = page.locator(`[data-craft="${recipe}"]`).first();
          if ((await craftBtn.count()) > 0) await craftBtn.click();
        }
      }
      if (room >= 2) {
        if (!(await equipped('sls_pistol').count())) {
          // The trigger and plank can split apparently free space into isolated cells.
          for (const id of ['bow', 'arrow', 'pistol_round', 'green_herb', 'spray', 'trigger', 'plank']) {
            await stowIfEquipped(id);
          }
          assert.ok(await equipFromStorage('sls_pistol'), 'silver eagle needs a free 2×2 space');
        }
      }
      for (const id of ['pistol_round', 'arrow', 'spray', 'green_herb', 'flare']) {
        await equipFromStorage(id);
      }
      if (room >= 2) {
        assert.equal(await equipped('sls_pistol').count(), 1);
        assert.ok(await equipped('pistol_round').count(), '9mm must be in the equipped bags');
        if (room === 2) assert.equal((await debug()).ammoInCase.pistol, 4);
        if (room === 2) await shot('room3-pistol-equipped');
      }
    }

    await click('run-start-combat');
    await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
    // Stop the real animation loop before the click, including on a slow machine.
    await step(0);
    await lockMouse(page);
    const state = await debug();
    assert.equal(state.stageIndex, room);
    assert.equal(state.visorMode, false);
    assert.equal(state.rpgCombatMode, false, 'split wings must not enable RPG pacing');
    assert.equal(state.handPose, undefined);
    assert.equal(state.combat.sfxEnabled, false);
    assert.equal(state.combat.meleeFeatures.manualHolsterOnly, true);
    if (room === 0) {
      assert.equal(state.combat.props.length, 0, 'Room 1 must have zero explosive barrel/electric props');
      if (branch === 'deep') {
        const resources = s => [s.hp, s.knife, s.ammoInCase, s.combat.durability,
          s.combat.stamina, s.combat.activeWeaponId, s.combat.enemies.map(e => e.hp)];
        await page.keyboard.press('F4');
        await page.keyboard.press('x');
        await step(100);
        const visor = await debug();
        assert.ok(visor.visorMode && visor.rpgCombatMode && visor.tacticalFocusActive);
        assert.equal(visor.combat.extractionHud, undefined);
        assert.equal(visor.combat.extractionImpacts, undefined);
        assert.equal(visor.combat.clock.simTimeMs - state.combat.clock.simTimeMs, 30);
        await shot('deep-visor');
        await page.keyboard.press('F4');
        await page.keyboard.press('v');
        await step(100);
        const empty = await debug();
        assert.equal(empty.visorMode, false);
        assert.equal(empty.rpgCombatMode, false);
        assert.equal(empty.tacticalFocusActive, false);
        assert.equal(empty.combat.extractionHud.gear.current.id, 'unarmed');
        assert.equal(empty.combat.clock.simTimeMs - visor.combat.clock.simTimeMs, 100);
        await page.keyboard.press('v');
        await step(100);
        const restored = await debug();
        assert.deepEqual(resources(restored), resources(state), 'F4 and V must preserve the real loadout and HP');
        assert.equal(restored.combat.extractionHud.gear.current.id, state.combat.activeWeaponId);
        await shot('deep-restored');
      }
    }
    if (room === 4) await shot('room5-boss-gate');

    // Phase A (Opening ranged salvo): fire bow/pistol/flashbang while holding ADS continuously (fast & realistic)
    const openingSlots = state.combat.slots;
    if (room >= 2) assert.ok(openingSlots.includes('sls_pistol'), 'missing pistol combat slot');
    const rangedSlotIdx =
      openingSlots.indexOf('sls_pistol') >= 0
        ? openingSlots.indexOf('sls_pistol')
        : openingSlots.indexOf('bow');
    if (rangedSlotIdx >= 0) {
      const rangedId = openingSlots[rangedSlotIdx];
      await page.keyboard.press('Digit' + (rangedSlotIdx + 1));
      await page.mouse.down({ button: 'right' });
      await step(520);
      const wings = (await debug()).combat.extractionHud;
      assert.equal(wings.gear.current.id, rangedId);
      assert.ok(wings.gear.spare.some(item => item.key === 'V'));
      if (room >= 2) {
        const armed = (await debug()).combat;
        assert.equal(armed.activeWeaponId, 'sls_pistol');
        assert.equal(armed.ammo.mag + armed.ammo.reserve, state.ammoInCase.pistol);
        assert.ok(state.ammoInCase.pistol >= [4, 12, 6][room - 2], 'missing purchased ammunition');
      }
      for (let shotIdx = 0; shotIdx < 10; shotIdx++) {
        const info = await page.evaluate(() => {
          const c = window.__fpsRunDebug().combat;
          if (!c || c.outcome) return null;
          const nearest = [...c.enemies].sort((a, b) => a.distance - b.distance)[0];
          const rounds = (c.ammo?.mag ?? 0) + (c.ammo?.reserve ?? 0);
          const dur = c.durability ?? 1;
          const prop = (c.props ?? []).find((p) => p.distance > 2.6 && p.x > 30 && p.x < innerWidth - 30);
          let target = prop ?? null;
          if (!target) {
            for (const enemy of [...c.enemies].sort((a, b) => a.distance - b.distance)) {
              for (const part of ['weak', 'head', 'legs', 'body']) {
                const p = c.partPoint(enemy.uid, part);
                if (p && p.x > 0 && p.y > 0 && p.x < innerWidth && p.y < innerHeight && c.partAt(p.x, p.y)) {
                  target = p;
                  break;
                }
              }
              if (target) break;
            }
          }
          return {
            rounds,
            mag: c.ammo?.mag ?? 0,
            dur,
            nearestDist: nearest?.distance ?? 99,
            incoming: (c.incomingAxes ?? 0) > 0 || c.enemies.some((e) => e.parryWindow),
            target,
          };
        });
        if (!info || info.rounds <= 0 || info.dur <= 0 || info.nearestDist < 2.2 || info.incoming || !info.target) {
          break;
        }
        if (info.mag === 0 && rangedId !== 'bow') {
          await page.keyboard.press('KeyR');
          await step(1650);
          continue;
        }
        await aimAt(page, info.target);
        if (rangedId === 'bow') {
          await page.mouse.down();
          await step(840);
          await page.mouse.up();
          await step(120);
        } else {
          await step(60);
          await fireMouse(page);
          await step(360);
        }
      }
      await page.mouse.up({ button: 'right' });
      await step(120);
    }

    // Phase B (Close-quarters melee + parry + kick + heal cleanup, turning toward off-axis enemies)
    const knifeSlotIdx = openingSlots.findIndex((s) => s === 'simple_knife' || s === 'combat_knife');
    if (knifeSlotIdx >= 0) await page.keyboard.press('Digit' + (knifeSlotIdx + 1));
    await page.keyboard.down('w');
    let guardSteps = 0;
    for (let i = 0; i < 650; i++) {
      const snap = await page.evaluate(() => {
        const c = window.__fpsRunDebug().combat;
        if (!c || c.outcome) return null;
        const nearest = [...c.enemies].sort((a, b) => a.distance - b.distance)[0];
        const aimPt = nearest ? c.partPoint(nearest.uid, 'body') ?? c.partPoint(nearest.uid, 'head') : null;
        return {
          contact: c.extractionImpacts?.find(hit => hit.number),
          hp: c.hp,
          stamina: c.stamina,
          moving: c.tactical?.moving,
          grabbed: c.grabbed,
          interaction: !!c.interaction,
          slots: c.slots,
          activeWeaponId: c.activeWeaponId,
          executable: c.enemies.some((e) => e.executable),
          parryWindow: c.enemies.some((e) => e.parryWindow),
          incomingAxe: (c.incomingAxes ?? 0) > 0,
          defenseLocked: c.defenseLocked,
          guardRecoveryMs: c.guardRecoveryMs,
          recoveringMelee: c.recoveringMelee,
          meleeCharge: c.meleeCharge,
          meleeTargets: c.meleeTargets?.length ?? 0,
          meleeObstacles: c.meleeObstacles?.length ?? 0,
          nearestDist: nearest?.distance ?? 99,
          dx: nearest ? (nearest.lanePosition ?? 0) - (c.tactical?.position ?? 0) : 0,
          aimPt,
        };
      });
      if (!snap) break;
      if (snap.contact && !sawContact) {
        assert.ok(snap.contact.damage > 0);
        assert.equal(snap.contact.guarded, false);
        assert.equal(snap.contact.metal, false);
        sawContact = true;
        await shot('extraction-contact');
      }

      if (snap.grabbed) {
        await page.keyboard.press('f');
      } else if (!snap.interaction) {
        if (snap.meleeTargets === 0 && snap.aimPt && snap.nearestDist <= 3.5) {
          await aimAt(page, snap.aimPt);
        }
        if (snap.meleeTargets === 0 && Math.abs(snap.dx) > 0.45 && snap.nearestDist <= 3.5) {
          await page.keyboard.up('w');
          const key = snap.dx > 0 ? 'd' : 'a';
          await page.keyboard.down(key);
          await step(140);
          await page.keyboard.up(key);
          await page.keyboard.down('w');
          continue;
        }
        if (!snap.moving) {
          await page.keyboard.up('w');
          await page.keyboard.down('w');
        }
        if (snap.hp <= 55 && snap.slots.includes('heal')) {
          await page.keyboard.press('Digit' + (snap.slots.indexOf('heal') + 1));
          if (knifeSlotIdx >= 0) await page.keyboard.press('Digit' + (knifeSlotIdx + 1));
        } else if (guardSteps > 0) {
          if (!--guardSteps) await page.keyboard.up('Space');
        } else if (!snap.defenseLocked && !snap.guardRecoveryMs && (snap.parryWindow || snap.incomingAxe)) {
          await page.keyboard.down('Space');
          await page.mouse.up({ button: 'right' });
          guardSteps = 6;
        } else if (snap.executable) {
          await page.keyboard.press('f');
          await page.mouse.up({ button: 'right' });
        } else if (!snap.recoveringMelee) {
          if (snap.meleeCharge) {
            if (snap.meleeCharge.power >= 0.9 && (snap.meleeTargets > 0 || snap.meleeObstacles > 0)) {
              await page.mouse.up({ button: 'right' });
            }
          } else if (snap.meleeTargets > 0) {
            if (snap.stamina >= 40) await page.mouse.down({ button: 'right' });
            else await fireMouse(page);
          } else if (snap.meleeObstacles > 0) {
            await fireMouse(page);
          }
        }
      }
      await step(60);
    }
    await page.mouse.up({ button: 'right' });
    await page.keyboard.up('Space');
    await page.keyboard.up('w');

    const after = await debug();
    if (after.combat && after.combat.outcome !== 'victory') {
      await shot('failed-assault');
      assert.fail(
        JSON.stringify({
          room,
          hp: after.hp,
          weapon: after.combat.activeWeaponId,
          stats: after.combat.stats,
          enemies: after.combat.enemies.map((e) => [e.hp, e.distance]),
        }),
      );
    }

    await page.getByTestId('run-report').waitFor({ state: 'visible', timeout: 8000 });
    if (room >= 2) {
      const report = (await debug()).latestReport;
      assert.equal(report.stageIndex, room);
      assert.ok(report.report.reactionSide.shotsFired > 0, 'pistol must fire');
    }
    if (room === 1) {
      // Room 2 milestone: scarce pistol + 4 rounds earned!
      await page.getByTestId('run-milestone-note').waitFor({ state: 'visible', timeout: 3000 });
    }

    await click('run-to-draft');
    if (room === 0) {
      assert.match(await page.getByTestId('draft-stock-0').innerText(), /破甲弩矢 ×2（缺铁片）/);
      assert.match(await page.getByTestId('draft-stock-2').innerText(), /加密军用盘\s*\+1/);
      for (const [idx, value] of [8, 9, 52].entries()) {
        const stock = await page.getByTestId('draft-stock-' + idx).innerText();
        assert.equal(Number(stock.match(/黑市整堆可抵 ◆(\d+)/)?.[1]), value);
      }
      await shot('draft-0');
    }
    if (room >= 2) assert.equal(await page.getByTestId('draft-stock-0').count(), 0);
    // Pick Room 1 contraband draft ('draft_early_drive' is index 2) so black-market barter has high-value collateral
    await click(room === 0 ? 'run-draft-2' : 'run-draft-skip');

    if (room === 4) {
      assert.ok(sawContact, 'the real five-room run must show a settled melee contact');
      // Room 5 cleared -> Extraction lift choice!
      await page.getByTestId('run-extract').waitFor({ state: 'visible', timeout: 5000 });
      const preview = await page.getByTestId('extraction-estimate').innerText();
      const prices = preview.match(/总值 ◆(\d+) · 配给 \+◆(\d+) · 入仓 (\d+) 件/);
      assert.ok(prices, preview);
      estimate = prices.slice(1).map(Number);
      await shot('room5-extraction-lift');
      if (branch === 'deep') {
        await click('run-extract-deeper');
        await click('run-shop-leave');
        await click('run-route-0');
        await page.getByTestId('run-prep').waitFor();
        const prep = await debug();
        assert.equal(prep.stageIndex, 5);
        assert.equal(prep.stagesCleared, 5);
        assert.deepEqual(prep.meta, initial.meta, 'deferring extraction must not award the stash');
        assert.deepEqual(prep.record, initial.record);
        await click('run-start-combat');
        await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
        await step(0);
        await lockMouse(page);
        await step(150);
        const next = await debug();
        assert.equal(next.stageIndex, 5);
        assert.equal(next.mode, 'extraction');
        assert.equal(next.visorMode, false);
        assert.equal(next.rpgCombatMode, false);
        assert.equal(next.handPose, undefined);
        assert.equal(next.combat.extractionHud, undefined, 'room 6 restores wrist instruments');
        assert.equal(next.combat.extractionImpacts, undefined);
        assert.ok(next.combat.enemies.length > 0);
        assert.deepEqual(next.ammoInCase, prep.ammoInCase);
        await shot('deep-room6');
        return;
      }
      await click('run-extract-now');
      break;
    }

    // Rooms 1..4 cleared -> High-markup black-market barter shop!
    await page.getByTestId('run-shop').waitFor({ state: 'visible', timeout: 5000 });
    if (room === 0) {
      // Exercise a real high-markup barter trade using encrypted_drive contraband (value 48) for Room-1 survival kit
      const payDrive = page.getByTestId('barter-pay-encrypted_drive').first();
      await payDrive.click();
      await click('shop-offer-shop_survival_kit');
      const net = page.getByTestId('shop-net');
      assert.match(await net.innerText(), /加密军用盘\s*-1\s*（余0）/);
      assert.match(await net.innerText(), /铁片\s*\+1\s*（余2）/);
      await shot('room1-barter-shop');
      await click('run-shop-confirm');
      assert.equal(await net.count(), 0);
      assert.equal(await payDrive.count(), 0);
    } else {
      const [payment, extra, ammo, rounds] = [
        ['encrypted_drive', null, null, 0],
        ['sealed_isotope', 'cryo_catalyst', 'shop_extra_9mm', 12],
        ['blackbox_recorder', 'flux_core', 'shop_pistol_ammo', 6],
      ][room - 1];
      const total9mm = (s) => s.ammoInCase.pistol + s.tray.reduce(
        (sum, item) => sum + (item.id === 'pistol_round' ? item.count : 0), 0,
      );
      const start = await debug();
      const offers = ['shop_blade_service'];
      if (ammo) offers.push(ammo);
      for (const id of offers) await click('shop-offer-' + id);
      await click('barter-pay-' + payment);
      const confirm = page.getByTestId('run-shop-confirm');
      if (extra) {
        assert.equal(await confirm.isEnabled(), false, 'a single payment cannot cover ammo and repair');
        await click('barter-pay-' + extra);
      }
      assert.ok(await confirm.isEnabled(), 'the two selected items must cover the quote');
      await confirm.click();
      const paid = await debug();
      for (const id of offers) assert.ok(paid.shopOffers.find((o) => o.id === id)?.purchased, id);
      assert.equal(total9mm(paid) - total9mm(start), rounds);
      assert.ok(!paid.barterCandidates.some((i) => i.id === payment || i.id === extra));
    }
    await click('run-shop-leave');

    const route = await debug();
    assert.equal(route.routes.length, room === 3 ? 2 : 3);
    if (room < 3) assert.equal(route.routes[2].id, 'wild');
    if (room === 0) await shot('route-0');
    // Pick Room 4 safehouse route before Boss (flare + scrap + string + heal) for reliable survival play
    await click(room === 3 ? 'run-route-1' : 'run-route-0');
  }

  await page.getByTestId('run-ended').waitFor({ timeout: 5000 });
  await shot('extraction-victory');
  const won = await debug();
  assert.equal(won.outcome, 'victory');
  assert.equal(won.stagesCleared, 5);
  assert.equal(await page.getByTestId('run-injury-review').count(), 0);
  assert.match(await page.getByTestId('run-ended').innerText(), /下一局.*局外仓/);
  assert.equal(won.meta.unlocked, true);
  assert.equal(won.meta.extractions, initial.meta.extractions + 1);
  assert.equal(won.meta.deepExtractions, initial.meta.deepExtractions);
  const [value, pointsGained, stashedCount] = estimate;
  assert.match(await page.getByTestId('run-ended').innerText(), new RegExp('总估值 ◆' + value + '）'));
  assert.deepEqual(won.extractionSettlement, { pointsGained, stashedCount });
  assert.equal(won.meta.supplyPoints, initial.meta.supplyPoints + pointsGained);
  assert.equal(won.meta.stash.length, initial.meta.stash.length + stashedCount);
  assert.ok(won.meta.supplyPoints > initial.meta.supplyPoints, 'extracted loot must increase meta supply points');

  await click('run-random-restart');
  const fresh = await debug();
  assert.notEqual(fresh.seed, won.seed);
  assert.equal(fresh.stagesCleared, 0);
  assert.equal(fresh.latestReport, null);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('spectrum-replay-controls').waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await page.getByTestId('title-lockdown-1').isEnabled(), true);
  assert.equal(await page.getByTestId('title-lockdown-2').isEnabled(), false);
  await click('spectrum-open-meta');
  await page.getByTestId('spectrum-meta-modal').waitFor({ state: 'visible', timeout: 3000 });
  await shot('title-meta');
  await page.getByRole('button', { name: '关闭' }).click();
  // A demo can sell and upgrade a private copy of the actual winner's stash.
  // Opening the real kit afterwards must still show exactly what was extracted.
  await page.getByTestId('title-advanced').locator('summary').click();
  await click('spectrum-open-demos');
  await click('demo-launch-pack-starter');
  await click('kit-open-stash');
  const sales = page.getByRole('button', { name: /^变现 \+◆/ });
  assert.equal(await sales.count(), won.meta.stash.length);
  await sales.first().click();
  assert.equal(await sales.count(), won.meta.stash.length - 1);
  await click('prep-upgrade-bladeTier');
  await page.locator('.panel .close').click();
  await click('demo-back-hub');
  await click('demo-hub-exit');
  await click('spectrum-start-run');
  const restored = await debug();
  assert.deepEqual(restored.record, won.record);
  // localStorage omits optional undefined durability and tier fields.
  assert.deepEqual(restored.meta, JSON.parse(JSON.stringify(won.meta)));
  await click('kit-open-stash');
  const loot = restored.meta.stash.at(-1);
  await page.getByTestId('stash-take-' + loot.id).last().click();
  assert.equal((await debug()).meta.stash.length, restored.meta.stash.length - 1);
  await page.locator('.panel .close').click();
  assert.ok((await debug()).tray.some(i => i.id === loot.id));
  await click('spectrum-exit-title');
  return won.record;
}
