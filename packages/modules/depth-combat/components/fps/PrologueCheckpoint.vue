<script setup lang="ts">
import type { FpsPrologue } from '../../engine/fps-prologue';
import type { FpsRunController } from '../../engine/fps-run';

const { lesson, run, replay } = defineProps<{ lesson: FpsPrologue; run: FpsRunController; replay: boolean }>();
defineEmits<{ retry: []; advance: []; finish: []; exit: []; back: [] }>();
const fallen = run.phase === 'ended';
const lift = lesson.atLift;
const result = run.latestReport?.report.reactionSide;
const names = ['装卸区', '维修间', '货运通道', '前室', '升降梯'];
const cargo = [...run.board.placed, ...run.board.tray].filter(i => run.board.getDef(i)?.type === 'weapon');
const techniques = [
  '闪光时按空格精防，靠近按 F 反踢。敌人倒地后再按 F 踩踏。徒手格挡仍会受伤。',
  '数字键切换武器。小刀左键轻击，右键蓄力重击。用刀格挡会磨损刀刃，可用铁片维修。',
  '弩射击后要按 R 上弦。瞄准四肢能破坏敌人的攻势，射击电箱会麻痹附近的敌人。',
  'Tab 暂停可查看装备。用数字键切换到已装备的草药，按左键治疗。空弹匣按 R 换弹。',
];
</script>

<template>
  <section class="checkpoint" data-testid="prologue-checkpoint">
    <article>
      <header>
        <b>{{ replay ? '重温序章' : '剧情序章' }}　 /　失守的装卸区</b>
        <span>0{{ lesson.index + 1 }}　/　05</span>
      </header>
      <ol aria-label="序章进度">
        <li v-for="(name, i) of names" :key="name" :class="{ done: i < lesson.index, here: i === lesson.index }">{{ name }}</li>
      </ol>
      <template v-if="lift">
        <h2>{{ replay ? '重温完成' : '升降梯已抵达' }}</h2>
        <p>{{ replay ? '本次练习到此结束。重温不会改变正式背包、战绩或仓库。' : '伤口已处理。进入第一房时恢复全部生命，已装备和收在主背包里的物资都跟你走。' }}</p>
        <div class="cargo">
          <span v-for="item in cargo" :key="item.uid">
            <img v-if="run.board.getDef(item)?.icon" :src="run.board.getDef(item)?.icon" alt="" />
            {{ run.board.getDef(item)?.name }}
          </span>
        </div>
        <aside>
          <b>第一房　→　战后选路　→　第五房升降梯</b>
          <p>根据敌情和补给选择下一条路。第五房可安全撤离，也可深入第十房，争取 1.35 倍估值。阵亡会损失未受保护的物资。</p>
          <p>首次正式撤离才会解锁仓库。估值衡量带出的物品，配给用于升级，入仓物资可以在以后取用。</p>
        </aside>
      </template>
      <template v-else>
        <h2>{{ fallen ? '行动中断' : names[lesson.index] + '已肃清' }}</h2>
        <p>{{ fallen ? '从这段路的起点再试一次。装备和物资会恢复，失败不计入正式战绩。' : lesson.scene.after }}</p>
        <aside>
          <b v-if="fallen">下次试试</b>
          <b v-else-if="result">
            <template v-if="result.shotsFired">命中 {{ result.shotsHit }} / {{ result.shotsFired }}　</template>
            <template v-else>格挡 {{ result.blocks }}　精防 {{ result.parries }}　</template>
            闪避 {{ result.dodges }}　失血 {{ result.damageTaken }}
          </b>
          <p>{{ techniques[lesson.index] }}</p>
        </aside>
        <small v-if="!fallen && run.hp < run.maxHp / 2 && lesson.index < 3">途中急救 · 下一段开始时生命恢复到一半</small>
      </template>
      <footer>
        <button v-if="lift" @click="$emit('back')">重新配装</button>
        <button v-else @click="$emit('exit')">返回标题</button>
        <button v-if="!lift" data-testid="prologue-retry" :class="{ primary: fallen }" @click="$emit('retry')">重试本段</button>
        <button v-if="lift" class="primary" data-testid="prologue-finish" @click="$emit('finish')">
          {{ replay ? '返回标题' : '带上全部物资 · 进入第一房' }}　→
        </button>
        <button v-else-if="!fallen" class="primary" data-testid="prologue-next" @click="$emit('advance')">
          {{ lesson.index === 3 ? '选择战利品' : '前往' + names[lesson.index + 1] }}　→
        </button>
      </footer>
    </article>
  </section>
</template>

<style scoped>
.checkpoint { height:100%; overflow:auto; display:flex; background:linear-gradient(115deg,#071319ed,#091318f5),var(--foam-bg); color:#e8f1f3; }
article { box-sizing:border-box; width:min(680px,96%); margin:auto; padding:clamp(18px,4vw,42px); }
header,footer,.cargo { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
header { color:#9eafb7; font-size:12px; letter-spacing:.12em; justify-content:space-between; }
header b { color:#71dbca; }
ol { display:grid; grid-template-columns:repeat(5,1fr); gap:5px; margin:20px 0 30px; padding:0; list-style:none; }
li { border-top:3px solid #30434e; padding-top:8px; font-size:12px; color:#899da9; }
.done { border-color:#5fbdaf; }
.here { border-color:#edb35b; color:#ffca78; }
h2 { margin:0; font-size:clamp(26px,4vw,38px); letter-spacing:.06em; }
p { line-height:1.8; color:#c4d5dd; margin:10px 0 16px; }
aside { border-left:3px solid #bc8a42; background:#e4b76c0c; padding:14px 18px; margin:16px 0; font-size:14px; }
aside b,small { color:#e7bc78; }
aside p:last-child { margin-bottom:0; }
.cargo span { display:flex; align-items:center; gap:7px; font-size:13px; }
img { width:42px; height:34px; object-fit:contain; }
footer { margin-top:26px; }
button { font:inherit; font-size:14px; padding:10px 14px; border-radius:4px; background:#152530; color:#d5e6ef; border:1px solid #3c5160; cursor:pointer; }
.primary { margin-left:auto; color:#201605; background:#efbc6a; border-color:#ffda99; font-weight:700; }
button:hover { filter:brightness(1.18); }
button:focus-visible { outline:2px solid white; outline-offset:3px; }
</style>
