<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { resolveAsset, useGameStore } from '@core/stores/game';
import art from '@combat-art';
import type { DepthCombatResult } from '../engine/combat-engine';
import type { DepthCombatRequest } from '../hooks';
import { Duel, type Pack, type Part, type Choice } from '../engine/duel';

const props = defineProps<{ req: DepthCombatRequest; practice?: boolean }>();
const emit = defineEmits<{ finish: [result?: DepthCombatResult] }>();
function finish(result?: DepthCombatResult) {
  if (props.practice) emit('finish', result);
  else store.resolveModuleInteraction(result ?? true);
}
const store = useGameStore();
const weapons = { pistol: '手枪', shotgun: '霰弹枪' } as const;
const choices = props.req.availableWeapons.filter(id => id === 'pistol' || props.req.encounter.duel?.shotgun);
const bill = props.req.receipt;
const parts = { hand: '持械手', body: '躯干', legs: '腿部' };
const battle = ref(new Duel(props.req, props.req.tactical?.portable && props.req.weaponMods?.pistol?.reloadTimeMult === 1 ? 'shield' : 'fast', choices[0]));
const rules = computed(() => battle.value.rules);
const weapon = computed(() => weapons[battle.value.weapon]);
const started = ref(false);
const paused = ref(false);
const hover = ref<Part>();
const seconds = (ms: number) => (ms / 1000).toFixed(1) + 's';
const target = computed(() => hover.value ?? battle.value.target);
const label = computed(() => {
  const b = battle.value;
  if (paused.value) return '战术暂停';
  if (b.fleeing) return b.shield ? '撤离中 · 路障抵挡' : '撤离中 · 承受下一斧';
  if (b.phase === 'knee') return '跪倒 · 选择奖励';
  if (b.phase === 'danger') return '危险暂停';
  return b.rest ? '敌人喘息' : '飞斧蓄力';
});
let timer = 0;
let last = 0;
function step(ms: number) {
  const b = battle.value;
  if (paused.value || !started.value || b.phase !== 'running') return;
  b.advance(ms);
  if (b.outcome) finish(b.result());
}
function pack(id: Pack, gun = battle.value.weapon) {
  if (started.value || (id === 'shield' && !props.req.hasBarrier)) return;
  const b = new Duel(props.req, id, gun);
  b.target = battle.value.target;
  battle.value = b;
}
function choose(action: Choice) {
  const b = battle.value;
  b.choose(action);
  if (b.outcome) finish(b.result());
  last = Date.now();
}
function resume() {
  started.value = true;
  paused.value = false;
  last = Date.now();
  battle.value.resume();
}
const host = window as unknown as Record<string, unknown>;
onMounted(() => {
  if (bill) return;
  last = Date.now();
  timer = window.setInterval(() => {
    const now = Date.now();
    if (!document.hidden) step(Math.max(0, Math.min(150, now - last)));
    last = now;
  }, 25);
  if (__RUINALIKE_TEST_HOOK__) {
    host.render_game_to_text = () => JSON.stringify({ label: label.value, ...battle.value, request: undefined });
    host.advanceTime = step;
  }
});
onUnmounted(() => {
  clearInterval(timer);
  if (__RUINALIKE_TEST_HOOK__ && host.advanceTime === step) {
    delete host.advanceTime;
    delete host.render_game_to_text;
  }
});
</script>

<template>
  <section class="duel" data-testid="depth-combat-modal" role="dialog" aria-label="战术遭遇" @keydown.stop>
    <article :style="{backgroundImage: 'linear-gradient(90deg,#091113cf,#10181999 42%,#0e1719f7 68%),url(' + resolveAsset(req.encounter.backdrop ?? '') + ')'}">
      <header><span>TACTICAL  /  01　{{ req.encounter.name }}</span><b>{{ bill ? '战损报告' : started ? label : practice ? '独立练习 · 门外整备' : '门外整备' }}</b></header>
      <div v-if="bill" class="receipt">
        <h2>{{ {victory:'威胁解除',evacuated:'撤回门边',defeated:'重伤倒地'}[bill.outcome] }}</h2>
        <p><span v-for="gun in choices" :key="gun">{{ weapons[gun] }}　−{{ req.ammo[gun].mag + req.ammo[gun].reserve - bill.nextAmmo[gun].mag - bill.nextAmmo[gun].reserve }}　剩余 {{ bill.nextAmmo[gun].mag + bill.nextAmmo[gun].reserve }} 发　</span></p>
        <p>体力　{{ bill.nextHp - req.playerHp > 0 ? '+' : '' }}{{ bill.nextHp - req.playerHp }}　剩余 {{ bill.nextHp }} / {{ req.maxHp }}</p>
        <p>路障　−{{ bill.stats.blocks }}　剩余 {{ Number(req.hasBarrier) - bill.stats.blocks }}　 ·　药品 −{{ bill.stats.healsUsed }}　剩余 {{ req.medicalItems.reduce((sum,item)=>sum+item.count,0)-bill.stats.healsUsed }}</p>
        <p v-if="practice">独立练习，不影响主线</p>
        <p v-else-if="bill.outcome !== 'defeated'">{{ bill.outcome === 'victory' ? '检查工程箱，补给后追查胶卷' : '敌人剩余体力 ' + bill.remainingEnemies[0].hp + '，可整备后再战' }} · 也可绕往黑桃门交记录</p>
        <button class="primary" data-testid="duel-close" @click="finish()">{{ practice ? '再练一次' : '返回现场' }}</button>
      </div>
      <template v-else>
        <div class="race">
          <span v-if="battle.phase==='knee'">飞斧已取消</span>
          <span v-else>飞斧 −{{ rules.damage }}　{{ seconds(battle.axe + battle.rest) }}</span>
          <div><i :style="{width: (battle.rest || battle.phase==='knee' ? 0 : 100-100*battle.axe/rules.windup)+'%'}"></i></div>
          <strong>│</strong>
          <div><i :style="{width: 100*battle.progress/battle.cooldown+'%'}"></i></div>
          <span>{{ weapon }}　{{ !battle.ammo ? '空弹' : battle.hold ? '停火锁定' : battle.fleeing ? '撤离' : seconds(battle.nextShot) }}</span>
        </div>
        <main>
          <div class="enemy" :class="{down:battle.phase==='knee'}">
            <div class="meters">
              <b>{{ rules.enemy }}　{{ battle.enemy }} HP</b>
              <progress :value="battle.enemy" :max="rules.hp"></progress>
              架势 {{ battle.stance }} / {{ rules.stance }}
              <progress :value="battle.stance" :max="rules.stance"></progress>
            </div>
            <div class="figure" :style="{backgroundImage:'url('+art.default+')', backgroundPosition: battle.phase==='knee'?'75% bottom':battle.rest?'0 bottom':'25% bottom'}"></div>
            <button v-for="(name,id) in parts" :key="id" :class="[id,{selected:battle.target===id,threat:id==='hand'&&!battle.rest&&battle.phase!=='knee'}]" :disabled="battle.fleeing"
              :data-testid="'aim-'+id" @click="battle.target=id" @mouseenter="hover=id" @mouseleave="hover=undefined" @focus="hover=id" @blur="hover=undefined">
              {{ name }} <small>{{ rules.parts[id].join(' / ') }}</small>
            </button>
            <div v-if="battle.shield" class="guard">▤　路障 · 抵挡一次重击</div>
          </div>
          <aside>
            <p>{{ !started ? req.encounter.subtitle : battle.message || '选择部位后持续自动攻击' }}</p>
            <h3>{{ hover && hover!==battle.target ? '预览 ' : '锁定 ' }}{{ parts[target] }} · {{ battle.phase==='knee' || battle.fleeing ? label : battle.preview(target) }}</h3>
            <small>部位数值为生命 / 架势伤害　·　体力 {{ battle.hp }}/{{ req.maxHp }}</small>
            <div :key="battle.shots" class="pack" :class="{pulse:battle.shots}" @dragover.prevent @drop.prevent="pack($event.dataTransfer?.getData('text/plain')==='shield'?'shield':'fast')">
              <div :style="{background:'linear-gradient(to right,#34635c '+100*battle.progress/battle.cooldown+'%,#142327 0)'}">
                {{ weapon }} × {{ battle.ammo }}<br>{{ seconds(battle.cooldown) }} · {{ battle.hold ? '锁定' : '自动' }}
              </div>
              <div v-if="battle.pack==='fast'">★ 快装<br>{{ battle.medicine?.name ?? '药槽空' }}</div>
              <div v-else :class="{broken:!battle.shield}">{{ battle.shield ? '▤ 路障 × 1' : '╳ 路障破损' }}</div>
            </div>
            <template v-if="!started">
              <div v-if="choices.length>1" class="actions">
                <button v-for="gun in choices" :key="gun" :class="{selected:battle.weapon===gun}" @click="pack(battle.pack,gun)">{{ weapons[gun] }} · {{ req.ammo[gun].mag+req.ammo[gun].reserve }} 发</button>
              </div>
              <small>拖入或点击相邻槽 · 快装由整备台提供</small>
              <div class="actions">
                <button :class="{selected:battle.pack==='fast'}" draggable="true" @dragstart="$event.dataTransfer?.setData('text/plain','fast')" @click="pack('fast')">快装 + 药槽</button>
                <button :class="{selected:battle.pack==='shield'}" draggable="true" :disabled="!req.hasBarrier" @dragstart="$event.dataTransfer?.setData('text/plain','shield')" @click="pack('shield')">携带路障</button>
              </div>
              <p>{{ battle.pack==='fast' ? seconds(rules.cooldown)+' → '+seconds(rules.fast)+(rules.fast<rules.windup?' · 快于飞斧':' · 慢于飞斧') : '慢于飞斧 · 首击由路障抵挡' }}</p>
              <button class="primary" @click="resume">开始交战</button>
            </template>
            <template v-else-if="battle.phase==='knee'">
              <p>失去一轮行动 · 踢击可跳过</p>
              <div class="actions">
                <button class="primary" @click="choose('kick')">免费踢击 −{{ rules.kick }}</button>
                <button :disabled="!battle.ammo" @click="choose('fire')">整备 · 立即开火</button>
                <button :disabled="!battle.medicine || battle.hp>=req.maxHp" @click="choose('heal')">整备 · 用药</button>
                <button @click="choose('leave')">无伤脱身</button>
                <button @click="choose('skip')">跳过奖励</button>
              </div>
            </template>
            <template v-else-if="!battle.fleeing">
              <div class="actions">
                <button @click="battle.hold=!battle.hold">{{ battle.hold?'恢复开火':'停火' }}</button>
                <button @click="paused=false; battle.leave()">撤离 · 承受一斧</button>
              </div>
              <button v-if="battle.phase==='danger' || paused" class="primary" @click="resume">继续交战</button>
              <button v-else class="primary" @click="paused=true">战术暂停</button>
            </template>
          </aside>
        </main>
      </template>
    </article>
  </section>
</template>

<style scoped>
.duel{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;background:#04090b;color:#e6e7db;overflow:auto;font:15px/1.5 system-ui}
article{width:min(96vw,1020px);background-size:cover;background-position:center;border:1px solid #667375;box-shadow:0 20px 60px #000}
header,.race,.actions,.pack{display:flex;align-items:center;gap:10px}
header,.race{padding:14px 4%;background:#0a1014dc;border-bottom:1px solid #526062;justify-content:space-between;font-family:monospace;letter-spacing:1px}
header b,h3,.race span:first-child{color:#ffb58e}
.race div{flex:1;background:#303638;height:7px}
.race i{display:block;height:100%;background:#e28662}
.race div:last-of-type i{float:right;background:#98e2c6}
main{display:grid;grid-template-columns:55% 45%}
.enemy{position:relative;min-height:430px;overflow:hidden}
.figure{position:absolute;inset:0;background-size:500% 100%;background-repeat:no-repeat;height:100%;aspect-ratio:160/300;margin:auto}
.meters{position:absolute;top:5%;left:6%;z-index:1;width:34%;text-shadow:0 1px 4px black}
progress{display:block;width:100%;height:10px;accent-color:#ff956d;margin:5px 0}
progress+progress{accent-color:#f9da8e}
aside,.receipt{padding:6% 9% 7% 3%}
.receipt{max-width:520px;margin:auto;padding:6%;background:#10191bee}
button,.pack>div{background:#10191bf0;color:inherit;border:1px solid #637375;padding:11px 14px;font:inherit;cursor:pointer}
button:hover:not(:disabled),button.selected{outline:2px solid #b9edd4;background:#24483f}
button:disabled,.broken{opacity:.45}
button.primary{background:#bcdfca;color:#10241c;width:100%;font-weight:bold}
button.primary:hover{color:white}
.enemy button,.guard{position:absolute}
.hand{top:12%;right:9%}
.threat{color:#ffa588;border-color:#ed8d6a}
.body{top:50%;left:14%}
.down .hand{top:64%}
.down .body{top:60%;left:10%}
.down .legs{top:84%}
.legs{top:72%;right:9%}
.guard{bottom:3%;left:15%;width:70%;text-align:center;background:#284c49;padding:5px}
.actions,.pack{display:grid;grid-template-columns:1fr 1fr;margin:14px 0}
@media(prefers-reduced-motion:no-preference){.pulse>div{animation:flash .25s ease-out}@keyframes flash{from{border-color:white;box-shadow:inset 0 0 18px #94ffe391}}}
.pack{gap:2px;color:#b6eacf}
.pack>div{cursor:default;min-height:72px;display:grid;place-content:center;text-align:center;border-color:#568376}
small{color:#bccac8}
@media(max-width:680px){main{grid-template-columns:1fr}.enemy{min-height:320px}.figure{height:320px}aside{padding:0 6% 5%}.race,header{font-size:12px}.duel{place-items:start center}}
</style>
