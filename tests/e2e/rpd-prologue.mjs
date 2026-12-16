import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const IS_WIN = process.platform === 'win32';
const PRODUCTION_BUILD = process.argv.includes('--production');
const CAPTURE_REPORT = process.argv.includes('--capture-report');
const REPORT_DIR = path.join(ROOT, 'docs', 'verification-report-assets', 'prologue-mvp');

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

    async function captureShot(filename) {
      if (!CAPTURE_REPORT) return;
      fs.mkdirSync(REPORT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(REPORT_DIR, filename) });
    }

    async function confirmAcquireModal(expectedKind, expectedId, { inspect = false, shot = '' } = {}) {
      const modal = page.getByTestId('acquire-modal');
      await modal.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await modal.getAttribute('data-acquire-kind'), expectedKind);
      assert.equal(await modal.getAttribute('data-acquire-id'), expectedId);
      const preview = page.getByTestId('acquire-preview-img');
      if ((await preview.count()) > 0) {
        await page.waitForFunction(
          () => {
            const el = document.querySelector('[data-testid="acquire-preview-img"]');
            return Boolean(el && el.complete && el.naturalWidth > 0);
          },
          null,
          { timeout: 5000 },
        );
      }
      if (shot) {
        await captureShot(shot);
      }
      if (inspect) {
        await page.getByTestId('acquire-inspect-btn').click();
      } else {
        await page.getByTestId('acquire-confirm-btn').click();
      }
      await modal.waitFor({ state: 'hidden', timeout: 5000 });
    }

    async function assertWebpIconLoaded(itemId) {
      const selector = `[data-testid="ruina-inv-icon-${itemId}"] img`;
      await page.waitForFunction(
        (sel) => {
          const el = document.querySelector(sel);
          return Boolean(el && el.src.endsWith('.webp') && el.complete && el.naturalWidth === 256);
        },
        selector,
        { timeout: 5000 },
      );
    }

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

    async function closeSceneCloseupIfAny() {
      const overlay = page.getByTestId('scene-closeup-overlay');
      if ((await overlay.count()) > 0 && (await overlay.isVisible().catch(() => false))) {
        await page.getByTestId('scene-closeup-close').click();
        await overlay.waitFor({ state: 'hidden', timeout: 5000 });
      }
    }

    async function advanceBeat(preferCloseup = true) {
      const closeupBtn = page.getByTestId('closeup-beat-continue');
      const sideBtn = page.getByTestId('narrative-beat-continue');
      if (preferCloseup && (await closeupBtn.isVisible().catch(() => false))) {
        await closeupBtn.click();
        return;
      }
      if (await sideBtn.isVisible().catch(() => false)) {
        await sideBtn.click();
        return;
      }
      await closeupBtn.waitFor({ state: 'visible', timeout: 5000 });
      await closeupBtn.click();
    }

    async function assertSceneCloseup(expectedFile, expectedCaption) {
      const overlay = page.getByTestId('scene-closeup-overlay');
      await overlay.waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForFunction(
        (file) => {
          const el = document.querySelector('[data-testid="scene-closeup-img"]');
          return Boolean(
            el &&
              el.src.endsWith(file) &&
              el.complete &&
              el.naturalWidth === 960 &&
              el.naturalHeight === 540,
          );
        },
        expectedFile,
        { timeout: 5000 },
      );
      const caption = await page.getByTestId('scene-closeup-caption').innerText();
      assert.ok(caption.includes(expectedCaption), `特写字幕应包含「${expectedCaption}」，实际「${caption}」`);
      await captureShot(`closeup-${expectedFile.split('/').pop().replace('.jpg', '.png')}`);
    }

    async function assertPuzzleCloseup(expectedFile) {
      await page.getByTestId('puzzle-closeup-frame').waitFor({ state: 'visible' });
      await page.waitForFunction(
        (file) => {
          const el = document.querySelector('[data-testid="puzzle-closeup-img"]');
          return Boolean(
            el &&
              el.src.endsWith(file) &&
              el.complete &&
              el.naturalWidth === 960 &&
              el.naturalHeight === 540,
          );
        },
        expectedFile,
        { timeout: 5000 },
      );
    }

    async function travelPin(locId) {
      await ensureMap();
      await page.getByTestId(`iso-pin-${locId}`).click();
    }

    async function solveSafe(spotId, nums) {
      await clickHotspot(spotId);
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible' });
      await assertPuzzleCloseup('puzzles/west_safe.jpg');
      for (let i = 0; i < 3; i++) {
        await page.getByTestId(`puzzle-safe-${i}`).fill(String(nums[i]));
      }
      await page.getByTestId('puzzle-submit').click();
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'hidden' });
    }

    async function solveKeypad(spotId, digits, disabledKeys = [], choiceIndex = null) {
      await clickHotspot(spotId);
      if (choiceIndex !== null) {
        const choiceBtn = page.getByTestId(`narrative-choice-${choiceIndex}`);
        await choiceBtn.waitFor({ state: 'visible' });
        await choiceBtn.click();
      }
      await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible' });
      await assertPuzzleCloseup('puzzles/sdr_keypad.jpg');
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

    async function assertAtmosphere(expected) {
      await ensureScene();
      const actual = await page.getByTestId('iso-scene-canvas-frame').getAttribute('data-atmosphere');
      assert.equal(actual, expected, `期望房间视觉氛围 ${expected}，实际 ${actual}`);
    }

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByTestId('title-screen').waitFor({ state: 'visible' });

    // 验证标题页偏好设置弹窗可打开并关闭
    await page.getByTestId('btn-open-settings-title').click();
    await page.getByTestId('settings-modal').waitFor({ state: 'visible' });
    await captureShot('01-title-settings.png');
    await page.getByTestId('settings-close-btn').click();
    await page.getByTestId('settings-modal').waitFor({ state: 'hidden' });

    await page.getByTestId('btn-start-game').click();
    await page.getByTestId('iso-world-stage').waitFor({ state: 'visible' });

    // 验证新官方 R.P.D. 1F 蓝图底图（1180×826）成功加载并截取未拾取地图前的迷雾状态
    await ensureMap();
    await page.waitForFunction(
      () => {
        const bg = document.querySelector('.iso-map-bg');
        return Boolean(
          bg &&
            bg.src.endsWith('map_rpd_1f.png') &&
            bg.complete &&
            bg.naturalWidth === 1180 &&
            bg.naturalHeight === 826,
        );
      },
      null,
      { timeout: 5000 },
    );
    await captureShot('02-map-before-blueprint.png');
    await ensureScene();

    // 验证状态栏 HUD 初始为 FINE 100% 且无小刀防身条，以及大厅雨夜空寂开场（马文尚未出现）
    await page.getByTestId('status-resource-hud').waitFor({ state: 'visible' });
    assert.match(await page.getByTestId('status-hp-label').innerText(), /FINE[\s\S]*100%/);
    assert.equal(await page.getByTestId('status-knife-uses').count(), 0, '无战斗设计不应显示小刀防身耐久条');
    await assertSceneLoaded('scene_main_hall_1f.jpg');
    await assertAtmosphere('rain');
    assert.equal(await page.getByTestId('iso-scene-pin-p_spot_marvin').count(), 0, '开场空寂大厅马文不应在场');
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /整个中央大厅空无一人/);

    // 验证大厅前台打字机可触发 # openSave 真实弹出存档弹窗（带特写展示）
    await clickHotspot('p_spot_hall_typewriter');
    await assertSceneCloseup('closeups/hall_itembox.jpg', '机械打字机');
    await page.getByTestId('narrative-choice-0').waitFor({ state: 'visible' });
    await page.getByTestId('narrative-choice-0').click();
    await page.getByTestId('save-slot-slot-1').waitFor({ state: 'visible' });
    await captureShot('02b-typewriter-save-modal.png');
    await page.getByTestId('save-modal-close').click();
    await page.getByTestId('save-slot-slot-1').waitFor({ state: 'hidden' });
    await closeSceneCloseupIfAny();

    // 验证前台道具箱旁《大厅前台值班交接单》氛围档案收录
    await clickHotspot('p_spot_hall_itembox');
    await assertSceneCloseup('closeups/hall_itembox.jpg', '道具箱与值班档案');
    await closeSceneCloseupIfAny();
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /大厅前台值班交接单/);

    // 验证 ambient 热点视觉属性与女神像底座互动特写层
    assert.equal(
      await page.getByTestId('iso-scene-pin-p_spot_goddess').getAttribute('data-kind'),
      'ambient',
    );
    await clickHotspot('p_spot_goddess');
    await assertSceneCloseup('closeups/goddess_base.jpg', '女神像石质底座');
    await closeSceneCloseupIfAny();

    // === 阶段 1：中央大厅与 1F 东翼（含记者室/洗手间过渡房间） ===
    await clickHotspot('p_spot_laptop');
    await assertSceneCloseup('closeups/laptop_cctv.jpg', '前台监控雪花屏');
    await closeSceneCloseupIfAny();
    assert.match(await page.getByTestId('ruina-speaker-name').innerText(), /克莱尔/);
    assert.equal(await page.getByTestId('ruina-speaker-card').getAttribute('data-speaker-mood'), 'alert');
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="ruina-speaker-portrait"]');
        return Boolean(
          el &&
            el.src.endsWith('portraits/claire_alert.webp') &&
            el.complete &&
            el.naturalWidth === 256,
        );
      },
      null,
      { timeout: 5000 },
    );

    await clickHotspot('p_spot_hall_east');
    await travelPin('east_corridor_1f');
    await assertSceneLoaded('scene_east_corridor_1f.jpg');
    await assertAtmosphere('dark');

    // 记者室：纯氛围过渡房间（flicker 氛围 + 不点任何 ambient 热点即应自动变蓝 cleared）
    await clickHotspot('p_spot_east_to_press');
    await travelPin('press_room_1f');
    await assertSceneLoaded('scene_press_room_1f.jpg');
    await assertAtmosphere('flicker');
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /三脚架/);
    await ensureMap();
    assert.equal(await page.getByTestId('iso-pin-press_room_1f').getAttribute('data-status'), 'cleared');
    await clickHotspot('p_spot_press_podium');
    await assertSceneCloseup('closeups/press_podium.jpg', '记者招待台');
    await closeSceneCloseupIfAny();

    // 回东侧走廊 -> 挪开倒柜 -> 洗手间拿急救喷雾（ToastStack 悬停暂停 + 点击跳转证物箱）-> 警卫室救人
    await travelPin('east_corridor_1f');
    await clickHotspot('p_spot_east_cabinet');
    await closeSceneCloseupIfAny();
    await assertSceneLoaded('scene_east_corridor_1f_cleared.jpg');
    await travelPin('restroom_1f');
    await assertSceneLoaded('scene_restroom_1f.jpg');
    await clickHotspot('p_spot_restroom_spray');

    const sprayToast = page.locator('[data-testid="ruina-item-banner"][data-toast-id="first_aid_spray"]');
    await sprayToast.waitFor({ state: 'visible' });
    await sprayToast.hover();
    assert.equal(await sprayToast.getAttribute('data-paused'), 'true', '悬停补给 Toast 应暂停倒计时');
    await captureShot('04-toast-supply.png');
    await sprayToast.click();
    await page.getByTestId('field-inventory-drawer').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('hud-unread-items-count').count(), 0, '查看后未读道具红点应清零');
    await page.getByTestId('inv-close-btn').click();
    await page.getByTestId('field-inventory-drawer').waitFor({ state: 'hidden' });
    await closeSceneCloseupIfAny();

    await travelPin('east_corridor_1f');
    await travelPin('watchmans_room');
    await assertSceneLoaded('scene_watchmans_room.jpg');
    await clickHotspot('p_spot_watchman_radio');
    await clickHotspot('p_spot_elliot');
    await assertSceneCloseup('closeups/elliot_shutter.jpg', '求救手腕');
    await page.getByTestId('narrative-choice-0').waitFor({ state: 'visible' });
    await page.getByTestId('narrative-choice-0').click();

    // 关键档案改为 AcquireModal 确认，直接点击“立即阅读”打开档案册校验 SVG 简图与翻页
    await confirmAcquireModal('file', 'file_officer_notebook', {
      inspect: true,
      shot: '02-acquire-file-modal.png',
    });
    await page.getByTestId('files-modal').waitFor({ state: 'visible' });
    await page.getByTestId('file-item-file_officer_notebook').waitFor({ state: 'visible' });
    const diagramOk = await page
      .getByTestId('files-diagram-img')
      .evaluate((el) => el.complete && el.naturalWidth > 0);
    assert.equal(diagramOk, true, '档案简图必须正确加载');
    await page.getByTestId('files-next-page').click();
    await page.getByTestId('files-close-btn').click();
    await assertSceneCloseup('closeups/elliot_notebook_pages.jpg', '手绘三徽章通道图');
    await advanceBeat();
    await assertSceneCloseup('closeups/elliot_shutter_closed.jpg', '防火门重重砸落');
    await closeSceneCloseupIfAny();
    await assertSceneLoaded('scene_watchmans_room_closed.jpg');

    // 返程进入东侧走廊触发 2 拍惊魂脱险与玩家抉择（0 掉血）
    await travelPin('east_corridor_1f');
    await assertSceneCloseup('closeups/east_corridor_ambush.jpg', '丧尸身影');
    await advanceBeat();
    await assertSceneCloseup('closeups/east_corridor_return.jpg', '照明频闪空隙');
    await page.getByTestId('narrative-choice-0').waitFor({ state: 'visible' });
    await page.getByTestId('narrative-choice-0').click();
    await closeSceneCloseupIfAny();
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /日光灯骤然灭掉半排/);
    assert.match(await page.getByTestId('status-hp-label').innerText(), /FINE[\s\S]*100%/);

    // 回到中央大厅触发马文 2 拍救场演出，对话分支追问并领取战斗小刀（AcquireModal + 256x256 WebP）
    await travelPin('main_hall_1f');
    await assertSceneCloseup('closeups/marvin_crawl_danger.jpg', '丧尸扑咬千钧一发');
    await advanceBeat();
    await assertSceneCloseup('closeups/marvin_rescue_shutter.jpg', '砸落铁闸');
    await closeSceneCloseupIfAny();
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /铁闸卷帘门轰然砸落/);
    await clickHotspot('p_spot_marvin');
    await assertSceneCloseup('closeups/marvin_talking.jpg', '望向克莱尔');
    await page.getByTestId('narrative-choice-1').waitFor({ state: 'visible' });
    await page.getByTestId('narrative-choice-1').click();
    await page.getByTestId('narrative-choice-0').waitFor({ state: 'visible' });
    await page.getByTestId('narrative-choice-0').click();
    await confirmAcquireModal('item', 'combat_knife', { shot: '03-acquire-item-modal.png' });
    await assertSceneCloseup('closeups/combat_knife_inspect.jpg', '制式战斗小刀');
    await advanceBeat();
    await assertSceneCloseup('closeups/marvin_talking.jpg', '马文神色凝重');
    await closeSceneCloseupIfAny();
    await assertWebpIconLoaded('combat_knife');
    assert.equal(await page.getByTestId('status-knife-uses').count(), 0);

    // === 阶段 2：1F 西翼南段与作战室 ===
    await clickHotspot('p_spot_hall_west');
    await page.getByTestId('narrative-choice-0').waitFor({ state: 'visible' });
    await page.getByTestId('narrative-choice-0').click();
    await travelPin('reception_1f');
    await assertSceneCloseup('closeups/rec_hanging_corpse.jpg', '闪电劈过');
    await advanceBeat();
    await assertSceneCloseup('closeups/south_window_zombie.jpg', '冰冷玻璃外');
    await closeSceneCloseupIfAny();
    await assertSceneLoaded('scene_reception_1f.jpg');
    await assertAtmosphere('rain');
    // 验证接待处 onEnter 吊尸闪电惊吓自动入日志
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /紧贴着一道苍白腐烂的轮廓/);
    await clickHotspot('p_spot_rec_herb');
    await page.locator('[data-testid="ruina-item-banner"][data-toast-id="green_herb"]').waitFor({ state: 'visible' });
    await assertWebpIconLoaded('green_herb');
    await clickHotspot('p_spot_rec_visitor_book');
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /接待室访客登记簿/);

    await clickHotspot('p_spot_rec_to_south');
    await travelPin('west_hallway_south');
    await assertSceneLoaded('scene_west_hallway_south_1f.jpg');
    await clickHotspot('p_spot_south_boards');
    await confirmAcquireModal('item', 'wooden_boards');
    await closeSceneCloseupIfAny();
    await clickHotspot('p_spot_south_to_ops');

    await travelPin('operations_room');
    await assertSceneLoaded('scene_operations_room.jpg');
    await clickHotspot('p_spot_ops_map');
    await confirmAcquireModal('file', 'file_rpd_1f_map');
    await closeSceneCloseupIfAny();
    await clickHotspot('p_spot_ops_memo');
    await confirmAcquireModal('file', 'file_ops_memo');
    await closeSceneCloseupIfAny();
    await clickHotspot('p_spot_ops_radio');
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /作战室紧急撤离通告/);
    await clickHotspot('p_spot_ops_shortcut');
    await assertSceneCloseup('closeups/ops_window_crate.jpg', '垫脚木箱');
    await advanceBeat();
    await closeSceneCloseupIfAny();

    // === 阶段 3：1F 西翼北段（蓝图迷雾显露 + 黑桃锁标 + 木板封窗 + 双草药 + 双柜 + 暗房安全屋） ===
    await travelPin('west_hallway_north');
    await ensureMap();
    await captureShot('03-map-after-blueprint.png');
    await assertSceneLoaded('scene_west_hallway_1f.jpg');
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /三道深可见砖的骇人爪痕/);
    await clickHotspot('p_spot_wh_claw_marks');
    await assertSceneCloseup('closeups/claw_marks.jpg', '非人利爪抓痕');
    await closeSceneCloseupIfAny();

    // 用封窗木板钉死北段破窗（0 伤害、场景切换 boarded 差分图）
    await clickHotspot('p_spot_west_ambush');
    await page.getByTestId('narrative-choice-0').click();
    await assertSceneCloseup('closeups/wh_boarded_window.jpg', '钉封住');
    await closeSceneCloseupIfAny();
    assert.match(await page.getByTestId('status-hp-label').innerText(), /FINE[\s\S]*100%/);
    await assertSceneLoaded('scene_west_hallway_1f_boarded.jpg');
    await clickHotspot('p_spot_wh_shells');
    await assertSceneCloseup('closeups/wh_shells_floor.jpg', '空弹壳');
    await closeSceneCloseupIfAny();

    // 西侧办公室：验证黑桃锁标可见、指南 + 工位铭牌 2 拍 + 欢迎卡 + NED + MRG（得红草） + 9|15|7（得腰包）
    await clickHotspot('p_spot_wh_to_office');
    await travelPin('west_office');
    await assertSceneLoaded('scene_west_office.jpg');
    await ensureMap();
    const spadeBadge = page.getByTestId('iso-lock-badge-road_hall_west_office_spade');
    await spadeBadge.waitFor({ state: 'visible' });
    assert.match(await spadeBadge.innerText(), /♠\s*黑桃钥匙门/);
    await captureShot('03b-map-spade-lock.png');

    await clickHotspot('p_spot_rookie_guide');
    await confirmAcquireModal('file', 'file_rookie_guide');
    await closeSceneCloseupIfAny();
    await clickHotspot('p_spot_wo_nameplates');
    await assertSceneCloseup('closeups/wo_nameplates_left.jpg', 'Neil Carlsen');
    await advanceBeat();
    await assertSceneCloseup('closeups/wo_nameplates_right.jpg', 'Marvin Branagh');
    await closeSceneCloseupIfAny();
    await clickHotspot('p_spot_wo_welcome_card');
    await assertSceneCloseup('closeups/wo_rookie_note.jpg', '欢迎卡片');
    await closeSceneCloseupIfAny();
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /欢迎新人便笺/);

    await clickHotspot('p_spot_desk_left');
    await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible' });
    await assertPuzzleCloseup('puzzles/desk_left.jpg');
    await page.getByTestId('puzzle-code-input').fill('NED');
    await page.getByTestId('puzzle-submit').click();
    await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'hidden' });
    await confirmAcquireModal('item', 'speed_loader');

    // MRG 先错后对（同样应渲染右侧抽屉字母锁写实特写）
    await clickHotspot('p_spot_desk_right');
    await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible' });
    await assertPuzzleCloseup('puzzles/desk_right.jpg');
    await page.getByTestId('puzzle-code-input').fill('BAD');
    await page.getByTestId('puzzle-submit').click();
    await page.getByTestId('puzzle-error').waitFor({ state: 'visible' });
    await page.getByTestId('puzzle-code-input').fill('MRG');
    await page.getByTestId('puzzle-submit').click();
    await page.getByTestId('puzzle-lock-modal').waitFor({ state: 'hidden' });
    await page.locator('[data-testid="ruina-item-banner"][data-toast-id="red_herb"]').waitFor({ state: 'visible' });

    // 证物箱：断言 ✦ 可合成 徽标，调配 green_herb + red_herb -> mixed_herb
    await page.keyboard.press('i');
    await page.getByTestId('field-inventory-drawer').waitFor({ state: 'visible' });
    await page.getByTestId('inv-combinable-green_herb').waitFor({ state: 'visible' });
    await page.getByTestId('inv-combinable-red_herb').waitFor({ state: 'visible' });
    await captureShot('05-inventory-combinable.png');
    await page.getByTestId('inv-item-green_herb').click();
    await page.getByTestId('inv-combine-btn').click();
    await page.getByTestId('inv-item-red_herb').click();
    await page.getByTestId('field-inventory-drawer').waitFor({ state: 'hidden' });
    await page.getByTestId('ruina-inv-icon-mixed_herb').waitFor({ state: 'visible' });

    await solveSafe('p_spot_west_safe', [9, 15, 7]);
    await confirmAcquireModal('item', 'hip_pouch');

    // 保管室：106 终端（取未冲洗胶卷）+ 109 终端（取备用急救喷雾），验证 2/3 键损坏禁用
    await travelPin('west_hallway_north');
    await clickHotspot('p_spot_wh_to_sdr');
    await travelPin('safety_deposit_room');
    await assertSceneLoaded('scene_safety_deposit_room.jpg');
    await clickHotspot('p_spot_sdr_note');
    await confirmAcquireModal('file', 'file_locker_note');
    await closeSceneCloseupIfAny();
    await solveKeypad('p_spot_sdr_keypad', '106', ['2', '3'], 0);
    await confirmAcquireModal('item', 'roll_film');
    await assertSceneCloseup('closeups/sdr_locker_106.jpg', '106 号证物铁皮柜');
    await closeSceneCloseupIfAny();
    await assertWebpIconLoaded('roll_film');
    await solveKeypad('p_spot_sdr_keypad', '109', ['2', '3'], 0);
    await page.locator('[data-testid="ruina-item-banner"][data-toast-id="first_aid_spray"]').waitFor({ state: 'visible' });
    await clickHotspot('p_spot_sdr_gm79');
    await assertSceneCloseup('closeups/gm79_case.jpg', 'GM 79 榴弹发射器');
    await closeSceneCloseupIfAny();

    // 暗房安全屋：safe 氛围 + 显式冲洗胶卷（2 拍） + 打字机完成第一章
    await travelPin('west_hallway_north');
    await clickHotspot('p_spot_wh_to_dark');
    await travelPin('dark_room_1f');
    await assertSceneLoaded('scene_dark_room_1f.jpg');
    await assertAtmosphere('safe');
    await captureShot('05b-darkroom-safe.png');
    await clickHotspot('p_spot_dark_photo_wall');
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /显影室档案便条/);
    await clickHotspot('p_spot_dark_sink');
    await page.getByTestId('narrative-choice-0').waitFor({ state: 'visible' });
    await page.getByTestId('narrative-choice-0').click();
    await confirmAcquireModal('file', 'file_developed_photo');
    await assertSceneCloseup('closeups/dark_sink_tray.jpg', '浸泡在暗红显影液槽');
    await advanceBeat();
    await assertSceneCloseup('closeups/developed_photo.jpg', '黑白相纸');
    await closeSceneCloseupIfAny();
    await assertSceneLoaded('scene_dark_room_1f_developed.jpg');
    await clickHotspot('p_spot_dark_typewriter');
    await page.getByTestId('narrative-choice-1').waitFor({ state: 'visible' });
    await page.getByTestId('narrative-choice-1').click();
    await closeSceneCloseupIfAny();

    assert.equal(verifiedScenes.size, 16, `应验证全部 12 张基础场景图与 4 张状态差分图，实际 ${verifiedScenes.size}`);

    // 验证偏好设置面板：语速、减弱动效、Toast 时长与 localStorage 持久化
    await page.getByTestId('btn-open-settings').click();
    await page.getByTestId('settings-modal').waitFor({ state: 'visible' });
    await page.getByTestId('settings-speed-instant').click();
    await page.getByTestId('settings-reduce-effects-btn').click();
    await page.getByTestId('settings-toast-7000').click();
    const savedSettings = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem('ruinalike-lite:settings:v1') ?? '{}'),
    );
    assert.equal(savedSettings.typewriterSpeed, 'instant');
    assert.equal(savedSettings.reduceEffects, true);
    assert.equal(savedSettings.toastDurationMs, 7000);
    assert.equal(await page.locator('.app-shell.reduce-effects').count(), 1);
    await captureShot('06-settings-hud.png');
    await page.getByTestId('settings-reset-btn').click();
    await page.getByTestId('settings-done-btn').click();
    await page.getByTestId('settings-modal').waitFor({ state: 'hidden' });

    // 快捷键 J 打开任务日志、L 打开对话回顾并搜索（校验道具与档案获取已入 Backlog）
    await page.keyboard.press('j');
    await page.getByTestId('quest-log-modal').waitFor({ state: 'visible' });
    await page.getByTestId('quest-log-close').click();

    await page.keyboard.press('l');
    await page.getByTestId('backlog-modal').waitFor({ state: 'visible' });
    const fullBacklogText = await page.getByTestId('backlog-modal').innerText();
    assert.match(fullBacklogText, /【获得道具】战斗小刀/);
    assert.match(fullBacklogText, /【收录档案】《警官笔记本》/);
    await page.getByTestId('backlog-search').fill('艾略特');
    assert.match(await page.getByTestId('backlog-modal').innerText(), /艾略特/);
    await page.getByTestId('backlog-close').click();

    const finalState = await page.evaluate(() => window.__ruinalikeLite?.getState?.() ?? null);
    if (finalState) {
      assert.equal(finalState.currentLocation, 'dark_room_1f');
      assert.equal(finalState.flags.event.map_1f_taken, true);
      assert.equal(finalState.flags.event.marvin_rescued, true);
      assert.equal(finalState.flags.event.sdr_locker_109_open, true);
      assert.equal(finalState.flags.event.film_developed, true);
      assert.equal(finalState.flags.event.chapter_one_done, true);
      assert.equal(finalState.quests.rpd_p_claire_1f.completed, true);
      assert.equal(finalState.unlockedFiles.length, 13);
    }

    await ensureMap();
    assert.equal(await page.getByTestId('iso-pin-dark_room_1f').getAttribute('data-status'), 'cleared');
    await captureShot('06-map-final-cleared.png');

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
    assert.equal(loadedSave.data?.currentLocation, 'dark_room_1f');
    assert.equal(loadedSave.data?.unlockedFiles?.length, 13);
    assert.equal(loadedSave.data?.flags?.event?.chapter_one_done, true);

    // 900x600 紧凑窗口布局无溢出、无重叠断言
    await page.setViewportSize({ width: 900, height: 600 });
    await page.waitForTimeout(150);
    const layoutMetrics = await page.evaluate(() => {
      const hud = document.querySelector('[data-testid="ruina-hud"]')?.getBoundingClientRect();
      const stage = document.querySelector('[data-testid="iso-world-stage"]')?.getBoundingClientRect();
      const settingsBtn = document.querySelector('[data-testid="btn-open-settings"]')?.getBoundingClientRect();
      return {
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        stageRight: stage?.right ?? 0,
        hudLeft: hud?.left ?? 0,
        settingsRight: settingsBtn?.right ?? 0,
      };
    });
    assert.equal(layoutMetrics.scrollW <= layoutMetrics.innerW + 2, true, '900x600 不应产生水平溢出');
    assert.equal(layoutMetrics.hudLeft >= layoutMetrics.stageRight - 2, true, '地图舞台与右侧栏不应重叠');
    assert.equal(layoutMetrics.settingsRight <= layoutMetrics.innerW + 1, true, '900x600 右侧栏系统按钮不应被裁切');
    await captureShot('07-compact-900x600.png');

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
          return text.includes('克里斯的线索应该就在警局里');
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
      `PASS rpd-prologue (${PRODUCTION_BUILD ? 'production' : 'dev'}): Claire 1F / 12 rooms / ${verifiedScenes.size} scenes / onEnter & ambient / herbs & v2 save / 900x600 clean`,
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
