<script setup lang="ts">
import type {
  EconomyDemoStage,
  PackDemoScenario,
} from '../../packages/modules/depth-combat/engine/demo-presets';

export type DemoLaunchTarget =
  | { kind: 'movement' }
  | { kind: 'drill'; drill: string; extra?: Record<string, string> }
  | { kind: 'pack'; scenario: PackDemoScenario }
  | { kind: 'economy'; stage: EconomyDemoStage };

const emit = defineEmits<{
  (e: 'launch', target: DemoLaunchTarget): void;
  (e: 'exit'): void;
}>();

interface DemoCard {
  code: string;
  title: string;
  priority?: boolean;
  focus: string;
  actions: Array<{ label: string; testid: string; target: DemoLaunchTarget }>;
}

const CARDS: DemoCard[] = [
  {
    code: 'A2',
    title: '04 号货梯 · 实时攻防',
    priority: true,
    focus: '等斧刃闪光再格挡，或在敌人举斧时射击持械手。可以单练三种敌人，也可以直接迎战三人。',
    actions: [
      { label: '手绘持械版', testid: 'demo-launch-sector04-hands', target: { kind: 'drill', drill: 'sector04', extra: { hands: '1' } } },
      { label: '原版目镜', testid: 'demo-launch-sector04', target: { kind: 'drill', drill: 'sector04' } },
    ],
  },
  {
    code: 'A1',
    title: '统一动作基础 · 三敌混合遭遇（推荐试玩）',
    priority: true,
    focus: '100Hz 固定动作状态机 + 双手血条/体力表现 + 弓弩高清材质与自动上弦 + V 切换空手 + 精防反踢处决。',
    actions: [
      { label: '进入三敌混合遭遇', testid: 'demo-launch-action-mixed', target: { kind: 'drill', drill: 'action-mixed' } },
    ],
  },
  {
    code: 'D2',
    title: '近战攻防与节奏（历史专项）',
    focus: '只看挥砍/蓄力重击、双刃准星、空格格挡与精防、E 躲扑抓、F 反踢处决及持枪 V 快击开线。',
    actions: [
      { label: '单挑校准 (1v1)', testid: 'demo-launch-duel', target: { kind: 'drill', drill: 'duel' } },
      { label: '4 敌群战快击', testid: 'demo-launch-crowd4', target: { kind: 'drill', drill: 'crowd' } },
      { label: '6 敌高压群战', testid: 'demo-launch-crowd6', target: { kind: 'drill', drill: 'crowd', extra: { enemies: '6' } } },
      { label: '五区演武场 (Z/X 切区)', testid: 'demo-launch-yard', target: { kind: 'drill', drill: 'yard' } },
    ],
  },
  {
    code: 'D1',
    title: '移动与视角（无敌人）',
    focus: '只看锁鼠转头灵敏度、45° 分区 WASD、Shift 闪避、箱体绕行与走廊空间感。',
    actions: [
      { label: '进入移动与视角 DEMO', testid: 'demo-launch-movement', target: { kind: 'movement' } },
    ],
  },
  {
    code: 'D3',
    title: '弓、弩与枪械射击（4 靶位）',
    focus: '跳过序章直测木弓蓄力、简易弩发射+按 R 上弦、手枪/霰弹收束、破盾与油桶/电箱机关。',
    actions: [
      { label: '弓弩枪械靶场 (Z/X 切靶)', testid: 'demo-launch-ranged', target: { kind: 'drill', drill: 'ranged' } },
      { label: '四枪实战靶场', testid: 'demo-launch-firearms', target: { kind: 'drill', drill: 'firearms' } },
      { label: '部位拆解靶', testid: 'demo-launch-parts', target: { kind: 'drill', drill: 'parts' } },
    ],
  },
  {
    code: 'D4',
    title: '4×4 背包整备与合成（零战斗）',
    focus: '不进战斗，直测 12 格装备栏 + 4×4 主背包 + 地面暂存溢出、免贴边直合、星标连线与修械。',
    actions: [
      { label: '4×4 满包溢出取舍', testid: 'demo-launch-pack-overflow', target: { kind: 'pack', scenario: 'overflow' } },
      { label: '白手首房合成', testid: 'demo-launch-pack-starter', target: { kind: 'pack', scenario: 'starter' } },
      { label: '星标配件连线', testid: 'demo-launch-pack-links', target: { kind: 'pack', scenario: 'links' } },
    ],
  },
  {
    code: 'D5',
    title: '黑市、三路线与撤离决策（零战斗）',
    focus: '30 秒直击高溢价不找零黑市、3 路线变体与风险事件卡、第 5 房撤离 vs 深入面板排布。',
    actions: [
      { label: '黑市以物易物', testid: 'demo-launch-eco-shop', target: { kind: 'economy', stage: 'shop' } },
      { label: '三路线与风险事件', testid: 'demo-launch-eco-route', target: { kind: 'economy', stage: 'route' } },
      { label: '五房撤离结算', testid: 'demo-launch-eco-extract', target: { kind: 'economy', stage: 'extract' } },
    ],
  },
  {
    code: 'D6',
    title: '画面、画风与 HUD 可读性',
    focus: '低速安全靶位，按 1–6 切全武器姿态、按 G 切工业写实/美漫描边，专挑画面与 UI 毛病。',
    actions: [
      { label: '进入画面与 HUD 检视', testid: 'demo-launch-visual', target: { kind: 'drill', drill: 'visual' } },
    ],
  },
];
</script>

<template>
  <div class="dh-root" data-testid="demo-hub">
    <div class="dh-shell">
      <header class="dh-head">
        <div>
          <p class="dh-kicker">SPECTRUM BREACH · 单项检视台（全部复用真实共用引擎）</p>
          <h1>分项 DEMO 诊断中心</h1>
          <p class="dh-lead">每次只打开 1 个单项，花 1–2 分钟说出最硌手的 1–3 点；修完直接作用于正式游戏。</p>
        </div>
        <button type="button" class="dh-back" data-testid="demo-hub-exit" @click="emit('exit')">
          返回正式主标题
        </button>
      </header>

      <div class="dh-grid">
        <article
          v-for="card in CARDS"
          :key="card.code"
          class="dh-card"
          :class="{ 'is-priority': card.priority }"
          :data-testid="`demo-card-${card.code}`"
        >
          <div class="dh-card-top">
            <span class="dh-code">{{ card.code }}</span>
            <h2>{{ card.title }}</h2>
          </div>
          <p class="dh-focus">{{ card.focus }}</p>
          <div class="dh-actions">
            <button
              v-for="act in card.actions"
              :key="act.testid"
              type="button"
              class="dh-btn"
              :class="{ 'is-primary': card.priority && act === card.actions[0] }"
              :data-testid="act.testid"
              @click="emit('launch', act.target)"
            >
              {{ act.label }}
            </button>
          </div>
        </article>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dh-root {
  width: 100%;
  height: 100%;
  overflow: auto;
  background: radial-gradient(circle at 20% 0%, #172133 0%, #070b12 65%);
  color: #e2e8f0;
  padding: 24px;
  box-sizing: border-box;
}

.dh-shell {
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.dh-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}

.dh-kicker {
  margin: 0 0 4px;
  font-size: 11px;
  letter-spacing: 0.08em;
  color: #fbbf24;
}

.dh-head h1 {
  margin: 0 0 6px;
  font-size: 24px;
  color: #f8fafc;
}

.dh-lead {
  margin: 0;
  font-size: 13px;
  color: #94a3b8;
}

.dh-back {
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid rgba(148, 163, 184, 0.35);
  color: #e2e8f0;
  border-radius: 6px;
  padding: 8px 14px;
  font-size: 12px;
  cursor: pointer;
}

.dh-back:hover {
  border-color: #fbbf24;
  color: #fde68a;
}

.dh-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.dh-card {
  background: rgba(11, 17, 29, 0.92);
  border: 1px solid rgba(148, 163, 184, 0.25);
  border-radius: 8px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dh-card.is-priority {
  border-color: rgba(251, 191, 36, 0.72);
  box-shadow: inset 0 0 0 1px rgba(251, 191, 36, 0.22);
  background: rgba(25, 22, 14, 0.9);
}

.dh-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dh-code {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(56, 189, 248, 0.16);
  color: #7dd3fc;
}

.dh-card.is-priority .dh-code {
  background: rgba(251, 191, 36, 0.22);
  color: #fde68a;
}

.dh-card h2 {
  margin: 0;
  font-size: 15px;
  color: #f8fafc;
}

.dh-focus {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: #cbd5e1;
}

.dh-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: auto;
}

.dh-btn {
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.35);
  color: #e2e8f0;
  border-radius: 5px;
  padding: 6px 11px;
  font-size: 12px;
  cursor: pointer;
}

.dh-btn:hover {
  border-color: #fbbf24;
  color: #fde68a;
}

.dh-btn.is-primary {
  background: linear-gradient(180deg, #d97706 0%, #92400e 100%);
  border-color: #fbbf24;
  color: #fff;
  font-weight: 700;
}

@media (max-width: 820px) {
  .dh-grid {
    grid-template-columns: 1fr;
  }
}
</style>
