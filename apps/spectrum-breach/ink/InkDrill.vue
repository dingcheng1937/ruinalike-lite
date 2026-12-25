<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue';
import SpectrumRunView from '../../../packages/modules/depth-combat/components/fps/SpectrumRunView.vue';
import { LEAVE_MS } from '../../../packages/combat-core/corridor-rooms';
import { pumpRoom } from './pump-room';

defineEmits<{ exit: [] }>();
const pack = shallowRef<Awaited<ReturnType<typeof pumpRoom>>>();
const failed = ref(false);
const heights = [360, 270, 180];
const initial = Number(new URLSearchParams(location.search).get('res'));
const height = ref(heights.includes(initial) ? initial : 360);
const fps = ref(0);
let start = 0, frames = 0, raf = 0;

function key(event: KeyboardEvent) {
  if (event.code === 'KeyG' && !event.repeat)
    height.value = heights[(heights.indexOf(height.value) + 1) % heights.length];
}
function sample(time: number) {
  if (!start) start = time;
  frames++;
  if (time - start >= 1000) {
    fps.value = Math.round(frames * 1000 / (time - start));
    frames = 0;
    start = time;
  }
  raf = requestAnimationFrame(sample);
}
onMounted(() => {
  window.addEventListener('keydown', key);
  raf = requestAnimationFrame(sample);
  pumpRoom().then(assets => { pack.value = assets; }).catch(() => { failed.value = true; });
});
onUnmounted(() => {
  window.removeEventListener('keydown', key);
  cancelAnimationFrame(raf);
});
</script>

<template>
  <div class="ink-demo">
    <SpectrumRunView v-if="pack" standalone drill :presentation="pack" :world-height="height"
      render-style="ps1_retro" @exit-title="$emit('exit')">
      <template #drill-overlay="{ mode, capture, result, retry, combat, lines }">
        <div v-if="result || (mode !== 'locked' && mode !== 'drag')" class="paper"
          @mousedown.stop @pointerdown.stop>
          <div class="folio">
            <div class="line"><span class="seal">封锁<br>异域</span> 水文站巡检录　／　壹</div>
            <h1>倒海</h1>
            <h2>{{ result || (mode === 'lost' ? '巡检暂停' : '泵房夜班') }}</h2>
            <p v-if="result">本轮用时 {{ (combat.elapsedMs/1000).toFixed(1) }} 秒　·　剩余生命 {{ Math.ceil(combat.hp) }}</p>
            <p v-else>避开后排飞斧，清场后向前越线。</p>
            <div class="keys">
              <span>WASD 移动　 Shift + 方向闪避</span>
              <span>左键轻击　　 右键蓄力</span>
              <span>空格格挡　　 F 踢击 / 挣脱</span>
              <span>1–3 换武器　 4 后左键用药</span>
              <span>G 切换精度　 T 重开</span>
            </div>
            <div class="tiers" aria-label="世界画面分辨率">
              <button v-for="h in heights" :key="h" :aria-pressed="height === h"
                @click="height = h">{{ h }}p</button>
            </div>
            <button class="enter" data-testid="capture-mouse" :disabled="mode === 'requesting'"
              @click="if (result) retry(); capture()">
              {{ result ? '再次巡检' : mode === 'lost' ? '继续战斗' : mode === 'requesting' ? '正在进入…' : '进入泵房' }}　→
            </button>
            <button class="back" @click="$emit('exit')">返回标题</button>
          </div>
        </div>
        <template v-else>
          <div class="readout">
            <b>倒海　/　泵房</b>
            <span data-testid="ink-resolution">{{ height*16/9 }} × {{ height }}　{{ fps || '–' }} FPS</span>
            <span>G 切换精度　 T 重开</span>
            <span v-if="combat.activeSlot.kind === 'heal'">左键用药　1 换回短斧</span>
          </div>
          <div v-if="lines?.cleared" class="depart">
            <template v-if="lines.side">正在离开 · {{ ((LEAVE_MS - lines.leaveMs) / 1000).toFixed(1) }} 秒</template>
            <template v-else>清场 · 越线停留 {{ LEAVE_MS / 1000 }} 秒　↑ {{ lines.front.toFixed(1) }} m　↓ {{ lines.rear.toFixed(1) }} m</template>
          </div>
        </template>
      </template>
    </SpectrumRunView>
    <div v-else class="status">{{ failed ? '泵房素材载入失败，请刷新重试。' : '正在载入泵房…' }}
      <button v-if="failed" @click="$emit('exit')">返回标题</button>
    </div>
  </div>
</template>

<style scoped>
.ink-demo { width:100%;height:100%;background:#ece2cd;color:#2e2620; }
.status { display:grid;place-content:center;height:100%; }
.ink-demo :deep(.fr-pause), .ink-demo :deep(.fr-forward span) {
  color:#fff6e3;background:#251e1ccf;padding:4px 9px;
}
.paper {
  position:absolute;inset:0;z-index:25;display:flex;align-items:center;overflow:auto;
  background:linear-gradient(90deg,#f8f0de 0%,#fcf3dfed 21%,#f8efdb00 43%);
  cursor:default;color:#2a2521;
}
.folio { margin:auto 0 auto 6%;width:clamp(245px,22vw,350px);padding:18px 0; }
.line { display:flex;align-items:center;gap:14px;font:600 13px SimSun,serif;letter-spacing:2px }
.seal { border:2px solid #963a2b;color:#963a2b;padding:3px;letter-spacing:0;font:bold 14px/1 KaiTi,serif;transform:rotate(-4deg) }
h1,h2,p { margin:0; }
h1 { font:900 clamp(65px,min(9vw,14vh),142px)/1.2 KaiTi,STKaiti,serif;letter-spacing:.06em;margin:2.4vh 0 1vh -5px; }
h2 { color:#8d3023;font:bold 21px SimSun,serif;letter-spacing:.14em; }
p { font-size:14px;margin:1.3vh 0 2.5vh; }
.keys { display:grid; gap:5px;border-top:1px solid #55453266;padding-top:2vh;font:500 14px/1.5 'Microsoft YaHei',sans-serif; }
button { color:inherit;cursor:pointer;border:0;background:none;font:inherit; }
.tiers { display:flex;margin:3vh 0 1.5vh;gap:3px; }
.tiers button { font:600 14px monospace;padding:9px 0;flex:1;border:1px solid #46382780; }
.tiers [aria-pressed=true] {background:#302922;color:#fff5de}
.enter { background:#933829;color:#fff3df;display:block;width:100%;padding:13px;font-size:17px;font-weight:700;letter-spacing:.15em; }
.enter:hover {background:#76261a}
.back { font-size:13px;padding:1.6vh 0 0;text-decoration:underline;text-underline-offset:4px; }
.readout,.depart { position:absolute;top:16px;left:18px;pointer-events:none;display:grid;gap:5px;
  font:13px/1.35 monospace;background:#fff4dfed;color:#27201e;padding:9px 14px;border-left:4px solid #973422; }
.readout b {font:700 16px KaiTi,serif}
.depart { top:24%;left:50%;transform:translateX(-50%);font-size:16px;white-space:nowrap; }
@media(max-width:950px){.folio{background:#fff4e2ec;padding:18px;margin-left:3%}}
@media(max-height:540px){.line,.keys{display:none}h1{font-size:44px}}
</style>
