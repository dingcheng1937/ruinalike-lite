<script setup lang="ts">
import { BARREL_LAYERS, type BarrelLab } from './barrel-lab';

defineProps<{ settings: ReturnType<BarrelLab['settings']>; pending?: boolean; sound: boolean; reduced: boolean }>();
const num = (i: number) => String(i).padStart(2, '0');
</script>

<template>
  <aside class="barrel" data-testid="barrel-panel" aria-label="木桶反馈实验">
    <header aria-live="polite">
      <b>{{ num(settings.level) }}</b>
      <div>
        <small>{{ pending ? '下一击' : '木桶实验' }} <em v-if="settings.custom">自定义</em><span v-else> / 10</span></small>
        <strong v-if="settings.custom">{{ settings.checks.filter(Boolean).length }} 项开启</strong>
        <strong v-else>{{ settings.level ? BARREL_LAYERS[settings.level - 1][1] : '基础挥击' }}</strong>
      </div>
      <span class="sound" :class="{ on: sound && settings.checks[3] }">
        <svg viewBox="0 0 24 20" aria-hidden="true">
          <path d="M2 7H6L12 2V18L6 13H2Z" fill="currentColor" stroke="none" />
          <path v-if="sound" d="M15 6Q19 10 15 14M18 3Q25 10 18 17" />
          <path v-else d="M16 7L22 13M16 13L22 7" />
        </svg>
        <span>M {{ sound ? settings.checks[3] ? '有声' : '待启用' : '静音' }}</span>
      </span>
    </header>
    <div class="rail" aria-hidden="true">
      <i v-for="(checked, i) in settings.checks" :key="i" :class="{ checked, muted: i === 3 && !sound }"></i>
    </div>
    <div class="keys">
      <span><kbd>[</kbd> <kbd>]</kbd> 切档</span>
      <span><kbd>H</kbd> {{ settings.open ? '收起' : '效果表' }}</span>
      <span><kbd>End</kbd> 完整</span>
    </div>
    <ol v-if="settings.open" aria-label="上下键选择，回车开关">
      <li v-for="([id, name], i) in BARREL_LAYERS" :key="id"
        :class="{ selected: settings.cursor === i, active: settings.checks[i] }">
        <span>{{ num(i + 1) }}</span>
        <span>{{ name }}</span>
        <small v-if="id === 'sound' && !sound">M 静音</small>
        <small v-else-if="reduced && ['recoil', 'camera', 'chips', 'trail'].includes(id)">低动态</small>
        <small v-else-if="id === 'split'">右键蓄满</small>
        <i role="checkbox" :aria-label="name" :aria-checked="settings.checks[i]"></i>
      </li>
    </ol>
    <footer v-if="settings.open">↑ ↓ 选择　回车 开关　Home 基础<br />T 重练保留设置　·　下一击生效</footer>
    <footer v-else-if="reduced">已启用低动态</footer>
  </aside>
</template>

<style scoped>
.barrel {
  position: absolute; top: 3.4%; left: 2.1%; z-index: 9; pointer-events: none;
  font: 600 clamp(11px, min(1.36vw, 2.22vh), 23px)/1.3 "Microsoft YaHei", sans-serif;
  width: 17.7em; padding: .74em .9em .8em; box-sizing: border-box; text-align: left;
  --amber: #ffcc69; --ice: #80eadd; color: #f9efd8;
  background: linear-gradient(115deg, #05191ef7, #07242bee 70%, #081d23db);
  border: 1px solid #93c7c657; border-left: .2em solid var(--amber);
  clip-path: polygon(0 0, calc(100% - .76em) 0, 100% .76em, 100% 100%, 0 100%);
}
header, .keys, li { display: flex; align-items: center; }
header { gap: .72em; }
header b { font: 800 2.5em/.95 Consolas, monospace; letter-spacing: -.05em; color: var(--amber); }
header small { display: block; color: #a6c6c3; font-size: .72em; letter-spacing: .12em; }
header em { color: var(--ice); font-style: normal; letter-spacing: normal; }
header strong { display: block; font-size: 1.13em; letter-spacing: .025em; }
.sound { margin-left: auto; color: #c6d4ce; text-align: right; font-size: .75em; }
.sound.on { color: var(--ice); }
.sound svg { display: block; width: 1.65em; margin: 0 0 .18em auto; fill: none; stroke: currentColor; stroke-width: 1.8; }
.rail { display: flex; gap: .2em; margin: .7em 0; transform: skewX(-18deg); }
.rail i { flex: 1; height: .29em; background: #3b5155; }
.rail i.checked { background: var(--amber); }
.rail i.checked.muted { background: repeating-linear-gradient(90deg, var(--amber) 0 3px, #896631 3px 5px); }
.keys { justify-content: space-between; font-size: .82em; color: #cfe2df; }
kbd { border: 1px solid #9ab3b399; border-radius: 2px; padding: 0 .32em; font: bold 1em Consolas, monospace; color: #ffedca; }
ol { list-style: none; padding: 0; margin: .7em -.25em .42em; border-top: 1px solid #759c9a66; }
li { height: 1.81em; padding: 0 .35em; gap: .75em; color: #adc1c0; }
li span:first-child { color: #839f9e; font: .9em Consolas, monospace; }
li small { margin-left: auto; font-size: .74em; }
li i { margin-left: auto; width: .78em; height: .78em; border: 1px solid #6b898a; }
li small + i { margin-left: 0; }
li.active { color: #fff1d4; }
li.active i { border-color: var(--amber); background: var(--amber); box-shadow: inset 0 0 0 2px #122328; }
li.selected { background: #40787870; box-shadow: inset .14em 0 var(--ice); }
li.selected span:first-child { color: var(--ice); }
footer { border-top: 1px solid #759c9a66; margin-top: .7em; padding-top: .68em; font-size: .81em; line-height: 1.6; color: #cfe2df; }
@media (max-height: 500px) {
  li { height: 1.58em; }
  .barrel { top: 2%; }
}
</style>
