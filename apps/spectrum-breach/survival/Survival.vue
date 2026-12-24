<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef, triggerRef, ref } from 'vue';
import SpectrumRunView from '../../../packages/modules/depth-combat/components/fps/SpectrumRunView.vue';
import {
  resolveSpectrumItemArt,
  SPECTRUM_ROUTE_ART,
} from '../../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import { ENEMY_SPECS } from '../../../packages/modules/depth-combat/engine/fps-arena-engine';
import { SurvivalRun, cards, waves, type Card } from './run';
import './survival.css';

const seed = Number(new URLSearchParams(location.search).get('seed'));
const randomSeed = () => Math.floor(Math.random() * 90000) + 10000;
const run = shallowRef(
  new SurvivalRun(Number.isSafeInteger(seed) && seed > 0 ? seed : randomSeed()),
);
const recordKey = 'spectrum.survival.best';
const best = ref(0);
const enemyName = (id: keyof typeof ENEMY_SPECS) => ENEMY_SPECS[id].name;
const cardName = (id: Card) => cards[id].title;
try {
  best.value = Number(localStorage.getItem(recordKey)) || 0;
} catch {
  /* Private browser */
}

function begin(fresh = false) {
  const previous = run.value.seed;
  let next = fresh ? randomSeed() : previous;
  if (fresh && next === previous) next = previous === 99999 ? 10000 : previous + 1;
  const game = new SurvivalRun(next);
  game.start();
  run.value = game;
}
function settle() {
  run.value.settle();
  if (run.value.cleared > best.value) {
    best.value = run.value.cleared;
    try {
      localStorage.setItem(recordKey, String(best.value));
    } catch {
      /* Keep session record */
    }
  }
  triggerRef(run);
}
function pick(card: Card) {
  run.value.choose(card);
  triggerRef(run);
}
function keys(e: KeyboardEvent) {
  if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
  if (run.value.phase === 'title' && e.code === 'Enter') {
    e.preventDefault();
    begin();
  }
  if (run.value.phase === 'draft' && /^[123]$/.test(e.key))
    pick(run.value.choices[Number(e.key) - 1]);
}
onMounted(() => {
  window.addEventListener('keydown', keys);
  if (import.meta.env.DEV)
    Object.assign(window, {
      render_game_to_text: () => {
        const { phase, seed, cleared, hp, knife, choices, picked, kills, next } = run.value;
        return JSON.stringify({
          phase,
          seed,
          cleared,
          hp,
          knife,
          choices,
          picked,
          kills,
          next,
          pistol: run.value.ammo('pistol_round'),
          shells: run.value.ammo('shell_round'),
        });
      },
      advanceTime: () => {},
    });
});
onUnmounted(() => window.removeEventListener('keydown', keys));
</script>

<template>
  <SpectrumRunView
    v-if="run.battle"
    :key="run.battle.wave.key"
    :battle="run.battle"
    :initial-seed="run.seed"
    standalone
    @settle="settle"
    @exit-title="run = new SurvivalRun(run.seed)"
  />
  <main v-else class="defense" :class="run.phase">
    <div
      class="scenery"
      :style="{
        backgroundImage:
          'url(' +
          (run.phase === 'draft' ? SPECTRUM_ROUTE_ART.safehouse : SPECTRUM_ROUTE_ART.armory) +
          ')',
      }"
    ></div>
    <div v-if="run.phase === 'title' || run.phase === 'lost'" class="infected"></div>
    <header>
      <div class="brand"><i></i> 封锁异域 <span> / </span> 生存模式</div>
      <div class="serial">
        SEED　{{ run.seed }} <b></b> 最佳防守　{{ best }} / {{ waves.length }} 波
      </div>
    </header>
    <section v-if="run.phase === 'title'" class="poster">
      <div class="eyebrow">LAST STAND</div>
      <h1>最后防线</h1>
      <p>守住五波感染者，撑到封锁解除。<br />每波结束选一项强化，生命与弹药延续到下一波。</p>
      <button class="engage" id="start-btn" @click="begin()">
        开始防守 <span>ENTER</span> <i>››</i>
      </button>
    </section>
    <section v-else-if="run.phase === 'draft'" class="resupply">
      <div class="eyebrow">WAVE　0{{ run.cleared }}　/　0{{ waves.length }}　　已肃清</div>
      <h2>选择一项强化</h2>
      <div class="stock">
        <span :class="{ hurt: run.hp < 45 }"
          >生命 <strong>{{ run.hp }} / {{ run.maxHp }}</strong></span
        >
        <span
          >刀耐久 <strong>{{ run.knife }}</strong></span
        >
        <span
          >手枪弹 <strong>{{ run.ammo('pistol_round') }}</strong></span
        >
        <span
          >霰弹 <strong>{{ run.ammo('shell_round') }}</strong></span
        >
        <span v-if="run.needsReload" class="hurt"><strong>手枪空膛，开战后按 R 换弹</strong></span>
      </div>
      <div class="rewards">
        <button v-for="(id, i) in run.choices" :key="id" :data-card="id" @click="pick(id)">
          <span
            ><kbd>{{ i + 1 }}</kbd> {{ cards[id].tag }}</span
          >
          <img :src="resolveSpectrumItemArt(cards[id].art)" alt="" />
          <strong>{{ cards[id].title }}</strong>
          <span>{{ cards[id].desc }}</span>
        </button>
      </div>
      <p>
        选定后立即开战　·　自动补给 {{ run.refill.pistol }} 发手枪弹、{{
          run.refill.shells
        }}
        发霰弹　·　携带上限 40 / 16
      </p>
    </section>
    <section v-else class="poster">
      <div class="eyebrow">{{ run.phase === 'won' ? 'SECTOR CLEAR' : 'SIGNAL LOST' }}</div>
      <h1>{{ run.phase === 'won' ? '封锁解除' : '防线失守' }}</h1>
      <p>
        守住 {{ run.cleared }} / {{ waves.length }} 波　　击杀 {{ run.kills }}　　爆头命中
        {{ run.headshots }}
      </p>
      <div class="actions">
        <button class="engage" id="retry" @click="begin()">原局重试 <i>››</i></button>
        <button class="reroll" id="reroll" @click="begin(true)">换种子开局</button>
      </div>
    </section>
    <footer v-if="run.phase === 'title'" class="controls">
      <span
        v-for="[key, label] in [
          ['鼠标 / Q', '转头 / 回正'],
          ['WASD', '超过 45° 随视角转向'],
          ['右键', '按住举枪'],
          ['左键', '射击'],
          ['R', '换弹'],
          ['1 / 2', '切枪'],
          ['V', '挥刀'],
          ['空格', '格挡'],
          ['F', '处决 / 连按挣脱'],
          ['Tab', '暂停'],
        ]"
        :key="key"
        ><kbd>{{ key }}</kbd
        >{{ label }}</span
      >
    </footer>
    <footer v-else>
      <div v-if="run.phase === 'draft' && run.next" class="intel">
        <strong>下一波　{{ run.next.label }}</strong
        >　{{ run.next.enemies.map(enemyName).join(' · ') }}
      </div>
      <span v-if="run.picked.length">已选　{{ run.picked.map(cardName).join(' / ') }}</span>
    </footer>
  </main>
</template>
