<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { PuzzleGraphNode, PuzzleGraphReport } from '../types';

const props = defineProps<{
  gameId: string;
}>();

const loading = ref(false);
const graph = ref<PuzzleGraphReport | null>(null);
const mermaidText = ref('');
const copied = ref(false);
const showMermaid = ref(false);
const filterKind = ref<string>('all');
const filterFloor = ref<string>('all');

const KIND_ORDER: Record<PuzzleGraphNode['kind'], number> = {
  room: 0,
  hotspot: 1,
  combine: 1,
  item: 2,
  flag: 3,
  road: 4,
  quest: 5,
};

const KIND_LABELS: Record<PuzzleGraphNode['kind'], string> = {
  room: '房间',
  hotspot: '热点',
  combine: '合成',
  item: '物品',
  flag: '旗标',
  road: '通道',
  quest: '任务',
};

const KIND_COLORS: Record<PuzzleGraphNode['kind'], string> = {
  room: '#60a5fa',
  hotspot: '#f5c462',
  combine: '#c084fc',
  item: '#4ade80',
  flag: '#38bdf8',
  road: '#fb923c',
  quest: '#f472b6',
};

async function fetchGraph() {
  if (!props.gameId) return;
  loading.value = true;
  try {
    const res = await fetch(`/api/games/${encodeURIComponent(props.gameId)}/graph`);
    if (!res.ok) return;
    const data = (await res.json()) as { graph: PuzzleGraphReport; mermaid: string };
    graph.value = data.graph;
    mermaidText.value = data.mermaid;
  } finally {
    loading.value = false;
  }
}

watch(() => props.gameId, () => void fetchGraph());
onMounted(() => void fetchGraph());

const layout = computed(() => {
  const g = graph.value;
  if (!g) return { width: 960, height: 480, nodes: [], edges: [] };

  const columns: PuzzleGraphNode[][] = [[], [], [], [], [], []];
  for (const n of g.nodes) {
    if (filterKind.value !== 'all' && n.kind !== filterKind.value) continue;
    if (filterFloor.value !== 'all' && n.kind === 'room' && n.floor !== filterFloor.value) continue;
    const colIdx = KIND_ORDER[n.kind] ?? 0;
    columns[colIdx].push(n);
  }

  const colWidth = 210;
  const rowHeight = 52;
  const maxRows = Math.max(1, ...columns.map((c) => c.length));
  const width = Math.max(960, columns.length * colWidth + 60);
  const height = Math.max(460, maxRows * rowHeight + 80);

  const posMap = new Map<string, { x: number; y: number }>();
  const placedNodes: Array<PuzzleGraphNode & { x: number; y: number }> = [];

  columns.forEach((col, cIdx) => {
    const x = 30 + cIdx * colWidth;
    col.forEach((node, rIdx) => {
      const y = 44 + rIdx * rowHeight;
      posMap.set(node.id, { x, y });
      placedNodes.push({ ...node, x, y });
    });
  });

  const placedEdges = g.edges
    .map((e) => {
      const from = posMap.get(e.from);
      const to = posMap.get(e.to);
      if (!from || !to) return null;
      return {
        ...e,
        x1: from.x + 150,
        y1: from.y + 18,
        x2: to.x,
        y2: to.y + 18,
      };
    })
    .filter((e): e is NonNullable<typeof e> => e !== null);

  return { width, height, nodes: placedNodes, edges: placedEdges };
});

async function copyMermaid() {
  if (!mermaidText.value) return;
  await navigator.clipboard.writeText(mermaidText.value);
  copied.value = true;
  window.setTimeout(() => {
    copied.value = false;
  }, 1800);
}
</script>

<template>
  <div class="wb-graph-view">
    <div class="wb-stage-toolbar">
      <div style="display: flex; align-items: center; gap: 10px">
        <span v-if="graph">
          房间可达 {{ graph.summary.roomsReachable }}/{{ graph.summary.roomsTotal }} · 物品可取
          {{ graph.summary.itemsObtainable }}/{{ graph.summary.itemsTotal }} · 任务可完成
          {{ graph.summary.questsCompletable }}/{{ graph.summary.questsTotal }}
        </span>
        <span v-if="loading">分析中…</span>
      </div>

      <div style="display: flex; align-items: center; gap: 8px">
        <select v-if="(graph?.floors?.length ?? 0) > 1" v-model="filterFloor" class="wb-select" style="padding: 3px 6px">
          <option value="all">全部楼层</option>
          <option v-for="fl in graph?.floors ?? []" :key="fl.id" :value="fl.id">{{ fl.label }}</option>
        </select>
        <select v-model="filterKind" class="wb-select" style="padding: 3px 6px">
          <option value="all">显示全部节点</option>
          <option value="room">仅房间</option>
          <option value="hotspot">仅热点</option>
          <option value="item">仅物品</option>
          <option value="flag">仅旗标</option>
          <option value="road">仅通道</option>
          <option value="quest">仅任务</option>
        </select>
        <button type="button" class="wb-btn" @click="showMermaid = !showMermaid">
          {{ showMermaid ? '隐藏 Mermaid' : '查看 Mermaid' }}
        </button>
        <button type="button" class="wb-btn" @click="copyMermaid">
          {{ copied ? '已复制 ✓' : '复制 Mermaid' }}
        </button>
        <button type="button" class="wb-btn" @click="fetchGraph">重新分析</button>
      </div>
    </div>

    <div v-if="graph && graph.issues.length > 0" class="wb-graph-issues">
      <div v-for="(issue, idx) in graph.issues" :key="idx" class="wb-graph-issue">
        <strong>[{{ issue.code }}]</strong> {{ issue.message }}
      </div>
    </div>
    <div v-else-if="graph" class="wb-graph-ok">
      ✓ 静态依赖可达性分析通过：全图无死锁、无循环依赖，所有必需道具与关键任务均可正常达成。
    </div>

    <div class="wb-graph-canvas-wrap">
      <svg :width="layout.width" :height="layout.height" class="wb-graph-svg">
        <g v-for="(edge, idx) in layout.edges" :key="idx">
          <line
            :x1="edge.x1"
            :y1="edge.y1"
            :x2="edge.x2"
            :y2="edge.y2"
            stroke="rgba(148, 163, 184, 0.26)"
            stroke-width="1.3"
          />
        </g>
        <g v-for="node in layout.nodes" :key="node.id" :transform="`translate(${node.x}, ${node.y})`">
          <rect
            width="156"
            height="36"
            rx="6"
            :fill="node.reachable ? 'rgba(17, 24, 39, 0.95)' : 'rgba(127, 29, 29, 0.45)'"
            :stroke="node.reachable ? KIND_COLORS[node.kind] : '#f87171'"
            stroke-width="1.5"
          />
          <text x="8" y="14" :fill="KIND_COLORS[node.kind]" font-size="10" font-weight="700">
            {{ KIND_LABELS[node.kind] }}{{ node.floor ? ` · ${node.floor}` : node.crossFloor ? ' · 跨层' : '' }}
          </text>
          <text x="8" y="29" fill="#e5edf8" font-size="11">
            {{ node.label.length > 15 ? `${node.label.slice(0, 15)}…` : node.label }}
          </text>
        </g>
      </svg>
    </div>

    <pre v-if="showMermaid" class="wb-mermaid-box">{{ mermaidText }}</pre>
  </div>
</template>

<style scoped>
.wb-graph-view {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #070a10;
}

.wb-graph-ok {
  padding: 8px 14px;
  background: rgba(16, 185, 129, 0.12);
  color: var(--wb-ok);
  border-bottom: 1px solid rgba(16, 185, 129, 0.25);
  font-size: 12px;
}

.wb-graph-issues {
  padding: 8px 14px;
  background: rgba(248, 113, 113, 0.14);
  color: var(--wb-danger);
  border-bottom: 1px solid rgba(248, 113, 113, 0.35);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.wb-graph-canvas-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 12px;
}

.wb-mermaid-box {
  margin: 0;
  max-height: 220px;
  overflow: auto;
  padding: 12px 14px;
  background: var(--wb-surface);
  border-top: 1px solid var(--wb-border);
  color: var(--wb-cyan);
  font-size: 12px;
}
</style>
