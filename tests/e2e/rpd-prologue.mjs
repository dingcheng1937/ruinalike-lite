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

    async function solveKeypad(spotId, digits, disabledKeys = []) {
      await clickHotspot(spotId);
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

    // 验证状态栏 HUD 初始为 FINE 100%、克莱尔默认立绘及大厅场景图
    await page.getByTestId('status-resource-hud').waitFor({ state: 'visible' });
    assert.match(await page.getByTestId('status-hp-label').innerText(), /FINE[\s\S]*100%/);
    await assertSceneLoaded('scene_main_hall_1f.jpg');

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

    // 记者室：纯氛围过渡房间（不点任何 ambient 热点即应自动变蓝 cleared）
    await clickHotspot('p_spot_east_to_press');
    await travelPin('press_room_1f');
    await assertSceneLoaded('scene_press_room_1f.jpg');
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /三脚架/);
    await ensureMap();
    assert.equal(await page.getByTestId('iso-pin-press_room_1f').getAttribute('data-status'), 'cleared');

    // 回东侧走廊 -> 挪开倒柜 -> 洗手间拿急救喷雾（ToastStack 悬停暂停 + 点击跳转证物箱）-> 警卫室救人
    await travelPin('east_corridor_1f');
    await clickHotspot('p_spot_east_cabinet');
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

    await travelPin('east_corridor_1f');
    await travelPin('watchmans_room');
    await assertSceneLoaded('scene_watchmans_room.jpg');
    await clickHotspot('p_spot_elliot');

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
    await assertSceneCloseup('closeups/elliot_shutter.jpg', '警官笔记本');
    await closeSceneCloseupIfAny();
    await assertSceneLoaded('scene_watchmans_room_closed.jpg');

    // 返程进入东侧走廊时，onEnter 自动弹出归途丧尸伏击抉择（选硬撞 -25 HP -> 75% FINE）
    await travelPin('east_corridor_1f');
    await page.getByTestId('narrative-choice-1').waitFor({ state: 'visible' });
    await page.getByTestId('narrative-choice-1').click();
    assert.match(await page.getByTestId('status-hp-label').innerText(), /FINE[\s\S]*75%/);

    // 回到中央大厅自动触发马文接应演出，对话领取战斗小刀（AcquireModal + 256x256 WebP + 耐久 3/3）
    await travelPin('main_hall_1f');
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /马文替你挡住/);
    await clickHotspot('p_spot_marvin');
    await confirmAcquireModal('item', 'combat_knife', { shot: '03-acquire-item-modal.png' });
    await assertWebpIconLoaded('combat_knife');
    assert.match(await page.getByTestId('status-knife-uses').innerText(), /3\/3/);
    assert.equal(await page.locator('.status-knife-pip.filled').count(), 3);

    // === 阶段 2：1F 西翼南段与作战室 ===
    await clickHotspot('p_spot_hall_west');
    await travelPin('reception_1f');
    await assertSceneLoaded('scene_reception_1f.jpg');
    // 验证接待处 onEnter 吊尸闪电惊吓自动入日志
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /悬着一具警员尸体/);
    await clickHotspot('p_spot_rec_herb');
    await page.locator('[data-testid="ruina-item-banner"][data-toast-id="green_herb"]').waitFor({ state: 'visible' });
    await assertWebpIconLoaded('green_herb');

    await clickHotspot('p_spot_rec_to_south');
    await travelPin('west_hallway_south');
    await assertSceneLoaded('scene_west_hallway_south_1f.jpg');
    await clickHotspot('p_spot_south_boards');
    await confirmAcquireModal('item', 'wooden_boards');
    await clickHotspot('p_spot_south_to_ops');

    await travelPin('operations_room');
    await assertSceneLoaded('scene_operations_room.jpg');
    await clickHotspot('p_spot_ops_memo');
    await confirmAcquireModal('file', 'file_ops_memo');
    await clickHotspot('p_spot_ops_shortcut');

    // === 阶段 3：1F 西翼北段（木板封窗 + 合成混合草药 + 四类锁 + 暗房胶卷终局） ===
    await travelPin('west_hallway_north');
    await assertSceneLoaded('scene_west_hallway_1f.jpg');
    assert.match(await page.getByTestId('ruina-disco-log-slot').innerText(), /三道深可见砖的骇人爪痕/);
    await clickHotspot('p_spot_wh_claw_marks');
    await assertSceneCloseup('closeups/claw_marks.jpg', '非人利爪抓痕');
    await closeSceneCloseupIfAny();

    // 用封窗木板化解北段伏击（0 伤害、小刀耐久仍为 3/3）
    await clickHotspot('p_spot_west_ambush');
    await page.getByTestId('narrative-choice-0').click();
    assert.match(await page.getByTestId('status-hp-label').innerText(), /FINE[\s\S]*75%/);
    assert.match(await page.getByTestId('status-knife-uses').innerText(), /3\/3/);
    await assertSceneLoaded('scene_west_hallway_1f_boarded.jpg');

    // 西侧办公室：指南 + NED（含特写图） + MRG（得红草） + 9|15|7（得腰包）
    await clickHotspot('p_spot_wh_to_office');
    await travelPin('west_office');
    await assertSceneLoaded('scene_west_office.jpg');
    await clickHotspot('p_spot_rookie_guide');
    await confirmAcquireModal('file', 'file_rookie_guide');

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

    // 证物箱：断言 ✦ 可合成 徽标，调配 green_herb + red_herb -> mixed_herb 并直接使用回满体力（75% -> 100%）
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

    await page.keyboard.press('i');
    await page.getByTestId('field-inventory-drawer').waitFor({ state: 'visible' });
    await page.getByTestId('inv-item-mixed_herb').click();
    await page.getByTestId('inv-use-btn').click();
    await page.getByTestId('field-inventory-drawer').waitFor({ state: 'hidden' });
    assert.match(await page.getByTestId('status-hp-label').innerText(), /FINE[\s\S]*100%/);

    await solveSafe('p_spot_west_safe', [9, 15, 7]);
    await confirmAcquireModal('item', 'hip_pouch');

    // 保管室：106 终端（验证 2/3 键损坏禁用）取未冲洗胶卷
    await travelPin('west_hallway_north');
    await clickHotspot('p_spot_wh_to_sdr');
    await travelPin('safety_deposit_room');
    await assertSceneLoaded('scene_safety_deposit_room.jpg');
    await clickHotspot('p_spot_sdr_note');
    await confirmAcquireModal('file', 'file_locker_note');
    await solveKeypad('p_spot_sdr_keypad', '106', ['2', '3']);
    await confirmAcquireModal('item', 'roll_film');
    await assertWebpIconLoaded('roll_film');
    await clickHotspot('p_spot_sdr_gm79');
    await assertSceneCloseup('closeups/gm79_case.jpg', 'GM 79 榴弹发射器');
    await closeSceneCloseupIfAny();

    // 暗房安全屋：冲洗胶卷 + 打字机完成第一章
    await travelPin('west_hallway_north');
    await clickHotspot('p_spot_wh_to_dark');
    await travelPin('dark_room_1f');
    await assertSceneLoaded('scene_dark_room_1f.jpg');
    await clickHotspot('p_spot_dark_sink');
    await confirmAcquireModal('file', 'file_developed_photo');
    await assertSceneCloseup('closeups/developed_photo.jpg', '黑白相纸');
    await closeSceneCloseupIfAny();
    await assertSceneLoaded('scene_dark_room_1f_developed.jpg');
    await clickHotspot('p_spot_dark_typewriter');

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
      assert.equal(finalState.flags.event.film_developed, true);
      assert.equal(finalState.flags.event.chapter_one_done, true);
      assert.equal(finalState.quests.rpd_p_claire_1f.completed, true);
      assert.equal(finalState.unlockedFiles.length, 5);
    }

    await ensureMap();
    assert.equal(await page.getByTestId('iso-pin-dark_room_1f').getAttribute('data-status'), 'cleared');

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
    assert.equal(loadedSave.data?.unlockedFiles?.length, 5);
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
          return text.includes('东翼是什么情况');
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
