<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import {
  CORRIDOR_ROOMS,
  type CorridorRoomConfig,
  type CorridorRoomId,
} from '../../packages/combat-core/corridor-rooms';
import CombatStageView, {
  type CombatTelemetrySnapshot,
} from '../../packages/modules/depth-combat/components/fps/CombatStageView.vue';
import { resolveSpectrumItemArt } from '../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import {
  CORRIDOR_STYLE_LABELS,
  loadSavedCorridorStyle,
  saveCorridorStyle,
  type CorridorStylePresetId,
  type Ps1ResolutionTier,
} from '../../packages/modules/depth-combat/components/hud/corridor-postfx';
import {
  DRILL_MODES,
  PARTS_DRILL_INDEX,
  SANDBOX_AMMO_IDS,
  SANDBOX_CONSUMABLE_IDS,
  SANDBOX_SCENARIOS,
  SANDBOX_STAR_ATTACHMENTS,
  SANDBOX_WEAPON_GROUPS,
  YARD_DRILL_INDEX,
  buildDrillArena,
  buildSandboxArena,
  cloneScenario,
  createSandboxCatalog,
  encodeScenarioJson,
  parseScenarioJson,
  type SandboxConsumableId,
  type SandboxEnemySource,
  type SandboxRoomSelection,
  type SandboxScenarioConfig,
} from '../../packages/modules/depth-combat/engine/combat-sandbox-adapter';
import { BENCHMARK_SEEDS } from '../../packages/modules/depth-combat/engine/corridor-adapter';
import {
  CORRIDOR_MUTATORS,
  ENEMY_SPECS,
  ROGUELITE_ENEMY_SPECS,
  type ArenaBattleReport,
  type CorridorMutatorId,
  type FpsArenaEngine,
  type RogueliteEnemyId,
} from '../../packages/modules/depth-combat/engine/fps-arena-engine';
import {
  FPS_RUN_PRESETS,
  type FpsRunPresetId,
} from '../../packages/modules/depth-combat/engine/fps-run-catalog';
import type { FpsCaseAmmoId } from '../../packages/modules/depth-combat/engine/fps-weapons';
import { STATIONS, type MeleeYard } from '../../packages/modules/depth-combat/engine/melee-yard';

declare const __RUINALIKE_TEST_HOOK__: boolean | undefined;

const ROOM_OPTIONS: Array<{ id: SandboxRoomSelection; label: string }> = [
  { id: 'narrow_corridor', label: '窄走廊（可撤退）' },
  { id: 'wide_hall', label: '宽大厅（可撤退）' },
  { id: 'junction', label: '交叉口（可撤退）' },
  { id: 'sealed_room', label: '封闭房间（禁撤退）' },
  { id: 'open_corridor', label: '无边界练习廊' },
];

const STYLE_OPTIONS: readonly CorridorStylePresetId[] = ['realistic', 'comic_ink'];
const MUTATOR_OPTIONS: Array<{ id: CorridorMutatorId | ''; label: string }> = [
  { id: '', label: '无词条' },
  ...(Object.keys(CORRIDOR_MUTATORS) as CorridorMutatorId[]).map((id) => ({
    id,
    label: `${CORRIDOR_MUTATORS[id].name}（${CORRIDOR_MUTATORS[id].tag}）`,
  })),
];

const CLASSIC_ENEMY_IDS = Object.keys(ENEMY_SPECS) as Array<keyof typeof ENEMY_SPECS>;
const ROGUELITE_ENEMY_IDS = Object.keys(ROGUELITE_ENEMY_SPECS) as RogueliteEnemyId[];

const AMMO_LABELS: Record<FpsCaseAmmoId, string> = {
  pistol_round: '9mm 弹',
  shell_round: '12G 霰弹',
  heavy_round: '重型穿甲弹',
  arrow: '木箭',
  bolt: '短弩矢',
  piercer: '破甲弩矢',
};

const CONSUMABLE_LABELS: Record<SandboxConsumableId, string> = {
  green_herb: '绿草',
  mixed_herb: '混合草药',
  spray: '急救喷雾',
  flare: '闪光弹',
  one_shot_shield: '一次性护盾',
};

const catalogRef = createSandboxCatalog();
for (const item of Object.values(catalogRef.items)) {
  item.icon = resolveSpectrumItemArt(item.id, item.name);
}

const urlParams = new URLSearchParams(location.search);
const initialDrillParam = urlParams.get('drill');
const initialScenarioParam = urlParams.get('scenario');
const initialSeedParam = Number(urlParams.get('seed'));
const initialRoomParam = urlParams.get('room');
const initialMeleeKit = urlParams.get('kit') === 'melee';

const drillNameMap = new Map<string, number>([
  ['1v1', 0],
  ['melee', 1],
  ['grab', 2],
  ['axe', 3],
  ['squad', 4],
  ['last-guard', 5],
  ['parts', 6],
  ['firearms', 7],
  ['loading', 8],
  ['yard', YARD_DRILL_INDEX],
]);

const appMode = ref<'sandbox' | 'drill'>(initialDrillParam !== null ? 'drill' : 'sandbox');
const drawerOpen = ref(false);
const drawerTab = ref<'loadout' | 'encounter' | 'json'>('loadout');
const telemetryOpen = ref(true);
const stageMouseMode = ref('waiting');
const stagePaused = ref(false);

const savedStyle = loadSavedCorridorStyle();
const renderStyle = ref<CorridorStylePresetId>(
  STYLE_OPTIONS.includes(savedStyle.preset) ? savedStyle.preset : 'realistic',
);
const ps1Tier = ref<Ps1ResolutionTier>(savedStyle.ps1Tier);

const initialScenario = cloneScenario(
  SANDBOX_SCENARIOS.find((s) => s.id === initialScenarioParam) ?? SANDBOX_SCENARIOS[0],
);
if (Number.isInteger(initialSeedParam) && initialSeedParam > 0) {
  initialScenario.seed = initialSeedParam;
}

const scenario = ref<SandboxScenarioConfig>(initialScenario);
const drillMode = ref<number>(
  initialDrillParam !== null ? (drillNameMap.get(initialDrillParam) ?? 0) : YARD_DRILL_INDEX,
);
const drillRoomId = ref<CorridorRoomId | ''>(
  initialRoomParam && Object.hasOwn(CORRIDOR_ROOMS, initialRoomParam)
    ? (initialRoomParam as CorridorRoomId)
    : '',
);
const drillMeleeKit = ref(initialMeleeKit);

const activeArena = shallowRef<FpsArenaEngine>(null as unknown as FpsArenaEngine);
const activeWaveLabel = ref('');
const activeRoomConfig = shallowRef<CorridorRoomConfig | undefined>(undefined);
const activeRoomId = ref<CorridorRoomId | undefined>(undefined);
const activeYard = shallowRef<MeleeYard | undefined>(undefined);
const activeEnemyClamp = ref<'slash-heavy' | 'grab-only' | undefined>(undefined);
const activeModLinks = ref<string[]>([]);
const unplacedWarnings = ref<string[]>([]);
const runRevision = ref(0);

const latestReport = shallowRef<ArenaBattleReport | null>(null);
const partsResult = ref('');
const previousPartsResult = ref('');
const roomResult = ref('');
const telemetry = shallowRef<CombatTelemetrySnapshot | null>(null);

const selectedAddModId = ref(SANDBOX_STAR_ATTACHMENTS[0]);
const selectedAddModTarget = ref('');
const selectedAddEnemySource = ref<SandboxEnemySource>('roguelite');
const selectedAddEnemySpec = ref<RogueliteEnemyId>('infected');
const jsonDraft = ref('');
const jsonStatus = ref('');

const stageRef = ref<InstanceType<typeof CombatStageView> | null>(null);

function itemName(id: string): string {
  return catalogRef.items[id]?.name ?? id;
}

function enemyName(source: SandboxEnemySource, id: RogueliteEnemyId): string {
  if (source === 'classic' && Object.hasOwn(ENEMY_SPECS, id)) {
    return ENEMY_SPECS[id as keyof typeof ENEMY_SPECS].name;
  }
  return ROGUELITE_ENEMY_SPECS[id]?.name ?? id;
}

function launchSandbox(keepDrawer = false): void {
  appMode.value = 'sandbox';
  latestReport.value = null;
  roomResult.value = '';
  partsResult.value = '';
  activeYard.value = undefined;
  activeEnemyClamp.value = undefined;
  const built = buildSandboxArena(scenario.value, catalogRef);
  activeArena.value = built.arena;
  activeWaveLabel.value = built.wave.label;
  activeRoomConfig.value = built.room;
  activeRoomId.value = scenario.value.roomId === 'open_corridor' ? undefined : scenario.value.roomId;
  activeModLinks.value = built.activeModLinks;
  unplacedWarnings.value = built.unplacedIds;
  runRevision.value++;
  if (!selectedAddModTarget.value || !scenario.value.loadout.weapons.some((w) => w.id === selectedAddModTarget.value)) {
    selectedAddModTarget.value = scenario.value.loadout.weapons[0]?.id ?? '';
  }
  if (!keepDrawer) drawerOpen.value = false;
}

function launchDrill(mode = drillMode.value, station = 0, keepResources = false): void {
  appMode.value = 'drill';
  drillMode.value = mode;
  latestReport.value = null;
  roomResult.value = '';
  if (partsResult.value) previousPartsResult.value = partsResult.value;
  partsResult.value = '';
  const prev = activeYard.value && mode === YARD_DRILL_INDEX ? activeArena.value : undefined;
  const carryOver =
    keepResources && prev
      ? {
          slot: prev.activeSlotIndex,
          stamina: prev.stamina,
          knife: prev.knifeReserve,
          gearDurability: new Map(prev.board.placed.map((item) => [item.id, item.durability])),
        }
      : undefined;
  const built = buildDrillArena(mode, {
    station,
    roomId: drillRoomId.value || undefined,
    meleeKit: drillMeleeKit.value,
    catalog: createSandboxCatalog(7, 5),
    carryOver,
  });
  for (const item of Object.values(built.arena.board.itemsById)) {
    item.icon = resolveSpectrumItemArt(item.id, item.name);
  }
  activeArena.value = built.arena;
  activeWaveLabel.value = built.wave.label;
  activeRoomConfig.value = built.room;
  activeRoomId.value = drillRoomId.value || undefined;
  activeYard.value = built.yard;
  activeEnemyClamp.value = built.enemyAttackClamp;
  activeModLinks.value = [...built.arena.activeModLinks];
  unplacedWarnings.value = [];
  runRevision.value++;
  drawerOpen.value = false;
}

function restartCurrent(newSeed = false): void {
  if (appMode.value === 'drill') {
    launchDrill(drillMode.value, activeYard.value?.index ?? 0, false);
    return;
  }
  if (newSeed) {
    scenario.value.seed = Math.floor(1 + Math.random() * 9999);
  }
  launchSandbox(false);
}

function refillResourcesInPlace(): void {
  const c = activeArena.value;
  if (!c || c.outcome) return;
  c.hp = c.maxHp;
  c.stamina = c.maxStamina;
  if (!c.slots.some(slot => slot.key === 'unarmed')) c.knife = c.maxKnife;
  for (const pool of Object.values(c.ammoPools)) {
    pool.mag = pool.magMax;
  }
  for (const item of c.board.placed) {
    if (item.durability !== undefined) item.durability = Math.max(item.durability, 30);
  }
  c.syncFromBoard();
}

function selectScenarioPreset(id: string): void {
  const found = SANDBOX_SCENARIOS.find((s) => s.id === id);
  if (!found) return;
  scenario.value = cloneScenario(found);
  launchSandbox(true);
}

function applyRunPresetLoadout(presetId: FpsRunPresetId): void {
  const preset = FPS_RUN_PRESETS.find((p) => p.id === presetId);
  if (!preset) return;
  const weapons: Array<{ id: string }> = [];
  const attachments: Array<{ modId: string; targetWeaponId: string }> = [];
  const ammo: Partial<Record<FpsCaseAmmoId, number>> = {};
  const consumables: Partial<Record<SandboxConsumableId, number>> = {};
  for (const entry of preset.placed) {
    const def = catalogRef.items[entry.id];
    if (!def) continue;
    if (def.type === 'weapon' || entry.id === 'combat_knife') {
      weapons.push({ id: entry.id });
    } else if (SANDBOX_AMMO_IDS.includes(entry.id as FpsCaseAmmoId)) {
      const k = entry.id as FpsCaseAmmoId;
      ammo[k] = (ammo[k] ?? 0) + (def.stackLimit ?? 1);
    } else if (SANDBOX_CONSUMABLE_IDS.includes(entry.id as SandboxConsumableId)) {
      const k = entry.id as SandboxConsumableId;
      consumables[k] = (consumables[k] ?? 0) + 1;
    } else if (SANDBOX_STAR_ATTACHMENTS.includes(entry.id)) {
      attachments.push({ modId: entry.id, targetWeaponId: weapons[weapons.length - 1]?.id ?? '' });
    }
  }
  scenario.value.loadout = {
    ...scenario.value.loadout,
    presetId,
    weapons,
    knife: scenario.value.loadout.weapons.length ? scenario.value.loadout.knife : 60,
    attachments: attachments.filter((a) => a.targetWeaponId),
    ammo,
    consumables,
    fieldEquipment: false,
  };
  launchSandbox(true);
}

function toggleWeapon(weaponId: string): void {
  scenario.value.loadout.presetId = undefined;
  const list = scenario.value.loadout.weapons;
  const idx = list.findIndex((w) => w.id === weaponId);
  if (idx >= 0) {
    list.splice(idx, 1);
    scenario.value.loadout.attachments = scenario.value.loadout.attachments.filter(
      (a) => a.targetWeaponId !== weaponId,
    );
  } else {
    if (weaponId === 'combat_knife' && scenario.value.loadout.knife === 0) {
      scenario.value.loadout.knife = 60;
    }
    list.push({ id: weaponId });
    if (weaponId === 'bow' || weaponId === 'crossbow' || weaponId === 'simple_knife') {
      scenario.value.loadout.fieldEquipment = true;
    }
    if (weaponId === 'bow' && !(scenario.value.loadout.ammo.arrow ?? 0)) {
      scenario.value.loadout.ammo.arrow = 10;
    } else if (weaponId === 'crossbow' && !(scenario.value.loadout.ammo.bolt ?? 0)) {
      scenario.value.loadout.ammo.bolt = 8;
    } else if ((weaponId === 'sls_pistol' || weaponId === 'vector_smg') && !(scenario.value.loadout.ammo.pistol_round ?? 0)) {
      scenario.value.loadout.ammo.pistol_round = 20;
    } else if (weaponId === 'm870_shotgun' && !(scenario.value.loadout.ammo.shell_round ?? 0)) {
      scenario.value.loadout.ammo.shell_round = 10;
    } else if ((weaponId === 'm24_sniper' || weaponId === 'm14_dmr' || weaponId === 'm79_launcher') && !(scenario.value.loadout.ammo.heavy_round ?? 0)) {
      scenario.value.loadout.ammo.heavy_round = 10;
    }
  }
  selectedAddModTarget.value = list[0]?.id ?? '';
  launchSandbox(true);
}

function addAttachmentBinding(): void {
  if (!selectedAddModId.value || !selectedAddModTarget.value) return;
  scenario.value.loadout.presetId = undefined;
  scenario.value.loadout.attachments.push({
    modId: selectedAddModId.value,
    targetWeaponId: selectedAddModTarget.value,
  });
  launchSandbox(true);
}

function removeAttachmentBinding(index: number): void {
  scenario.value.loadout.presetId = undefined;
  scenario.value.loadout.attachments.splice(index, 1);
  launchSandbox(true);
}

function addEnemy(): void {
  scenario.value.enemies.push({
    specId: selectedAddEnemySpec.value,
    source: selectedAddEnemySource.value,
    distance: 6.5,
  });
  launchSandbox(true);
}

function removeEnemy(index: number): void {
  if (scenario.value.enemies.length <= 1) return;
  scenario.value.enemies.splice(index, 1);
  launchSandbox(true);
}

function addProp(kind: 'barrel' | 'electric_box'): void {
  scenario.value.props.push({
    kind,
    distance: 6.5,
    lane: scenario.value.props.length % 2 === 0 ? 1 : -1,
  });
  launchSandbox(true);
}

function removeProp(index: number): void {
  scenario.value.props.splice(index, 1);
  launchSandbox(true);
}

function openJsonTab(): void {
  drawerTab.value = 'json';
  jsonDraft.value = encodeScenarioJson(scenario.value);
  jsonStatus.value = '';
}

function applyJsonDraft(): void {
  try {
    scenario.value = parseScenarioJson(jsonDraft.value);
    jsonStatus.value = '已应用自定义 JSON 配置';
    launchSandbox(true);
  } catch (err) {
    jsonStatus.value = `解析失败：${err instanceof Error ? err.message : String(err)}`;
  }
}

async function copyText(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    jsonStatus.value = `已复制${label}到剪贴板`;
  } catch {
    jsonStatus.value = `剪贴板不可用，请手动复制上方${label}`;
  }
}

function copyScenarioAndReport(): void {
  const payload = JSON.stringify(
    {
      scenario: scenario.value,
      report: latestReport.value,
    },
    null,
    2,
  );
  jsonDraft.value = payload;
  void copyText(payload, '配置与战报');
}

function onStyleChange(payload: { preset: CorridorStylePresetId; ps1Tier: Ps1ResolutionTier }): void {
  renderStyle.value = payload.preset;
  ps1Tier.value = payload.ps1Tier;
  saveCorridorStyle(payload.preset, payload.ps1Tier);
}

function onStageOutcome(payload: {
  outcome: 'victory' | 'defeated' | 'evacuated';
  report: ArenaBattleReport;
}): void {
  if (appMode.value === 'drill') {
    if (drillMode.value === PARTS_DRILL_INDEX) {
      const c = activeArena.value;
      const result = payload.outcome === 'victory' ? '击杀' : '倒下';
      partsResult.value = `${result} · ${c.stats.shotsFired} 发 · 失血 ${c.stats.damageTaken} · ${(c.elapsedMs / 1000).toFixed(1)} 秒`;
      return;
    }
    if (activeRoomConfig.value && (payload.outcome === 'evacuated' || payload.outcome === 'victory')) {
      roomResult.value =
        payload.outcome === 'victory'
          ? '已通过房间'
          : '已撤退 · 残敌 ' + (payload.report.remainingEnemies?.length ?? 0) + ' 人';
      return;
    }
    launchDrill(drillMode.value, activeYard.value?.index ?? 0, false);
    return;
  }
  latestReport.value = payload.report;
}

function onYardAction(action: 'prev' | 'next' | 'reset-targets' | 'reset-all'): void {
  const currentStation = activeYard.value?.index ?? 0;
  const step = action === 'prev' ? -1 : action === 'next' ? 1 : 0;
  const nextStation = (currentStation + step + STATIONS.length) % STATIONS.length;
  launchDrill(YARD_DRILL_INDEX, nextStation, action !== 'reset-all');
}

function toggleDrawer(): void {
  drawerOpen.value = !drawerOpen.value;
  if (drawerOpen.value) {
    stageRef.value?.releasePointer();
    if (drawerTab.value === 'json') jsonDraft.value = encodeScenarioJson(scenario.value);
  }
}

function onGlobalKeyDown(e: KeyboardEvent): void {
  if (e.repeat) return;
  if (e.code === 'F2') {
    e.preventDefault();
    toggleDrawer();
  } else if (e.code === 'F3') {
    e.preventDefault();
    telemetryOpen.value = !telemetryOpen.value;
  } else if (e.code === 'F4') {
    e.preventDefault();
    restartCurrent(false);
  }
}

const stageOutcomePolicy = computed<'emit' | 'stay' | 'drill-auto'>(() => {
  if (appMode.value === 'sandbox') return 'stay';
  if (drillMode.value === PARTS_DRILL_INDEX || Boolean(activeRoomConfig.value && !activeYard.value)) {
    return 'stay';
  }
  return 'drill-auto';
});

const hasShieldActive = computed(() => {
  void runRevision.value;
  return activeArena.value?.board.placed.some((i) => i.id === 'one_shot_shield') ?? false;
});

const stageVisibleToolbar = computed(
  () => stageMouseMode.value !== 'locked' || drawerOpen.value || stagePaused.value || Boolean(latestReport.value),
);

const availableEnemyIds = computed(() =>
  selectedAddEnemySource.value === 'classic' ? CLASSIC_ENEMY_IDS : ROGUELITE_ENEMY_IDS,
);

// Initialize default encounter immediately before first render
if (appMode.value === 'drill') {
  launchDrill(drillMode.value, 0, false);
} else {
  launchSandbox(false);
}

const debugHost = window as unknown as Record<string, unknown>;
const enableTestHook = typeof __RUINALIKE_TEST_HOOK__ === 'undefined' || __RUINALIKE_TEST_HOOK__;

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeyDown);
  if (enableTestHook) {
    debugHost.__combatSandboxDebug = () => {
      const stageDebug = stageRef.value?.getCombatDebugState();
      return {
        appMode: appMode.value,
        scenarioId: scenario.value.id,
        scenarioName: scenario.value.name,
        seed: scenario.value.seed,
        roomId: appMode.value === 'sandbox' ? scenario.value.roomId : activeRoomId.value ?? 'open_corridor',
        restrainedTorsoPush: scenario.value.restrainedTorsoPush,
        drillMode: appMode.value === 'drill' ? drillMode.value : null,
        drawerOpen: drawerOpen.value,
        telemetryOpen: telemetryOpen.value,
        activeModLinks: activeModLinks.value,
        unplacedWarnings: unplacedWarnings.value,
        latestReport: latestReport.value,
        telemetry: telemetry.value,
        ...stageDebug,
      };
    };
    debugHost.render_game_to_text = () =>
      JSON.stringify((debugHost.__combatSandboxDebug as () => unknown)());
    debugHost.advanceTime = (ms: number) => {
      stageRef.value?.advanceTime(ms);
    };
  }
});

onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKeyDown);
});
</script>

<template>
  <div class="cs-root" data-testid="combat-sandbox-root">
    <!-- Top Compact Polishing Bar -->
    <header
      class="cs-topbar"
      :class="{ 'is-dim': !stageVisibleToolbar }"
      data-testid="sandbox-topbar"
      @mousedown.stop
    >
      <div class="cs-brand">
        <span class="cs-dot" />
        <strong>COMBAT FOCUS</strong>
        <small>纯战斗打磨工作台</small>
      </div>

      <div class="cs-mode-switch">
        <button
          type="button"
          class="cs-pill-btn"
          :class="{ 'is-active': appMode === 'sandbox' }"
          data-testid="mode-sandbox"
          @click="launchSandbox(false)"
        >
          自由打磨
        </button>
        <button
          type="button"
          class="cs-pill-btn"
          :class="{ 'is-active': appMode === 'drill' }"
          data-testid="mode-drill"
          @click="launchDrill(drillMode)"
        >
          专项演练 / 演武场
        </button>
      </div>

      <div v-if="appMode === 'sandbox'" class="cs-quick-select">
        <select
          :value="scenario.id"
          class="cs-select"
          data-testid="scenario-select"
          @change="selectScenarioPreset(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="s in SANDBOX_SCENARIOS" :key="s.id" :value="s.id">
            {{ s.tag }} · {{ s.name }}
          </option>
        </select>
      </div>
      <div v-else class="cs-quick-select">
        <select
          :value="drillMode"
          class="cs-select"
          data-testid="drill-select"
          @change="launchDrill(Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-for="(label, idx) in DRILL_MODES" :key="label" :value="idx">
            {{ idx + 1 }}. {{ label }}
          </option>
        </select>
        <select
          v-model="drillRoomId"
          class="cs-select"
          data-testid="drill-room-select"
          @change="launchDrill(drillMode)"
        >
          <option value="">默认走廊</option>
          <option value="narrow_corridor">窄走廊</option>
          <option value="wide_hall">宽大厅</option>
          <option value="junction">交叉口</option>
          <option value="sealed_room">封闭房间</option>
        </select>
      </div>

      <div class="cs-actions">
        <button
          type="button"
          class="cs-btn"
          data-testid="btn-restart-same-seed"
          @click="restartCurrent(false)"
        >
          同种子重开 (F4)
        </button>
        <button
          v-if="appMode === 'sandbox'"
          type="button"
          class="cs-btn"
          data-testid="btn-restart-random-seed"
          @click="restartCurrent(true)"
        >
          随机种子 #{{ scenario.seed }}
        </button>
        <button
          type="button"
          class="cs-btn"
          data-testid="btn-refill"
          @click="refillResourcesInPlace"
        >
          满血满弹
        </button>
        <button
          v-if="appMode === 'sandbox'"
          type="button"
          class="cs-btn"
          :class="{ 'is-active': drawerOpen }"
          data-testid="btn-toggle-drawer"
          @click="toggleDrawer"
        >
          配置抽屉 (F2)
        </button>
        <button
          type="button"
          class="cs-btn"
          :class="{ 'is-active': telemetryOpen }"
          data-testid="btn-toggle-telemetry"
          @click="telemetryOpen = !telemetryOpen"
        >
          遥测 (F3)
        </button>
      </div>
    </header>

    <!-- Main Full-Viewport Combat Stage -->
    <main class="cs-main">
      <CombatStageView
        ref="stageRef"
        :arena="activeArena"
        :wave-label="activeWaveLabel"
        :room-config="activeRoomConfig"
        :room-id="activeRoomId"
        :show-room-plan="Boolean(activeRoomConfig)"
        :render-style="renderStyle"
        :ps1-tier="ps1Tier"
        :outcome-policy="stageOutcomePolicy"
        :complete-on-cleared="appMode === 'sandbox' && scenario.roomId !== 'open_corridor'"
        :drill="appMode === 'drill'"
        :drill-mode="drillMode"
        :drill-modes="DRILL_MODES"
        :enemy-attack-clamp="activeEnemyClamp"
        :parts-result="partsResult"
        :previous-parts-result="previousPartsResult"
        :room-result="roomResult"
        :has-shield-active="hasShieldActive"
        :telemetry-enabled="telemetryOpen"
        @outcome="onStageOutcome"
        @style-change="onStyleChange"
        @select-drill="(i) => launchDrill(i)"
        @yard-action="onYardAction"
        @restart-requested="restartCurrent(false)"
        @telemetry="(snap) => (telemetry = snap)"
        @pause-change="(p) => (stagePaused = p)"
        @mouse-mode-change="(m) => (stageMouseMode = m)"
      >
        <template #stage-overlay>
          <!-- Live Combat Telemetry Overlay -->
          <aside
            v-if="telemetryOpen && telemetry && !latestReport"
            class="cs-telemetry"
            data-testid="sandbox-telemetry"
          >
            <div class="cs-tel-head">
              <strong>实时遥测</strong>
              <span>{{ telemetry.fps }} FPS · {{ telemetry.elapsedSec.toFixed(1) }}s</span>
            </div>
            <div class="cs-tel-grid">
              <span>武器</span>
              <b>{{ telemetry.weaponName }}</b>
              <span>举枪 / 收束</span>
              <b>{{ Math.round(telemetry.adsProgress * 100) }}% / {{ Math.round(telemetry.focusProgress * 100) }}%</b>
              <span>散布 / 换弹</span>
              <b>{{ telemetry.spread }}° · {{ telemetry.reloading ? '换弹中' : '就绪' }}</b>
              <span>生命 / 体力</span>
              <b>{{ telemetry.hp }}/{{ telemetry.maxHp }} · {{ telemetry.stamina }}/{{ telemetry.maxStamina }}</b>
              <span>防御态</span>
              <b>
                {{
                  telemetry.guardHeld
                    ? '举防'
                    : telemetry.defenseLocked
                      ? '防闪锁'
                      : telemetry.guardBrokenMs > 0
                        ? `踉跄 ${telemetry.guardBrokenMs}ms`
                        : '自由'
                }}
              </b>
              <span>位置 / 朝向</span>
              <b>
                x={{ telemetry.playerPos.x }} z={{ telemetry.playerPos.z }} · {{ telemetry.playerPos.yaw }}°
              </b>
            </div>
            <div v-if="telemetry.nearestEnemy" class="cs-tel-enemy">
              <div class="cs-tel-subhead">
                <span>最近敌 · {{ telemetry.nearestEnemy.name }}</span>
                <b>{{ telemetry.nearestEnemy.distance }}m</b>
              </div>
              <div class="cs-tel-grid">
                <span>血 / 架势</span>
                <b>
                  {{ telemetry.nearestEnemy.hp }}/{{ telemetry.nearestEnemy.maxHp }} ·
                  {{ telemetry.nearestEnemy.stance }}/{{ telemetry.nearestEnemy.maxStance }}
                </b>
                <span>AI / 前摇</span>
                <b>
                  {{ telemetry.nearestEnemy.aiState }}
                  <em v-if="telemetry.nearestEnemy.chargeMs > 0">
                    ({{ telemetry.nearestEnemy.chargeMs }}ms)
                  </em>
                </b>
              </div>
              <div class="cs-tel-tags">
                <span v-if="telemetry.nearestEnemy.parryWindow" class="cs-tag is-parry">精防黄窗 ON</span>
                <span v-if="telemetry.nearestEnemy.counterWindowMs > 0" class="cs-tag is-counter">
                  反击窗 {{ telemetry.nearestEnemy.counterWindowMs }}ms
                </span>
                <span v-if="appMode === 'sandbox' && scenario.restrainedTorsoPush" class="cs-tag">
                  P2R 击退收紧
                </span>
              </div>
            </div>
            <ul v-if="telemetry.recentEvents.length" class="cs-tel-log">
              <li v-for="(ev, idx) in telemetry.recentEvents.slice(-5)" :key="idx">
                <span>{{ ev.timeSec.toFixed(1) }}s</span>
                <b>{{ ev.label }}</b>
                <em v-if="ev.dmg">-{{ ev.dmg }}</em>
              </li>
            </ul>
          </aside>
        </template>

        <template #pause-extra="{ resume }">
          <div class="cs-pause-tools">
            <button type="button" class="cs-btn" @click="restartCurrent(false)">
              同种子重开 (F4)
            </button>
            <button
              v-if="appMode === 'sandbox'"
              type="button"
              class="cs-btn"
              @click="
                resume();
                drawerOpen = true;
              "
            >
              打开参数配置抽屉 (F2)
            </button>
          </div>
        </template>
      </CombatStageView>

      <!-- Collapsible Sandbox Configuration Drawer -->
      <aside
        v-if="appMode === 'sandbox' && drawerOpen"
        class="cs-drawer"
        data-testid="sandbox-drawer"
        @mousedown.stop
      >
        <div class="cs-drawer-head">
          <div>
            <h2>战斗配置抽屉</h2>
            <p>{{ scenario.name }} · 种子 #{{ scenario.seed }}</p>
          </div>
          <button type="button" class="cs-btn" @click="drawerOpen = false">收起 (F2)</button>
        </div>

        <div class="cs-tabs">
          <button
            type="button"
            class="cs-tab"
            :class="{ 'is-active': drawerTab === 'loadout' }"
            data-testid="tab-loadout"
            @click="drawerTab = 'loadout'"
          >
            快捷配装
          </button>
          <button
            type="button"
            class="cs-tab"
            :class="{ 'is-active': drawerTab === 'encounter' }"
            data-testid="tab-encounter"
            @click="drawerTab = 'encounter'"
          >
            敌群与空间
          </button>
          <button
            type="button"
            class="cs-tab"
            :class="{ 'is-active': drawerTab === 'json' }"
            data-testid="tab-json"
            @click="openJsonTab"
          >
            JSON 快照
          </button>
        </div>

        <!-- TAB 1: LOADOUT -->
        <div v-if="drawerTab === 'loadout'" class="cs-drawer-body">
          <section class="cs-block">
            <h3>快速套用官方流派</h3>
            <div class="cs-chip-row">
              <button
                v-for="preset in FPS_RUN_PRESETS"
                :key="preset.id"
                type="button"
                class="cs-chip"
                :class="{ 'is-active': scenario.loadout.presetId === preset.id }"
                :data-testid="`preset-loadout-${preset.id}`"
                @click="applyRunPresetLoadout(preset.id)"
              >
                {{ preset.name }}
              </button>
            </div>
          </section>

          <section class="cs-block">
            <h3>武器选择（点击即切换生效）</h3>
            <div v-for="group in SANDBOX_WEAPON_GROUPS" :key="group.label" class="cs-group">
              <small>{{ group.label }}</small>
              <div class="cs-chip-row">
                <button
                  v-for="wid in group.ids"
                  :key="wid"
                  type="button"
                  class="cs-chip"
                  :class="{ 'is-active': scenario.loadout.weapons.some((w) => w.id === wid) }"
                  :data-testid="`weapon-toggle-${wid}`"
                  @click="toggleWeapon(wid)"
                >
                  {{ itemName(wid) }}
                </button>
              </div>
            </div>
          </section>

          <section class="cs-block">
            <h3>星标配件自动绑定（走真实 AttacheCaseBoard 星标判定）</h3>
            <div class="cs-inline-form">
              <select v-model="selectedAddModId" class="cs-select" data-testid="mod-select">
                <option v-for="mid in SANDBOX_STAR_ATTACHMENTS" :key="mid" :value="mid">
                  {{ itemName(mid) }}
                </option>
              </select>
              <select v-model="selectedAddModTarget" class="cs-select" data-testid="mod-target-select">
                <option v-for="w in scenario.loadout.weapons" :key="w.id" :value="w.id">
                  → {{ itemName(w.id) }}
                </option>
              </select>
              <button type="button" class="cs-btn is-primary" data-testid="btn-add-mod" @click="addAttachmentBinding">
                挂载
              </button>
            </div>
            <div v-if="scenario.loadout.attachments.length" class="cs-binding-list">
              <div
                v-for="(b, idx) in scenario.loadout.attachments"
                :key="`${b.modId}-${b.targetWeaponId}-${idx}`"
                class="cs-binding-item"
              >
                <span>★ {{ itemName(b.modId) }} → {{ itemName(b.targetWeaponId) }}</span>
                <button type="button" class="cs-mini-del" @click="removeAttachmentBinding(idx)">移除</button>
              </div>
            </div>
            <div class="cs-active-links" data-testid="active-mod-links">
              <span v-for="(link, idx) in activeModLinks" :key="idx" class="cs-link-badge">{{ link }}</span>
              <small v-if="!activeModLinks.length">当前无生效星标连线</small>
            </div>
            <p v-if="unplacedWarnings.length" class="cs-warn">
              未装配项：{{ unplacedWarnings.join(', ') }}
            </p>
          </section>

          <section class="cs-block">
            <h3>弹药与补给</h3>
            <div class="cs-num-grid">
              <label v-for="aid in SANDBOX_AMMO_IDS" :key="aid">
                <span>{{ AMMO_LABELS[aid] }}</span>
                <input
                  type="number"
                  min="0"
                  max="200"
                  :value="scenario.loadout.ammo[aid] ?? 0"
                  @change="
                    scenario.loadout.presetId = undefined;
                    scenario.loadout.ammo[aid] = Math.max(0, Number(($event.target as HTMLInputElement).value) || 0);
                    launchSandbox(true);
                  "
                />
              </label>
            </div>
            <div class="cs-num-grid" style="margin-top: 8px">
              <label v-for="cid in SANDBOX_CONSUMABLE_IDS" :key="cid">
                <span>{{ CONSUMABLE_LABELS[cid] }}</span>
                <input
                  type="number"
                  min="0"
                  max="5"
                  :value="scenario.loadout.consumables[cid] ?? 0"
                  @change="
                    scenario.loadout.presetId = undefined;
                    scenario.loadout.consumables[cid] = Math.max(0, Number(($event.target as HTMLInputElement).value) || 0);
                    launchSandbox(true);
                  "
                />
              </label>
            </div>
            <div class="cs-num-grid" style="margin-top: 8px">
              <label>
                <span>生命</span>
                <input
                  v-model.number="scenario.loadout.hp"
                  type="number"
                  min="1"
                  max="300"
                  @change="launchSandbox(true)"
                />
              </label>
              <label v-if="scenario.loadout.weapons.length">
                <span>刀耐久</span>
                <input
                  v-model.number="scenario.loadout.knife"
                  type="number"
                  min="0"
                  max="120"
                  @change="launchSandbox(true)"
                />
              </label>
              <label class="cs-check">
                <input
                  v-model="scenario.loadout.fieldEquipment"
                  type="checkbox"
                  @change="launchSandbox(true)"
                />
                <span>野战弓弩模式</span>
              </label>
            </div>
          </section>
        </div>

        <!-- TAB 2: ENCOUNTER & SPACE -->
        <div v-else-if="drawerTab === 'encounter'" class="cs-drawer-body">
          <section class="cs-block">
            <h3>房间、词条与规则开关</h3>
            <div class="cs-field-stack">
              <label>
                <span>房型</span>
                <select
                  v-model="scenario.roomId"
                  class="cs-select"
                  data-testid="room-select"
                  @change="launchSandbox(true)"
                >
                  <option v-for="r in ROOM_OPTIONS" :key="r.id" :value="r.id">{{ r.label }}</option>
                </select>
              </label>
              <label>
                <span>走廊词条</span>
                <select
                  :value="scenario.mutator ?? ''"
                  class="cs-select"
                  data-testid="mutator-select"
                  @change="
                    const v = ($event.target as HTMLSelectElement).value;
                    scenario.mutator = v ? (v as CorridorMutatorId) : undefined;
                    launchSandbox(true);
                  "
                >
                  <option v-for="m in MUTATOR_OPTIONS" :key="m.id" :value="m.id">{{ m.label }}</option>
                </select>
              </label>
              <label class="cs-check">
                <input
                  v-model="scenario.restrainedTorsoPush"
                  type="checkbox"
                  data-testid="toggle-restrained-push"
                  @change="launchSandbox(true)"
                />
                <span>P2R 躯干击退收紧（勾选=削弱普通枪弹躯干击退与硬直）</span>
              </label>
              <div class="cs-seed-bar">
                <span>种子</span>
                <input
                  v-model.number="scenario.seed"
                  type="number"
                  min="1"
                  class="cs-seed-input"
                  @change="launchSandbox(true)"
                />
                <button
                  v-for="s in BENCHMARK_SEEDS"
                  :key="s"
                  type="button"
                  class="cs-chip"
                  :class="{ 'is-active': scenario.seed === s }"
                  @click="
                    scenario.seed = s;
                    launchSandbox(true);
                  "
                >
                  #{{ s }}
                </button>
              </div>
            </div>
          </section>

          <section class="cs-block">
            <h3>敌群编排（倍率仅作用于本局，不改全局常量）</h3>
            <div class="cs-inline-form">
              <select
                v-model="selectedAddEnemySource"
                class="cs-select"
                @change="selectedAddEnemySpec = availableEnemyIds[0]"
              >
                <option value="roguelite">P2R 表</option>
                <option value="classic">经典表</option>
              </select>
              <select v-model="selectedAddEnemySpec" class="cs-select" data-testid="enemy-spec-select">
                <option v-for="eid in availableEnemyIds" :key="eid" :value="eid">
                  {{ enemyName(selectedAddEnemySource, eid) }}
                </option>
              </select>
              <button type="button" class="cs-btn is-primary" data-testid="btn-add-enemy" @click="addEnemy">
                添加敌人
              </button>
            </div>

            <div class="cs-enemy-rows">
              <div v-for="(enemy, idx) in scenario.enemies" :key="idx" class="cs-enemy-card">
                <div class="cs-enemy-head">
                  <strong>
                    E{{ idx + 1 }} · {{ enemyName(enemy.source, enemy.specId) }}
                    <small>({{ enemy.source }})</small>
                  </strong>
                  <button type="button" class="cs-mini-del" @click="removeEnemy(idx)">删除</button>
                </div>
                <div class="cs-enemy-nums">
                  <label>
                    <span>距离m</span>
                    <input
                      v-model.number="enemy.distance"
                      type="number"
                      step="0.5"
                      min="2"
                      max="16"
                      @change="launchSandbox(true)"
                    />
                  </label>
                  <label>
                    <span>血量×</span>
                    <input
                      :value="enemy.hpMult ?? 1"
                      type="number"
                      step="0.1"
                      min="0.2"
                      max="5"
                      @change="
                        enemy.hpMult = Number(($event.target as HTMLInputElement).value) || 1;
                        launchSandbox(true);
                      "
                    />
                  </label>
                  <label>
                    <span>移速×</span>
                    <input
                      :value="enemy.speedMult ?? 1"
                      type="number"
                      step="0.1"
                      min="0.3"
                      max="3"
                      @change="
                        enemy.speedMult = Number(($event.target as HTMLInputElement).value) || 1;
                        launchSandbox(true);
                      "
                    />
                  </label>
                  <label>
                    <span>前摇×</span>
                    <input
                      :value="enemy.windupMult ?? 1"
                      type="number"
                      step="0.1"
                      min="0.4"
                      max="3"
                      @change="
                        enemy.windupMult = Number(($event.target as HTMLInputElement).value) || 1;
                        launchSandbox(true);
                      "
                    />
                  </label>
                </div>
              </div>
            </div>
          </section>

          <section class="cs-block">
            <h3>场景机关（油桶 / 电箱）</h3>
            <div class="cs-chip-row">
              <button type="button" class="cs-btn" @click="addProp('barrel')">+ 油桶</button>
              <button type="button" class="cs-btn" @click="addProp('electric_box')">+ 电箱</button>
            </div>
            <div v-if="scenario.props.length" class="cs-binding-list" style="margin-top: 6px">
              <div v-for="(prop, idx) in scenario.props" :key="idx" class="cs-binding-item">
                <span>
                  {{ prop.kind === 'barrel' ? '油桶' : '电箱' }} · {{ prop.distance }}m ·
                  {{ prop.lane < 0 ? '左侧' : '右侧' }}
                </span>
                <button type="button" class="cs-mini-del" @click="removeProp(idx)">移除</button>
              </div>
            </div>
          </section>
        </div>

        <!-- TAB 3: JSON SNAPSHOT -->
        <div v-else class="cs-drawer-body">
          <section class="cs-block">
            <h3>当前战斗场景 JSON 快照</h3>
            <textarea v-model="jsonDraft" class="cs-json-area" rows="16" spellcheck="false" />
            <div class="cs-chip-row" style="margin-top: 8px">
              <button type="button" class="cs-btn is-primary" @click="applyJsonDraft">应用 JSON</button>
              <button type="button" class="cs-btn" @click="copyText(jsonDraft, '场景 JSON')">复制 JSON</button>
              <button type="button" class="cs-btn" @click="jsonDraft = encodeScenarioJson(scenario)">
                刷新导出
              </button>
            </div>
            <p v-if="jsonStatus" class="cs-status-note">{{ jsonStatus }}</p>
          </section>
        </div>

        <footer class="cs-drawer-foot">
          <button
            type="button"
            class="cs-btn is-primary cs-full"
            data-testid="btn-apply-and-fight"
            @click="
              launchSandbox(false);
              stageRef?.capturePointer();
            "
          >
            应用配置并立即进入战斗 →
          </button>
        </footer>
      </aside>

      <!-- Post-Combat Comparison Report Overlay (Sandbox Mode) -->
      <div
        v-if="appMode === 'sandbox' && latestReport"
        class="cs-report-backdrop"
        data-testid="sandbox-report"
        @mousedown.stop
      >
        <div class="cs-report-card">
          <header class="cs-report-head">
            <div>
              <h2>
                战斗结束 ·
                {{
                  latestReport.outcome === 'victory'
                    ? '清场胜利'
                    : latestReport.outcome === 'evacuated'
                      ? '成功撤离'
                      : '阵亡倒下'
                }}
              </h2>
              <p>
                {{ scenario.name }} · 种子 #{{ scenario.seed }} · 用时
                {{ latestReport.durationSec.toFixed(1) }}s
              </p>
            </div>
            <div class="cs-report-actions">
              <button type="button" class="cs-btn is-primary" @click="restartCurrent(false)">
                同种子再打 (F4)
              </button>
              <button type="button" class="cs-btn" @click="restartCurrent(true)">换种子再打</button>
              <button
                type="button"
                class="cs-btn"
                @click="
                  latestReport = null;
                  drawerOpen = true;
                "
              >
                调参重打 (F2)
              </button>
              <button type="button" class="cs-btn" @click="copyScenarioAndReport">复制配置+战报</button>
            </div>
          </header>

          <div class="cs-report-grid">
            <section class="cs-block">
              <h3>操作与反应指标</h3>
              <ul class="cs-stat-list">
                <li><span>射击 / 命中</span><b>{{ latestReport.reactionSide.shotsFired }} / {{ latestReport.reactionSide.shotsHit }} ({{ latestReport.reactionSide.accuracyPct }}%)</b></li>
                <li><span>爆头 / 打腿</span><b>{{ latestReport.reactionSide.headshots }} / {{ latestReport.reactionSide.legHits }}</b></li>
                <li><span>精防 / 格挡 / 破防</span><b>{{ latestReport.reactionSide.parries }} / {{ latestReport.reactionSide.blocks }} / {{ latestReport.reactionSide.guardBreaks }}</b></li>
                <li><span>闪避 / 蹲避 / 体术</span><b>{{ latestReport.reactionSide.dodges }} / {{ latestReport.reactionSide.crouchEvades }} / {{ latestReport.reactionSide.executions }}</b></li>
                <li><span>断斧 / 反击 / 打断</span><b>{{ latestReport.reactionSide.axesShotDown }} / {{ latestReport.reactionSide.counterHits }} / {{ latestReport.reactionSide.interrupts }}</b></li>
                <li><span>总输出 / 承伤</span><b>{{ latestReport.reactionSide.damageDealt }} / {{ latestReport.reactionSide.damageTaken }}</b></li>
              </ul>
            </section>

            <section class="cs-block">
              <h3>构筑与资源结余</h3>
              <ul class="cs-stat-list">
                <li><span>出战武器</span><b>{{ latestReport.buildSide.activeWeapons.join(' / ') || '无' }}</b></li>
                <li><span>星标连线</span><b>{{ latestReport.buildSide.activeModLinks.join('、') || '无' }}</b></li>
                <li><span>配件触发 / 机关</span><b>{{ latestReport.buildSide.modTriggers }} / {{ latestReport.buildSide.propsTriggered }}</b></li>
                <li><span>元素反应 / 碎冰</span><b>{{ latestReport.buildSide.elementalCombos }} / {{ latestReport.buildSide.shatters }}</b></li>
                <li><span>剩余生命 / 刀耐久</span><b>{{ latestReport.buildSide.remainingHp }} / {{ latestReport.buildSide.remainingKnife }}</b></li>
              </ul>
            </section>
          </div>

          <section v-if="latestReport.reactionSide.injuries.length" class="cs-block">
            <h3>受伤明细</h3>
            <ul class="cs-injury-list">
              <li v-for="(inj, idx) in latestReport.reactionSide.injuries" :key="idx">
                <span>{{ inj.timeSec.toFixed(1) }}s</span>
                <strong>{{ inj.source }}</strong>
                <span>{{ inj.note }}</span>
                <b>-{{ inj.dmg }}</b>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.cs-root {
  display: grid;
  grid-template-rows: 42px minmax(0, 1fr);
  width: 100%;
  height: 100%;
  background: #04060a;
  color: #e2e8f0;
}
.cs-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 12px;
  background: #090d14;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
  z-index: 30;
  transition: opacity 0.18s ease;
}
.cs-topbar.is-dim {
  opacity: 0.22;
}
.cs-topbar.is-dim:hover {
  opacity: 1;
}
.cs-brand {
  display: flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
}
.cs-brand strong {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  letter-spacing: 0.14em;
  color: #fbbf24;
}
.cs-brand small {
  font-size: 11px;
  color: #94a3b8;
}
.cs-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #22d3ee;
  box-shadow: 0 0 8px #22d3ee;
}
.cs-mode-switch,
.cs-quick-select,
.cs-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.cs-pill-btn,
.cs-btn,
.cs-select {
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.3);
  color: #e2e8f0;
  border-radius: 6px;
  padding: 4px 9px;
  font-size: 12px;
  cursor: pointer;
}
.cs-pill-btn.is-active,
.cs-btn.is-active {
  border-color: #fbbf24;
  color: #fde68a;
  background: rgba(251, 191, 36, 0.16);
}
.cs-btn.is-primary {
  background: linear-gradient(135deg, #d97706, #b45309);
  border-color: #fbbf24;
  color: #fff;
  font-weight: 700;
}
.cs-btn.cs-full {
  width: 100%;
  padding: 9px 12px;
}
.cs-main {
  position: relative;
  min-height: 0;
  overflow: hidden;
}
.cs-drawer {
  position: absolute;
  top: 10px;
  left: 10px;
  bottom: 10px;
  width: min(430px, calc(100% - 20px));
  z-index: 26;
  display: flex;
  flex-direction: column;
  background: rgba(9, 14, 24, 0.96);
  border: 1px solid rgba(251, 191, 36, 0.45);
  border-radius: 10px;
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.65);
  overflow: hidden;
}
.cs-drawer-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
}
.cs-drawer-head h2 {
  margin: 0;
  font-size: 14px;
  color: #fbbf24;
}
.cs-drawer-head p {
  margin: 2px 0 0;
  font-size: 11px;
  color: #94a3b8;
}
.cs-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
}
.cs-tab {
  background: transparent;
  border: 0;
  border-bottom: 2px solid transparent;
  padding: 8px 6px;
  font-size: 12px;
  color: #94a3b8;
  cursor: pointer;
}
.cs-tab.is-active {
  color: #fde68a;
  border-bottom-color: #fbbf24;
  background: rgba(251, 191, 36, 0.08);
}
.cs-drawer-body {
  flex: 1;
  overflow: auto;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cs-drawer-foot {
  padding: 10px 12px;
  border-top: 1px solid rgba(148, 163, 184, 0.2);
}
.cs-block {
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 8px;
  padding: 9px 10px;
}
.cs-block h3 {
  margin: 0 0 7px;
  font-size: 12px;
  color: #f8fafc;
}
.cs-group {
  margin-bottom: 7px;
}
.cs-group small {
  display: block;
  margin-bottom: 4px;
  font-size: 10.5px;
  color: #94a3b8;
}
.cs-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.cs-chip {
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.28);
  color: #cbd5e1;
  border-radius: 5px;
  padding: 3px 7px;
  font-size: 11px;
  cursor: pointer;
}
.cs-chip.is-active {
  border-color: #fbbf24;
  color: #fde68a;
  background: rgba(251, 191, 36, 0.18);
}
.cs-inline-form {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 6px;
}
.cs-binding-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 7px;
}
.cs-binding-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11.5px;
  padding: 4px 7px;
  border-radius: 5px;
  background: rgba(2, 6, 23, 0.65);
}
.cs-mini-del {
  background: rgba(127, 29, 29, 0.5);
  border: 1px solid rgba(248, 113, 113, 0.45);
  color: #fecaca;
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 10.5px;
  cursor: pointer;
}
.cs-active-links {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 7px;
  font-size: 11px;
  color: #94a3b8;
}
.cs-link-badge {
  background: rgba(251, 191, 36, 0.14);
  border: 1px solid rgba(251, 191, 36, 0.35);
  color: #fde68a;
  border-radius: 4px;
  padding: 2px 6px;
}
.cs-warn {
  margin: 6px 0 0;
  font-size: 11px;
  color: #fca5a5;
}
.cs-num-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.cs-num-grid label,
.cs-enemy-nums label {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 10.5px;
  color: #cbd5e1;
}
.cs-num-grid input[type='number'],
.cs-enemy-nums input[type='number'],
.cs-seed-input {
  width: 100%;
  background: #020617;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 4px;
  padding: 3px 5px;
  font-size: 11.5px;
}
.cs-field-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cs-field-stack > label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11px;
  color: #cbd5e1;
}
.cs-check {
  flex-direction: row !important;
  align-items: center;
  gap: 6px !important;
  cursor: pointer;
}
.cs-seed-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 11px;
}
.cs-seed-input {
  width: 68px;
}
.cs-enemy-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
}
.cs-enemy-card {
  background: rgba(2, 6, 23, 0.7);
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 6px;
  padding: 6px 8px;
}
.cs-enemy-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 5px;
  font-size: 11.5px;
}
.cs-enemy-head small {
  color: #94a3b8;
  font-weight: 400;
}
.cs-enemy-nums {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}
.cs-json-area {
  width: 100%;
  background: #020617;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 6px;
  padding: 8px;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
  resize: vertical;
}
.cs-status-note {
  margin: 6px 0 0;
  font-size: 11px;
  color: #7dd3fc;
}
.cs-telemetry {
  position: absolute;
  left: 14px;
  bottom: 54px;
  z-index: 12;
  width: 256px;
  pointer-events: none;
  background: rgba(4, 10, 18, 0.8);
  border: 1px solid rgba(56, 189, 248, 0.35);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: #dbeafe;
}
.cs-tel-head,
.cs-tel-subhead {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 5px;
}
.cs-tel-head strong {
  color: #38bdf8;
}
.cs-tel-grid {
  display: grid;
  grid-template-columns: 74px 1fr;
  gap: 2px 6px;
}
.cs-tel-grid span {
  color: #94a3b8;
}
.cs-tel-enemy {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed rgba(148, 163, 184, 0.25);
}
.cs-tel-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 5px;
}
.cs-tag {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.16);
  color: #e2e8f0;
}
.cs-tag.is-parry {
  background: rgba(251, 191, 36, 0.26);
  color: #fde047;
  font-weight: 700;
}
.cs-tag.is-counter {
  background: rgba(56, 189, 248, 0.26);
  color: #7dd3fc;
}
.cs-tel-log {
  list-style: none;
  margin: 6px 0 0;
  padding: 6px 0 0;
  border-top: 1px dashed rgba(148, 163, 184, 0.25);
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 10.5px;
}
.cs-tel-log li {
  display: flex;
  gap: 6px;
  align-items: baseline;
}
.cs-tel-log span {
  color: #64748b;
}
.cs-tel-log em {
  margin-left: auto;
  font-style: normal;
  color: #fca5a5;
}
.cs-pause-tools {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.cs-report-backdrop {
  position: absolute;
  inset: 0;
  z-index: 25;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(2, 6, 23, 0.78);
}
.cs-report-card {
  width: min(860px, 100%);
  max-height: 92%;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: #0f172a;
  border: 1px solid rgba(251, 191, 36, 0.55);
  border-radius: 10px;
  padding: 16px;
}
.cs-report-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 10px;
}
.cs-report-head h2 {
  margin: 0;
  font-size: 18px;
  color: #fbbf24;
}
.cs-report-head p {
  margin: 3px 0 0;
  font-size: 12px;
  color: #94a3b8;
}
.cs-report-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.cs-report-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.cs-stat-list,
.cs-injury-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}
.cs-stat-list li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  border-bottom: 1px dashed rgba(148, 163, 184, 0.16);
  padding-bottom: 2px;
}
.cs-injury-list li {
  display: grid;
  grid-template-columns: 46px 130px 1fr 48px;
  gap: 8px;
  font-size: 11.5px;
  border-bottom: 1px dashed rgba(148, 163, 184, 0.14);
  padding-bottom: 3px;
}
.cs-injury-list b {
  text-align: right;
  color: #f87171;
}
@media (max-width: 920px) {
  .cs-report-grid {
    grid-template-columns: 1fr;
  }
}
</style>
