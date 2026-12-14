import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const IS_WIN = process.platform === 'win32';
const PRODUCTION_BUILD = process.argv.includes('--production');

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('无法获取可用端口'));
        return;
      }
      const port = addr.port;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // ignore until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`开发服务器在 ${timeoutMs}ms 内未就绪: ${url}`);
}

async function main() {
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(
    'pnpm',
    PRODUCTION_BUILD
      ? ['exec', 'vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort']
      : ['exec', 'vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: ROOT,
      shell: IS_WIN,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GAME: 'rpd-prologue' },
    },
  );

  let serverLogs = '';
  server.stdout.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  server.stderr.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });

  const browser = await chromium.launch({ headless: true });

  try {
    await waitForServer(baseUrl);
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const failedRequests = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('favicon.ico')) {
        failedRequests.push(`${res.status()} ${res.url()}`);
      }
    });

    async function ensureScene() {
      const sceneVisible = await page.getByTestId('iso-scene-stage').isVisible().catch(() => false);
      if (!sceneVisible) {
        await page.getByTestId('map-enter-scene-btn').click();
        await page.getByTestId('iso-scene-stage').waitFor({ state: 'visible' });
      }
    }

    async function ensureMap() {
      const sceneVisible = await page.getByTestId('iso-scene-stage').isVisible().catch(() => false);
      if (sceneVisible) {
        await page.getByTestId('iso-scene-open-map').click();
        await page.getByTestId('iso-scene-stage').waitFor({ state: 'hidden' });
      }
    }

    const verifiedScenes = new Set();

    async function assertSceneLoaded(expectedFile) {
      await ensureScene();
      await page.waitForFunction(
        (file) => {
          const stage = document.querySelector('[data-testid="iso-scene-stage"]');
          const img = document.querySelector('[data-testid="iso-scene-bg-img"]');
          const src = stage?.getAttribute('data-scene-src') ?? '';
          return Boolean(
            src.endsWith(file) &&
              img &&
              img.complete &&
              img.naturalWidth > 0 &&
              img.naturalHeight > 0,
          );
        },
        expectedFile,
        { timeout: 5000 },
      );
      const metrics = await page.evaluate(() => {
        const stage = document.querySelector('[data-testid="iso-scene-stage"]');
        const img = document.querySelector('[data-testid="iso-scene-bg-img"]');
        return {
          src: stage?.getAttribute('data-scene-src') ?? '',
          w: img?.naturalWidth ?? 0,
          h: img?.naturalHeight ?? 0,
        };
      });
      assert.ok(metrics.src.endsWith(expectedFile), `期望场景图 ${expectedFile}，实际 ${metrics.src}`);
      assert.ok(
        metrics.w >= 640 && metrics.h >= 360,
        `场景图分辨率过低: ${expectedFile} (${metrics.w}x${metrics.h})`,
      );
      assert.ok(
        Math.abs(metrics.w / metrics.h - 16 / 9) < 0.05,
        `期望 16:9 场景图: ${expectedFile} (${metrics.w}x${metrics.h})`,
      );
      verifiedScenes.add(expectedFile);
    }

    async function clickHotspot(spotId) {
      await ensureScene();
      await page.getByTestId(`iso-scene-pin-${spotId}`).click();
    }

    async function travelPin(locId, floorId) {
      await ensureMap();
      if (floorId) {
        await page.getByTestId(`map-floor-tab-${floorId}`).click();
      }
      await page.getByTestId(`iso-pin-${locId}`).click();
    }

    async function travelCrossFloor(roadId, floorId) {
      await ensureMap();
      if (floorId) {
        await page.getByTestId(`map-floor-tab-${floorId}`).click();
      }
      await page.getByTestId(`iso-cross-floor-${roadId}`).click();
      await page.getByTestId('iso-scene-stage').waitFor({ state: 'visible' });
    }

    async function solveCode(spotId, code) {
      await clickHotspot(spotId);
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible' });
      await page.getByTestId('puzzle-code-input').fill(code);
      await page.getByTestId('puzzle-submit').click();
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'hidden' });
    }

    async function solveSafe(spotId, nums) {
      await clickHotspot(spotId);
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible' });
      for (let i = 0; i < 3; i++) {
        await page.getByTestId(`puzzle-safe-${i}`).fill(String(nums[i]));
      }
      await page.getByTestId('puzzle-submit').click();
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'hidden' });
    }

    async function solveKeypad(spotId, digits, disabledKeys = []) {
      await clickHotspot(spotId);
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible' });
      for (const dk of disabledKeys) {
        assert.equal(
          await page.getByTestId(`puzzle-key-${dk}`).isDisabled(),
          true,
          `按键 ${dk} 应显示损坏禁用`,
        );
      }
      for (const ch of digits) {
        await page.getByTestId(`puzzle-key-${ch}`).click();
      }
      await page.getByTestId('puzzle-submit').click();
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'hidden' });
    }

    async function solveSymbols(spotId, symbols) {
      await clickHotspot(spotId);
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible' });
      for (let i = 0; i < 3; i++) {
        await page.getByTestId(`puzzle-select-${i}`).selectOption(symbols[i]);
      }
      await page.getByTestId('puzzle-submit').click();
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'hidden' });
    }

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByTestId('title-screen').waitFor({ state: 'visible' });
    await page.getByTestId('btn-start-game').click();
    await page.getByTestId('iso-world-stage').waitFor({ state: 'visible' });

    // 验证状态栏 HUD 初始为 FINE 100% 及大厅默认场景图
    await page.getByTestId('status-resource-hud').waitFor({ state: 'visible' });
    assert.match(await page.getByTestId('status-hp-label').innerText(), /FINE[\s\S]*100%/);
    await assertSceneLoaded('scene_main_hall_1f.jpg');

    // 验证三层楼层切换标签页存在并可切换
    await ensureMap();
    await page.getByTestId('map-floor-tab-rpd_2f').click();
    await page.getByTestId('map-floor-tab-rpd_3f').click();
    await page.getByTestId('map-floor-tab-rpd_1f').click();
    assert.equal(await page.getByTestId('iso-pin-main_hall_1f').getAttribute('data-status'), 'incomplete');

    // === 里程碑 1：大厅与东翼 ===
    await clickHotspot('p_spot_laptop');
    assert.match(await page.getByTestId('ruina-speaker-name').innerText(), /里昂/);
    assert.equal(await page.getByTestId('ruina-speaker-card').getAttribute('data-speaker-mood'), 'alert');
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="ruina-speaker-portrait"]');
        return Boolean(el && el.src.endsWith('portrait_leon_alert.svg') && el.complete && el.naturalWidth > 0);
      },
      null,
      { timeout: 5000 },
    );
    await clickHotspot('p_spot_hall_east');
    await travelPin('east_corridor_1f', 'rpd_1f');
    await assertSceneLoaded('scene_east_corridor_1f.jpg');

    await clickHotspot('p_spot_east_cabinet');
    await clickHotspot('p_spot_east_to_watchman');
    await travelPin('watchmans_room', 'rpd_1f');
    await assertSceneLoaded('scene_watchmans_room.jpg');

    // 抢下《警官笔记本》并选择硬扛 (-30 HP -> 70% FINE)
    await clickHotspot('p_spot_elliot');
    await page.getByTestId('narrative-choice-1').click();
    await page.getByTestId('ruina-file-banner').waitFor({ state: 'visible' });

    // 快捷键 F 打开档案册，校验 SVG 简图与翻页
    await page.keyboard.press('f');
    await page.getByTestId('files-modal').waitFor({ state: 'visible' });
    await page.getByTestId('file-item-file_officer_notebook').waitFor({ state: 'visible' });
    const diagramOk = await page
      .getByTestId('files-diagram-img')
      .evaluate((el) => el.complete && el.naturalWidth > 0);
    assert.equal(diagramOk, true, '档案简图必须正确加载');
    await page.getByTestId('files-next-page').click();
    await page.getByTestId('files-close-btn').click();

    // 验证警卫室变为已清空（蓝色 cleared），而中央大厅仍未清空（红色 incomplete）
    await ensureMap();
    assert.equal(await page.getByTestId('iso-pin-watchmans_room').getAttribute('data-status'), 'cleared');
    assert.equal(await page.getByTestId('iso-pin-main_hall_1f').getAttribute('data-status'), 'incomplete');

    // 东侧办公室拿急救喷雾
    await travelPin('east_corridor_1f');
    await clickHotspot('p_spot_east_to_office');
    await travelPin('east_office_1f');
    await assertSceneLoaded('scene_east_office_1f.jpg');
    await clickHotspot('p_spot_east_spray');

    // 回大厅向马文领战斗小刀（耐久 3）
    await travelPin('east_corridor_1f');
    await travelPin('main_hall_1f');
    await clickHotspot('p_spot_marvin');
    assert.match(await page.getByTestId('status-knife-uses').innerText(), /3/);

    // 去防火梯取断线钳
    await travelPin('east_corridor_1f');
    await travelPin('east_office_1f');
    await clickHotspot('p_spot_east_to_fire');
    await travelPin('east_fire_escape');
    await assertSceneLoaded('scene_east_fire_escape.jpg');
    await clickHotspot('p_spot_bolt_cutters');

    // 返回大厅切开西侧电箱进入接待处
    await travelPin('east_office_1f');
    await travelPin('east_corridor_1f');
    await travelPin('main_hall_1f');
    await clickHotspot('p_spot_hall_west');
    await travelPin('reception_1f');
    await assertSceneLoaded('scene_reception_1f.jpg');

    // === 里程碑 2：西翼 1F 密室群 ===
    await clickHotspot('p_spot_rec_note');
    await clickHotspot('p_spot_rec_to_ops');
    await travelPin('operations_room');
    await assertSceneLoaded('scene_operations_room.jpg');

    await clickHotspot('p_spot_ops_memo');
    await clickHotspot('p_spot_ops_gadget');
    await clickHotspot('p_spot_ops_shortcut');
    await travelPin('west_hallway_1f');
    await assertSceneLoaded('scene_west_hallway_1f.jpg');

    // 走廊伏击选择硬冲 (-35 HP -> 70 - 35 = 35% CAUTION!)
    await clickHotspot('p_spot_west_ambush');
    await page.getByTestId('narrative-choice-1').click();
    assert.match(await page.getByTestId('status-hp-label').innerText(), /CAUTION[\s\S]*35%/);

    // 快捷键 I 打开证物箱使用急救喷雾（35 + 55 = 90% FINE，使用后抽屉自动关闭）
    await page.keyboard.press('i');
    await page.getByTestId('field-inventory-drawer').waitFor({ state: 'visible' });
    await page.getByTestId('inv-item-first_aid_spray').click();
    await page.getByTestId('inv-use-btn').click();
    await page.getByTestId('field-inventory-drawer').waitFor({ state: 'hidden' });
    assert.match(await page.getByTestId('status-hp-label').innerText(), /FINE[\s\S]*90%/);

    // 快捷键 J 打开任务日志、L 打开对话回顾并搜索
    await page.keyboard.press('j');
    await page.getByTestId('quest-log-modal').waitFor({ state: 'visible' });
    await page.getByTestId('quest-log-close').click();

    await page.keyboard.press('l');
    await page.getByTestId('backlog-modal').waitFor({ state: 'visible' });
    await page.getByTestId('backlog-search').fill('艾略特');
    assert.match(await page.getByTestId('backlog-modal').innerText(), /艾略特/);
    await page.getByTestId('backlog-close').click();

    // 西侧办公室三把锁（NED 含机关特写图 / MRG 无特写图 / 9|15|7）
    await clickHotspot('p_spot_wh_to_office');
    await travelPin('west_office');
    await assertSceneLoaded('scene_west_office.jpg');

    await clickHotspot('p_spot_desk_left');
    await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible' });
    await page.getByTestId('puzzle-closeup-frame').waitFor({ state: 'visible' });
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="puzzle-closeup-img"]');
        return Boolean(el && el.src.endsWith('desk_left.svg') && el.complete && el.naturalWidth > 0);
      },
      null,
      { timeout: 5000 },
    );
    assert.match(await page.getByTestId('puzzle-closeup-caption').innerText(), /铜锁/);
    await page.getByTestId('puzzle-code-input').fill('NED');
    await page.getByTestId('puzzle-submit').click();
    await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'hidden' });

    await clickHotspot('p_spot_desk_right');
    await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('puzzle-closeup-frame').count(), 0, '未配置 image 的机关不应渲染特写图容器');
    await page.getByTestId('puzzle-code-input').fill('MRG');
    await page.getByTestId('puzzle-submit').click();
    await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'hidden' });

    await solveSafe('p_spot_west_safe', [9, 15, 7]);

    // 保管室按键终端（验证 2/3 禁用并输入 106）
    await travelPin('west_hallway_1f');
    await clickHotspot('p_spot_wh_to_sdr');
    await travelPin('safety_deposit_room');
    await assertSceneLoaded('scene_safety_deposit_room.jpg');
    await clickHotspot('p_spot_sdr_note');
    await solveKeypad('p_spot_sdr_keypad', '106', ['2', '3']);

    // 暗房休息并经跨层楼梯进入 2F
    await travelPin('west_hallway_1f');
    await clickHotspot('p_spot_wh_to_dark');
    await travelPin('dark_room_1f');
    await assertSceneLoaded('scene_dark_room_1f.jpg');
    await clickHotspot('p_spot_dark_rest');
    await clickHotspot('p_spot_dark_stairs_2f');
    await travelCrossFloor('road_dark_1f_shower_2f', 'rpd_1f');
    await assertSceneLoaded('scene_shower_room_2f.jpg');

    // === 里程碑 3：2F & 3F 立体回环与三徽章 ===
    await solveCode('p_spot_shower_locker', 'CAP');
    await clickHotspot('p_spot_shower_to_stars');
    await travelPin('stars_office_2f', 'rpd_2f');
    await assertSceneLoaded('scene_stars_office_2f.jpg');
    await clickHotspot('p_spot_stars_battery');
    await clickHotspot('p_spot_stars_memo');

    // 证物箱组合电子装置 + 9V 电池 -> C4 引爆器（组合后抽屉自动关闭，侧栏图标出现）
    await page.keyboard.press('i');
    await page.getByTestId('field-inventory-drawer').waitFor({ state: 'visible' });
    await page.getByTestId('inv-item-electronic_gadget').click();
    await page.getByTestId('inv-combine-btn').click();
    await page.getByTestId('inv-item-battery_9v').click();
    await page.getByTestId('field-inventory-drawer').waitFor({ state: 'hidden' });
    await page.getByTestId('ruina-inv-icon-c4_detonator').waitFor({ state: 'visible' });

    // 2F 休息室独角兽雕像
    await travelPin('shower_room_2f', 'rpd_2f');
    await clickHotspot('p_spot_shower_to_lounge');
    await travelPin('lounge_2f', 'rpd_2f');
    await assertSceneLoaded('scene_lounge_2f.jpg');
    await solveSymbols('p_spot_unicorn_statue', ['双鱼', '蝎子', '水瓶']);

    // 上 3F 西侧走廊 -> DCM -> 3F 储藏室
    await travelPin('shower_room_2f', 'rpd_2f');
    await clickHotspot('p_spot_shower_to_3f');
    await travelCrossFloor('road_shower_2f_stairs_3f', 'rpd_2f');
    await assertSceneLoaded('scene_west_stairs_3f.jpg');
    await solveCode('p_spot_3f_locker', 'DCM');
    await clickHotspot('p_spot_3f_to_storage');
    await travelPin('west_storage_3f', 'rpd_3f');
    await assertSceneLoaded('scene_west_storage_3f.jpg');
    await clickHotspot('p_spot_spade_key');
    await clickHotspot('p_spot_c4_barricade');
    await travelPin('maiden_chamber_3f', 'rpd_3f');
    await assertSceneLoaded('scene_maiden_chamber_3f.jpg');

    // 少女雕像（少女/弓箭/毒蛇）并用战斗小刀脱身（3 -> 2）
    await solveSymbols('p_spot_maiden_statue', ['少女', '弓箭', '毒蛇']);
    await page.getByTestId('narrative-choice-0').click();
    assert.match(await page.getByTestId('status-knife-uses').innerText(), /2/);

    // 踢落木梯直降 2F 图书室（顺带验证 C4 爆破后储藏室变体图）
    await travelPin('west_storage_3f', 'rpd_3f');
    await assertSceneLoaded('scene_west_storage_3f_blasted.jpg');
    await clickHotspot('p_spot_ladder_drop');
    await travelCrossFloor('road_storage_3f_drop_library_2f', 'rpd_3f');
    await assertSceneLoaded('scene_library_2f.jpg');

    // 图书室黑桃门 #1 -> 大厅 2F -> 狮子雕像 -> 候客室黑桃门 #2 -> 保险柜 6/2/11
    await clickHotspot('p_spot_lib_spade');
    await travelPin('main_hall_2f', 'rpd_2f');
    await assertSceneLoaded('scene_main_hall_2f.jpg');
    await solveSymbols('p_spot_lion_statue', ['狮子', '枝叶', '飞鸟']);
    await clickHotspot('p_spot_mh2_to_wait');
    await travelPin('waiting_room_2f', 'rpd_2f');
    await assertSceneLoaded('scene_waiting_room_2f.jpg');
    await solveSafe('p_spot_wait_safe', [6, 2, 11]);

    // 回 1F 西办公室开黑桃门 #3 后丢弃已用尽的黑桃钥匙
    await travelPin('main_hall_2f', 'rpd_2f');
    await travelCrossFloor('road_hall_1f_2f', 'rpd_2f');
    await travelPin('reception_1f', 'rpd_1f');
    await travelPin('west_hallway_1f', 'rpd_1f');
    await travelPin('west_office', 'rpd_1f');
    await clickHotspot('p_spot_spade_west_office');
    await travelPin('main_hall_1f', 'rpd_1f');

    await page.keyboard.press('i');
    await page.getByTestId('inv-exhausted-spade_key').waitFor({ state: 'visible' });
    await page.getByTestId('inv-item-spade_key').click();
    await page.getByTestId('inv-discard-btn').click();
    await page.getByTestId('inv-item-spade_key').waitFor({ state: 'hidden' });
    await page.getByTestId('inv-close-btn').click();

    // 嵌入三枚徽章开启女神像秘道（校验变体场景图）
    await clickHotspot('p_spot_goddess');
    await assertSceneLoaded('scene_main_hall_1f_open.jpg');
    assert.equal(verifiedScenes.size, 22, `应验证全部 22 张场景图，实际 ${verifiedScenes.size}`);

    const finalState = await page.evaluate(() => window.__ruinalikeLite?.getState?.() ?? null);
    if (finalState) {
      assert.equal(finalState.currentLocation, 'main_hall_1f');
      assert.equal(finalState.flags.event.secret_opened, true);
      assert.equal(finalState.quests.rpd_p_three_medallions.completed, true);
      assert.equal(finalState.unlockedFiles.length, 5);
    }

    await ensureMap();
    assert.equal(await page.getByTestId('iso-pin-main_hall_1f').getAttribute('data-status'), 'cleared');

    // 手动存档至 slot-1 并在新页面读档（验证 v2 存档跨页面恢复）
    await page.getByTestId('btn-open-save').click();
    await page.getByTestId('save-slot-slot-1').click();
    await page.getByTestId('save-modal-close').click();

    const reloadedPage = await context.newPage();
    reloadedPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    reloadedPage.on('pageerror', (err) => pageErrors.push(err.message));
    await reloadedPage.goto(baseUrl, { waitUntil: 'networkidle' });
    await reloadedPage.getByTestId('btn-open-load').click();
    await reloadedPage.getByTestId('load-slot-slot-1').click();
    await reloadedPage.getByTestId('iso-world-stage').waitFor({ state: 'visible' });

    const loadedRaw = await reloadedPage.evaluate(() =>
      window.localStorage.getItem('ruinalike-lite:rpd_prologue:saves:v2:slot-1'),
    );
    const loadedSave = JSON.parse(loadedRaw ?? '{}');
    assert.equal(loadedSave.schemaVersion, 2);
    assert.equal(loadedSave.data?.currentLocation, 'main_hall_1f');
    assert.equal(loadedSave.data?.unlockedFiles?.length, 5);
    assert.equal(loadedSave.data?.flags?.event?.secret_opened, true);

    // 900x600 紧凑窗口布局无溢出、无重叠断言
    await page.setViewportSize({ width: 900, height: 600 });
    await page.waitForTimeout(150);
    const layoutMetrics = await page.evaluate(() => {
      const hud = document.querySelector('[data-testid="ruina-hud"]')?.getBoundingClientRect();
      const stage = document.querySelector('[data-testid="iso-world-stage"]')?.getBoundingClientRect();
      return {
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        stageRight: stage?.right ?? 0,
        hudLeft: hud?.left ?? 0,
      };
    });
    assert.equal(layoutMetrics.scrollW <= layoutMetrics.innerW + 2, true, '900x600 不应产生水平溢出');
    assert.equal(layoutMetrics.hudLeft >= layoutMetrics.stageRight - 2, true, '地图舞台与右侧栏不应重叠');

    // 验证标准动效模式（reducedMotion: 'no-preference'）下 Ken Burns 与打字机快进正常
    const motionCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: 'no-preference',
    });
    try {
      const motionPage = await motionCtx.newPage();
      motionPage.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      motionPage.on('pageerror', (err) => pageErrors.push(err.message));

      await motionPage.goto(baseUrl, { waitUntil: 'networkidle' });
      await motionPage.getByTestId('btn-start-game').click();
      await motionPage.getByTestId('iso-scene-bg-img').waitFor({ state: 'visible' });

      const motionInfo = await motionPage.evaluate(() => {
        const img = document.querySelector('[data-testid="iso-scene-bg-img"]');
        return {
          motion: img?.getAttribute('data-motion') ?? '',
          animationName: img ? window.getComputedStyle(img).animationName : '',
        };
      });
      assert.equal(motionInfo.motion, 'zoom');
      assert.match(motionInfo.animationName, /sceneKenBurnsZoom/);

      const skipBtn = motionPage.getByTestId('hud-typewriter-skip');
      if (await skipBtn.isVisible().catch(() => false)) {
        await skipBtn.click();
        await skipBtn.waitFor({ state: 'hidden' });
      }
      await motionPage.waitForFunction(
        () => {
          const text = document.querySelector('[data-testid="ruina-disco-log-slot"]')?.textContent ?? '';
          return text.includes('警局彻底失控了');
        },
        null,
        { timeout: 3000 },
      );
    } finally {
      await motionCtx.close().catch(() => {});
    }

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedRequests, [], `Failed HTTP requests: ${failedRequests.join('; ')}`);

    console.log(
      `PASS rpd-prologue (${PRODUCTION_BUILD ? 'production' : 'dev'}): 3 floors / 20 rooms / ${verifiedScenes.size} scenes / 4 lock modes / files & v2 save / 900x600 clean`,
    );
  } finally {
    await browser.close().catch(() => {});
    if (IS_WIN && server.pid) {
      spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      server.kill('SIGKILL');
    }
    if (serverLogs.includes('ERR!')) {
      console.error(serverLogs);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
