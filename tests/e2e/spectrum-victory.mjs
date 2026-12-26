import { lockMouse, aimAt, fireMouse } from './corridor-controls.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';

// Full 5-room survival-craft extraction E2E:
// Verifies clean Room-1 bow/knife starter crafting (zero barrel props, bounded room),
// bow draw & melee combat, Room-2 scarce pistol milestone, high-markup barter shop,
// Room-5 sealed Warden Boss gate, safe extraction, and meta stash persistence.
export async function playThreeBattles(page, runDir) {
  const debug = () => page.evaluate(() => window.__fpsRunDebug());
  const click = (id) => page.getByTestId(id).click();
  const step = (ms) => page.evaluate((t) => window.advanceTime(t), ms);
  const shot = async (name) => {
    if (name.startsWith('draft') || name.startsWith('route')) {
      const images = page.locator('.fr-draft-art, .fr-route-img');
      assert.equal(await images.count(), name.startsWith('draft') ? 3 : 2);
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
  assert.equal(initial.seed, 17);
  assert.equal(initial.meta.unlocked, false);

  // Room 1 starts with empty gear and clean 6-item survival tray; craft knife + bow + arrows!
  await shot('prep-survival-room1');
  await click('run-quick-starter');

  // Helper to locate and equip an item across storage pages
  async function equipFromStorage(itemId) {
    const nextBtn = page.locator('.store .label button', { hasText: '›' });
    const prevBtn = page.locator('.store .label button', { hasText: '‹' });
    for (let p = 0; p < 4; p++) {
      const item = page.locator(`[data-testid="storage-grid"] [data-item="${itemId}"]`).first();
      if ((await item.count()) > 0) {
        await item.click();
        const eq = page.getByTestId('run-equip');
        if ((await eq.count()) > 0) await eq.click();
        return true;
      }
      if ((await nextBtn.count()) > 0 && (await nextBtn.isEnabled())) {
        await nextBtn.click();
      } else break;
    }
    while ((await prevBtn.count()) > 0 && (await prevBtn.isEnabled())) {
      await prevBtn.click();
    }
    return false;
  }

  for (let room = 0; room < 5; room++) {
    // Between rooms: repair damaged weapons, craft arrows/ammo, and equip milestone pistol & supplies
    if (room >= 1) {
      const repairable = page.locator('[data-testid="grid-case-canvas"] [data-item="simple_knife"], [data-testid="grid-case-canvas"] [data-item="bow"]');
      const n = await repairable.count();
      for (let k = 0; k < n; k++) {
        await repairable.nth(k).click();
        const repBtn = page.getByTestId('kit-repair-weapon');
        if ((await repBtn.count()) > 0 && (await repBtn.isEnabled())) {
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
        const hasPistolEquipped = (await page.locator('[data-testid="grid-case-canvas"] [data-item="sls_pistol"]').count()) > 0;
        if (!hasPistolEquipped) {
          // Stow bow & loose 1x1 items briefly so 2x2 sls_pistol always finds a clean 2x2 slot in gear
          for (const id of ['bow', 'arrow', 'pistol_round', 'green_herb', 'spray']) {
            const gItem = page.locator(`[data-testid="grid-case-canvas"] [data-item="${id}"]`).first();
            if ((await gItem.count()) > 0) {
              await gItem.click();
              const stow = page.getByTestId('run-stow');
              if ((await stow.count()) > 0) await stow.click();
            }
          }
          await equipFromStorage('sls_pistol');
        }
      }
      for (const id of ['pistol_round', 'arrow', 'spray', 'green_herb', 'flare']) {
        await equipFromStorage(id);
      }
    }

    await click('run-start-combat');
    await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
    await lockMouse(page);
    const state = await debug();
    assert.equal(state.stageIndex, room);
    if (room === 0) {
      assert.equal(state.combat.props.length, 0, 'Room 1 must have zero explosive barrel/electric props');
    }
    if (room === 4) await shot('room5-boss-gate');

    // Phase A (Opening ranged salvo): fire bow/pistol/flashbang while holding ADS continuously (fast & realistic)
    const openingSlots = state.combat.slots;
    const rangedSlotIdx =
      openingSlots.indexOf('sls_pistol') >= 0
        ? openingSlots.indexOf('sls_pistol')
        : openingSlots.indexOf('bow');
    if (rangedSlotIdx >= 0) {
      const rangedId = openingSlots[rangedSlotIdx];
      await page.keyboard.press('Digit' + (rangedSlotIdx + 1));
      await page.mouse.down({ button: 'right' });
      await step(520);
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
          await page.mouse.up({ button: 'right' });
          await page.keyboard.down('Space');
          guardSteps = 6;
        } else if (snap.executable) {
          await page.mouse.up({ button: 'right' });
          await page.keyboard.press('f');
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
    if (room === 1) {
      // Room 2 milestone: scarce pistol + 4 rounds earned!
      await page.getByTestId('run-milestone-note').waitFor({ state: 'visible', timeout: 3000 });
    }

    await click('run-to-draft');
    if (room === 0) await shot('draft-0');
    // Pick Room 1 contraband draft ('draft_early_drive' is index 2) so black-market barter has high-value collateral
    await click(room === 0 ? 'run-draft-2' : 'run-draft-skip');

    if (room === 4) {
      // Room 5 cleared -> Extraction lift choice!
      await page.getByTestId('run-extract').waitFor({ state: 'visible', timeout: 5000 });
      await shot('room5-extraction-lift');
      await click('run-extract-now');
      break;
    }

    // Rooms 1..4 cleared -> High-markup black-market barter shop!
    await page.getByTestId('run-shop').waitFor({ state: 'visible', timeout: 5000 });
    if (room === 0) {
      // Exercise a real high-markup barter trade using encrypted_drive contraband (value 48) for Room-1 survival kit
      const payDrive = page.getByTestId('barter-pay-encrypted_drive').first();
      if ((await payDrive.count()) > 0) {
        await payDrive.click();
        await click('shop-offer-shop_survival_kit');
        await shot('room1-barter-shop');
        await click('run-shop-confirm');
      }
    } else if (room >= 1) {
      // Trade contraband for blade/HP maintenance + emergency ammo in Rooms 2-4
      const contraband = page.locator('.fr-barter-item.is-contraband:not(:disabled)').first();
      if ((await contraband.count()) > 0) {
        await contraband.click();
        const offerId = 'shop-offer-shop_blade_service';
        const offer = page.getByTestId(offerId);
        if ((await offer.count()) > 0 && (await offer.isEnabled())) {
          await offer.click();
          const confirm = page.getByTestId('run-shop-confirm');
          if (await confirm.isEnabled()) await confirm.click();
        }
      }
    }
    await click('run-shop-leave');

    const route = await debug();
    assert.equal(route.routes.length, 2);
    if (room === 0) await shot('route-0');
    // Pick Room 4 safehouse route before Boss (flare + scrap + string + heal) for reliable survival play
    await click(room === 3 ? 'run-route-1' : 'run-route-0');
  }

  await page.getByTestId('run-ended').waitFor({ timeout: 5000 });
  await shot('extraction-victory');
  const won = await debug();
  assert.equal(won.outcome, 'victory');
  assert.equal(won.stagesCleared, 5);
  assert.ok(won.meta.extractions >= initial.meta.extractions + 1);
  assert.ok(won.meta.supplyPoints > initial.meta.supplyPoints, 'extracted loot must increase meta supply points');

  await click('run-random-restart');
  const fresh = await debug();
  assert.notEqual(fresh.seed, won.seed);
  assert.equal(fresh.stagesCleared, 0);
  assert.equal(fresh.latestReport, null);
  await page.reload({ waitUntil: 'networkidle' });
  await click('spectrum-open-meta');
  await page.getByTestId('spectrum-meta-modal').waitFor({ state: 'visible', timeout: 3000 });
  await shot('title-meta');
  await page.getByRole('button', { name: '关闭' }).click();
  await click('spectrum-start-run');
  const restored = await debug();
  assert.deepEqual(restored.record, won.record);
  // localStorage omits optional undefined durability and tier fields.
  assert.deepEqual(restored.meta, JSON.parse(JSON.stringify(won.meta)));
  await click('spectrum-exit-title');
  return won.record;
}
