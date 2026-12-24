import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import {
  CorridorFpsCatalogSchema,
  type CorridorFpsCatalog,
  DepthCombatCatalogSchema,
  ItemsCatalogSchema,
  QuestsCatalogSchema,
  RegionDefSchema,
  type ConditionExpr,
  type DepthCombatCatalog,
  type FlagTree,
  type ItemsCatalog,
  type QuestsCatalog,
  type RegionDef,
} from '../../packages/schema/index.ts';
import {
  addFlagNumber,
  buildFlagTree,
  evaluateCondition,
  writeFlag,
} from '../../packages/core/engine/conditions.ts';
import {
  getLocationFloorId,
  getRegionFloors,
  isCrossFloorRoad,
} from '../../packages/core/engine/routes.ts';
import { collectInkSources, stripInkCommentsPreserveLines } from '../shared/ink-loader.ts';

export type GraphNodeKind = 'battle' | 'file' | 'room' | 'hotspot' | 'combine' | 'item' | 'flag' | 'road' | 'quest';
export type GraphEdgeKind = 'evacuates' | 'engages' | 'contains' | 'produces' | 'requires' | 'unlocks' | 'connects' | 'completes';

export interface PuzzleGraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  reachable: boolean;
  floor?: string;
  crossFloor?: boolean;
}

export interface PuzzleGraphEdge {
  from: string;
  to: string;
  kind: GraphEdgeKind;
  label?: string;
}

export interface PuzzleGraphIssue {
  code: 'UNREACHABLE_ROOM_BY_LOGIC' | 'UNOBTAINABLE_ITEM' | 'DEPENDENCY_CYCLE';
  message: string;
  nodeIds: string[];
}

export interface PuzzleGraphReport {
  gameDir: string;
  floors?: Array<{ id: string; label: string }>;
  nodes: PuzzleGraphNode[];
  edges: PuzzleGraphEdge[];
  issues: PuzzleGraphIssue[];
  summary: {
    roomsTotal: number;
    roomsReachable: number;
    itemsTotal: number;
    itemsObtainable: number;
    questsTotal: number;
    questsCompletable: number;
  };
}

interface ProductionEffect {
  kind: 'item' | 'flag' | 'flagAdd' | 'quest' | 'file' | 'battle';
  battle?: string;
  exits?: string[];
  retreat?: boolean;
  target: string;
  value?: boolean | number | string | null;
  reqItems: Set<string>;
  reqFlags: Set<string>;
}

interface KnotFlowInfo {
  effects: ProductionEffect[];
  puzzleOkKnots: string[];
  diverts: string[];
}

function extractPositiveConditionDeps(
  expr: ConditionExpr | undefined,
  outFlags: Set<string>,
  outItems: Set<string>,
  inNegation = false,
): void {
  if (!expr) return;
  if ('not' in expr) {
    extractPositiveConditionDeps(expr.not, outFlags, outItems, true);
    return;
  }
  if (inNegation) return;
  if ('flag' in expr) {
    outFlags.add(expr.flag);
    return;
  }
  if ('eq' in expr) {
    outFlags.add(expr.eq[0]);
    return;
  }
  if ('gte' in expr) {
    outFlags.add(expr.gte[0]);
    return;
  }
  if ('item' in expr) {
    outItems.add(typeof expr.item === 'string' ? expr.item : expr.item.id);
    return;
  }
  if ('all' in expr) {
    expr.all.forEach((sub) => extractPositiveConditionDeps(sub, outFlags, outItems, false));
    return;
  }
  if ('any' in expr) {
    expr.any.forEach((sub) => extractPositiveConditionDeps(sub, outFlags, outItems, false));
  }
}

function parseKnotFlows(
  inkSources: string[],
  puzzles?: RegionDef['puzzles'],
  combat?: DepthCombatCatalog,
  fps?: CorridorFpsCatalog,
  blockedVictory?: string,
): Map<string, KnotFlowInfo> {
  const result = new Map<string, KnotFlowInfo>();

  const getFlow = (name: string): KnotFlowInfo => {
    let info = result.get(name);
    if (!info) {
      info = { effects: [], puzzleOkKnots: [], diverts: [] };
      result.set(name, info);
    }
    return info;
  };

  for (const inkSource of inkSources) {
    const clean = stripInkCommentsPreserveLines(inkSource);
    const lines = clean.split(/\r?\n/);
    let currentKnot: string | null = null;
    let scopeStack: Array<{ items: string[]; flags: string[] }> = [];

    for (const rawLine of lines) {
    const knotMatch = rawLine.match(/^\s*={2,}\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*=*\s*$/);
    if (knotMatch) {
      currentKnot = knotMatch[1];
      scopeStack = [];
      getFlow(currentKnot);
      continue;
    }
    if (!currentKnot) continue;
    const flow = getFlow(currentKnot);
    const line = rawLine.trim();
    if (!line) continue;

    // Check closing brace at line start or end
    if (line === '}' || line.startsWith('}')) {
      if (scopeStack.length > 0) scopeStack.pop();
    }

    // Check opening condition block `{ ... :`
    const openBraceMatch = line.match(/^\{([^:]+):$/);
    if (openBraceMatch) {
      const condText = openBraceMatch[1];
      const items = [...condText.matchAll(/\bhas_item\(\s*"([^"]+)"/g)].map((m) => m[1]);
      const flags = [...condText.matchAll(/\bhas_flag\(\s*"([^"]+)"/g)].map((m) => m[1]);
      scopeStack.push({ items, flags });
      continue;
    }

    const collectReqs = () => {
      const reqItems = new Set<string>();
      const reqFlags = new Set<string>();
      for (const s of scopeStack) {
        s.items.forEach((id) => reqItems.add(id));
        s.flags.forEach((f) => reqFlags.add(f));
      }
      return { reqItems, reqFlags };
    };

    const fileMatch = line.match(/~\s*unlock_file\(\s*"([^"]+)"/);
    if (fps && fileMatch)
      flow.effects.push({ kind: 'file', target: fileMatch[1], ...collectReqs() });
    const battle = line.match(/^#\s*fpsCombat:\s*(\S+)/)?.[1];
    if (battle && fps && Object.hasOwn(fps.encounters, battle)) {
      const enc = fps.encounters[battle];
      const retreat = fps.rooms[enc.room].canEvacuate;
      const exits = battle === blockedVictory ? [] : [enc.victoryKnot];
      if (retreat) exits.push(enc.evacuatedKnot);
      // Death is not a path to successful progression.
      flow.effects.push({ kind: 'battle', target: battle, exits, retreat, ...collectReqs() });
    }

    const addItemMatch = line.match(/~\s*add_item\(\s*"([^"]+)"/);
    if (addItemMatch) {
      const { reqItems, reqFlags } = collectReqs();
      flow.effects.push({ kind: 'item', target: addItemMatch[1], reqItems, reqFlags });
    }

    const setFlagMatch = line.match(/~\s*set_flag\(\s*"([^"]+)"\s*,\s*(true|false|-?\d+(?:\.\d+)?|"[^"]*")\s*\)/);
    if (setFlagMatch) {
      const rawVal = setFlagMatch[2];
      const val: boolean | number | string =
        rawVal === 'true'
          ? true
          : rawVal === 'false'
            ? false
            : rawVal.startsWith('"')
              ? rawVal.slice(1, -1)
              : Number(rawVal);
      if (val !== false) {
        const { reqItems, reqFlags } = collectReqs();
        flow.effects.push({ kind: 'flag', target: setFlagMatch[1], value: val, reqItems, reqFlags });
      }
    }

    const addFlagMatch = line.match(/~\s*add_flag\(\s*"([^"]+)"\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/);
    if (addFlagMatch) {
      const delta = Number(addFlagMatch[2]);
      if (delta > 0) {
        const { reqItems, reqFlags } = collectReqs();
        flow.effects.push({ kind: 'flagAdd', target: addFlagMatch[1], value: delta, reqItems, reqFlags });
      }
    }

    const completeQuestMatch = line.match(/~\s*complete_quest\(\s*"([^"]+)"\s*\)/);
    if (completeQuestMatch) {
      const { reqItems, reqFlags } = collectReqs();
      flow.effects.push({ kind: 'quest', target: completeQuestMatch[1], reqItems, reqFlags });
    }

    if (line.startsWith('#')) {
      const puzzleMatch = line.match(/^#\s*puzzle:\s*(.+)$/);
      if (puzzleMatch) {
        const val = puzzleMatch[1].trim();
        if (val.startsWith('preset:')) {
          const presetId = val.slice('preset:'.length).trim();
          const preset = presetId ? puzzles?.[presetId] : undefined;
          if (preset && !flow.puzzleOkKnots.includes(preset.okKnot)) {
            flow.puzzleOkKnots.push(preset.okKnot);
          }
        } else {
          const parts = val.split(';;').map((s) => s.trim());
          if (parts.length >= 7) {
            const okKnot = parts[parts.length - 2];
            if (!flow.puzzleOkKnots.includes(okKnot)) {
              flow.puzzleOkKnots.push(okKnot);
            }
          }
        }
      }
      const combatMatch = line.match(/^#\s*combat:\s*(.+)$/);
      if (combatMatch) {
        const val = combatMatch[1].trim();
        if (val.startsWith('preset:')) {
          const encId = val.slice('preset:'.length).trim();
          const enc = encId ? combat?.encounters?.[encId] : undefined;
          if (enc) {
            if (!flow.puzzleOkKnots.includes(enc.winKnot)) {
              flow.puzzleOkKnots.push(enc.winKnot);
            }
            if (enc.fleeKnot && !flow.puzzleOkKnots.includes(enc.fleeKnot)) {
              flow.puzzleOkKnots.push(enc.fleeKnot);
            }
          }
        }
      }
    }

    const divMatch = line.match(/->\s*([a-zA-Z_][a-zA-Z0-9_]*)/);
    if (divMatch && divMatch[1] !== 'DONE' && divMatch[1] !== 'END') {
      flow.diverts.push(divMatch[1]);
    }
  }
  }

  return result;
}

function collectKnotClosureEffects(
  rootKnot: string,
  flows: Map<string, KnotFlowInfo>,
): ProductionEffect[] {
  const visited = new Set<string>();
  const queue: { knot: string; gate?: ProductionEffect }[] = [{ knot: rootKnot }];
  const allEffects: ProductionEffect[] = [];

  while (queue.length > 0) {
    const { knot: k, gate } = queue.shift()!;
    const visit = gate
      ? JSON.stringify([k, gate.target, [...gate.reqFlags], [...gate.reqItems]])
      : k;
    if (visited.has(visit)) continue;
    visited.add(visit);
    const info = flows.get(k);
    if (!info) continue;
    for (const effect of info.effects) {
      const eff = gate
        ? {
            ...effect,
            battle: gate.target,
            reqFlags: new Set([...gate.reqFlags, ...effect.reqFlags]),
            reqItems: new Set([...gate.reqItems, ...effect.reqItems]),
          }
        : effect;
      allEffects.push(eff);
      for (const knot of eff.exits ?? []) queue.push({ knot, gate: eff });
    }
    for (const knot of [...info.puzzleOkKnots, ...info.diverts]) queue.push({ knot, gate });
  }

  // Filter out self-guard flags (e.g., `has_flag(F)` inside a knot that sets `F`)
  const producedFlags = new Set(
    allEffects
      .filter((e) => e.kind === 'flag' || e.kind === 'flagAdd')
      .map((e) => e.target),
  );

  return allEffects.map((e) => ({
    ...e,
    reqFlags: new Set([...e.reqFlags].filter((f) => !producedFlags.has(f) || f !== e.target)),
  }));
}

export function analyzePuzzleGraph(gamesRoot: string, gameDirName: string, blockedVictory?: string, regionOverride?: RegionDef): PuzzleGraphReport {
  const gameDir = path.join(gamesRoot, gameDirName);
  const region: RegionDef = regionOverride ?? RegionDefSchema.parse(
    yaml.load(fs.readFileSync(path.join(gameDir, 'region.yaml'), 'utf8')),
  );
  const items: ItemsCatalog = ItemsCatalogSchema.parse(
    yaml.load(fs.readFileSync(path.join(gameDir, 'items.yaml'), 'utf8')),
  );
  const quests: QuestsCatalog = QuestsCatalogSchema.parse(
    yaml.load(fs.readFileSync(path.join(gameDir, 'quests.yaml'), 'utf8')),
  );
  const combatPath = path.join(gameDir, 'combat.yaml');
  const combat: DepthCombatCatalog | undefined = fs.existsSync(combatPath)
    ? DepthCombatCatalogSchema.parse(yaml.load(fs.readFileSync(combatPath, 'utf8')))
    : undefined;
  const { files: inkFiles } = collectInkSources(path.join(gameDir, 'story.ink'));
  const fpsPath = path.join(gameDir, 'corridor-fps.yaml');
  const fps = fs.existsSync(fpsPath)
    ? CorridorFpsCatalogSchema.parse(yaml.load(fs.readFileSync(fpsPath, 'utf8'))) : undefined;
  const knotFlows = parseKnotFlows(inkFiles.map((f) => f.source), region.puzzles, combat, fps, blockedVictory);
  const floors = getRegionFloors(region);

  const nodeMap = new Map<string, PuzzleGraphNode>();
  const edges: PuzzleGraphEdge[] = [];
  const edgeKeys = new Set<string>();

  const addNode = (
    id: string,
    kind: GraphNodeKind,
    label: string,
    reachable = false,
    extra?: { floor?: string; crossFloor?: boolean },
  ) => {
    const existing = nodeMap.get(id);
    if (!existing) {
      nodeMap.set(id, { id, kind, label, reachable, ...extra });
    } else {
      if (reachable) existing.reachable = true;
      if (extra?.floor && !existing.floor) existing.floor = extra.floor;
      if (extra?.crossFloor) existing.crossFloor = true;
    }
  };

  const addEdge = (from: string, to: string, kind: GraphEdgeKind, label?: string) => {
    const key = `${from}|${to}|${kind}|${label ?? ''}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ from, to, kind, label });
  };

  // Register base nodes
  for (const loc of region.locations) {
    const floorId = getLocationFloorId(region, loc);
    addNode(`room:${loc.id}`, 'room', loc.name, loc.id === region.startLocation, { floor: floorId });
    for (const spot of loc.hotspots) {
      addNode(`spot:${spot.id}`, 'hotspot', spot.text, false);
      addEdge(`room:${loc.id}`, `spot:${spot.id}`, 'contains');
    }
  }
  for (const [itemId, def] of Object.entries(items.items)) {
    addNode(`item:${itemId}`, 'item', def.name, false);
  }
  for (const combine of items.combines ?? []) {
    addNode(`combine:${combine.id}`, 'combine', combine.label ?? combine.id, false);
    for (const inp of combine.inputs) {
      addEdge(`item:${inp}`, `combine:${combine.id}`, 'requires');
    }
  }
  for (const [qId, qDef] of Object.entries(quests.quests)) {
    addNode(`quest:${qId}`, 'quest', qDef.title, false);
  }
  for (const road of region.roads) {
    const label = road.lockBadge?.label ?? `${road.from} → ${road.to}`;
    const crossFloor = isCrossFloorRoad(region, road);
    addNode(`road:${road.id}`, 'road', label, road.default === 'open', crossFloor ? { crossFloor: true } : undefined);
    addEdge(`road:${road.id}`, `room:${road.to}`, 'connects');
    if (road.bidirectional !== false) {
      addEdge(`road:${road.id}`, `room:${road.from}`, 'connects');
    }
    const rFlags = new Set<string>();
    const rItems = new Set<string>();
    extractPositiveConditionDeps(road.when, rFlags, rItems);
    for (const f of rFlags) {
      addNode(`flag:${f}`, 'flag', f, false);
      addEdge(`flag:${f}`, `road:${road.id}`, 'unlocks');
    }
    for (const itemId of rItems) {
      addEdge(`item:${itemId}`, `road:${road.id}`, 'unlocks');
    }
  }

  function registerEffects(source: string, effects: ProductionEffect[]) {
    for (const eff of effects) {
      const origin = eff.battle ? 'battle:' + eff.battle : source;
      if (eff.kind === 'battle') {
        const id = 'battle:' + eff.target;
        addNode(id, 'battle', eff.target);
        addEdge(origin, id, 'engages');
        if (eff.retreat) addEdge(id, source, 'evacuates');
      } else if (eff.kind === 'file') {
        addNode('file:' + eff.target, 'file', eff.target);
        addEdge(origin, 'file:' + eff.target, 'produces');
      } else if (eff.battle) {
        const kind = eff.kind === 'flagAdd' ? 'flag' : eff.kind;
        addNode(kind + ':' + eff.target, kind, eff.target);
        addEdge(origin, kind + ':' + eff.target, kind === 'quest' ? 'completes' : 'produces');
      }
    }
  }

  // Extract onEnter, hotspot & combine effects + prerequisites
  const onEnterEffects = new Map<string, ProductionEffect[]>();
  const hotspotEffects = new Map<string, { yamlFlags: Set<string>; yamlItems: Set<string>; effects: ProductionEffect[] }>();
  for (const loc of region.locations) {
    if (loc.onEnter) {
      const enterEffects = collectKnotClosureEffects(loc.onEnter, knotFlows);
      registerEffects('room:'+loc.id,enterEffects);
      onEnterEffects.set(loc.id, enterEffects);
      for (const eff of enterEffects) {
        if (eff.battle) continue;
        if (eff.kind === 'item') {
          addEdge(`room:${loc.id}`, `item:${eff.target}`, 'produces');
        } else if (eff.kind === 'flag' || eff.kind === 'flagAdd') {
          addNode(`flag:${eff.target}`, 'flag', eff.target, false);
          addEdge(`room:${loc.id}`, `flag:${eff.target}`, 'produces');
        } else if (eff.kind === 'quest') {
          addEdge(`room:${loc.id}`, `quest:${eff.target}`, 'completes');
        }
      }
    }
    for (const spot of loc.hotspots) {
      const yamlFlags = new Set<string>();
      const yamlItems = new Set<string>();
      extractPositiveConditionDeps(spot.when, yamlFlags, yamlItems);
      for (const f of yamlFlags) {
        addNode(`flag:${f}`, 'flag', f, false);
        addEdge(`flag:${f}`, `spot:${spot.id}`, 'requires');
      }
      for (const itemId of yamlItems) {
        addEdge(`item:${itemId}`, `spot:${spot.id}`, 'requires');
      }

      const effects = collectKnotClosureEffects(spot.action, knotFlows);
      registerEffects('spot:'+spot.id,effects);
      hotspotEffects.set(spot.id, { yamlFlags, yamlItems, effects });

      for (const eff of effects) {
        for (const reqItem of eff.reqItems) {
          addEdge(`item:${reqItem}`, `spot:${spot.id}`, 'requires');
        }
        for (const reqFlag of eff.reqFlags) {
          addNode(`flag:${reqFlag}`, 'flag', reqFlag, false);
          addEdge(`flag:${reqFlag}`, `spot:${spot.id}`, 'requires');
        }
        if (eff.battle) continue;
        if (eff.kind === 'item') {
          addEdge(`spot:${spot.id}`, `item:${eff.target}`, 'produces');
        } else if (eff.kind === 'flag' || eff.kind === 'flagAdd') {
          addNode(`flag:${eff.target}`, 'flag', eff.target, false);
          addEdge(`spot:${spot.id}`, `flag:${eff.target}`, 'produces');
        } else if (eff.kind === 'quest') {
          addEdge(`spot:${spot.id}`, `quest:${eff.target}`, 'completes');
        }
      }
    }
  }

  const combineEffects = new Map<string, ProductionEffect[]>();
  for (const combine of items.combines ?? []) {
    const effects = collectKnotClosureEffects(combine.action, knotFlows);
    registerEffects('combine:'+combine.id,effects);
    combineEffects.set(combine.id, effects);
    for (const eff of effects) {
      if (eff.battle) continue;
      if (eff.kind === 'item') {
        addEdge(`combine:${combine.id}`, `item:${eff.target}`, 'produces');
      } else if (eff.kind === 'flag' || eff.kind === 'flagAdd') {
        addNode(`flag:${eff.target}`, 'flag', eff.target, false);
        addEdge(`combine:${combine.id}`, `flag:${eff.target}`, 'produces');
      } else if (eff.kind === 'quest') {
        addEdge(`combine:${combine.id}`, `quest:${eff.target}`, 'completes');
      }
    }
  }

  // Fixed-point monotonic reachability simulation
  const reachableRooms = new Set<string>([region.startLocation]);
  const obtainableItems = new Set<string>();
  const inventorySim: Record<string, number> = {};
  const flagsSim: FlagTree = buildFlagTree(region.flags);
  const activeTrueFlags = new Set<string>(
    Object.entries(region.flags ?? {})
      .filter(([, v]) => Boolean(v))
      .map(([k]) => k),
  );
  const completableQuests = new Set<string>();

  if (region.onStart) {
    const start = collectKnotClosureEffects(region.onStart, knotFlows);
    registerEffects('room:'+region.startLocation,start);
    for (const eff of start) {
      if(eff.kind==='battle'||eff.kind==='file') addNode(eff.kind+':'+eff.target,eff.kind,eff.target,true);
      if (eff.kind === 'item') {
        obtainableItems.add(eff.target);
        inventorySim[eff.target] = (inventorySim[eff.target] ?? 0) + 1;
      } else if (eff.kind === 'flag' && eff.value !== undefined) {
        activeTrueFlags.add(eff.target);
        writeFlag(flagsSim, eff.target, eff.value);
      }
    }
  }

  const applyEffect = (eff: ProductionEffect): boolean => {
    for (const reqI of eff.reqItems) {
      if (!obtainableItems.has(reqI)) return false;
    }
    for (const reqF of eff.reqFlags) {
      if (!activeTrueFlags.has(reqF)) return false;
    }
    if (eff.kind === 'battle' || eff.kind === 'file') {
      addNode(eff.kind + ':' + eff.target, eff.kind, eff.target, true);
      return false;
    }

    let changed = false;
    if (eff.kind === 'item' && !obtainableItems.has(eff.target)) {
      obtainableItems.add(eff.target);
      inventorySim[eff.target] = (inventorySim[eff.target] ?? 0) + 1;
      changed = true;
    } else if (eff.kind === 'flag' && eff.value !== undefined) {
      if (!activeTrueFlags.has(eff.target)) {
        activeTrueFlags.add(eff.target);
        changed = true;
      }
      writeFlag(flagsSim, eff.target, eff.value);
    } else if (eff.kind === 'flagAdd') {
      if (!activeTrueFlags.has(eff.target)) {
        activeTrueFlags.add(eff.target);
        changed = true;
      }
      addFlagNumber(flagsSim, eff.target, typeof eff.value === 'number' ? eff.value : 1);
    } else if (eff.kind === 'quest' && !completableQuests.has(eff.target)) {
      completableQuests.add(eff.target);
      changed = true;
    }
    return changed;
  };

  let progress = true;
  while (progress) {
    progress = false;

    for (const loc of region.locations) {
      if (!reachableRooms.has(loc.id)) continue;
      for (const eff of onEnterEffects.get(loc.id) ?? []) {
        if (applyEffect(eff)) progress = true;
      }
      for (const spot of loc.hotspots) {
        const info = hotspotEffects.get(spot.id);
        if (!info) continue;
        // Positive YAML when requirements
        let yamlOk = true;
        for (const f of info.yamlFlags) if (!activeTrueFlags.has(f)) yamlOk = false;
        for (const i of info.yamlItems) if (!obtainableItems.has(i)) yamlOk = false;
        if (!yamlOk) continue;

        addNode(`spot:${spot.id}`, 'hotspot', spot.text, true);
        for (const eff of info.effects) {
          if (applyEffect(eff)) progress = true;
        }
      }
    }

    for (const combine of items.combines ?? []) {
      if (combine.inputs.every((inp) => obtainableItems.has(inp))) {
        addNode(`combine:${combine.id}`, 'combine', combine.label ?? combine.id, true);
        for (const eff of combineEffects.get(combine.id) ?? []) {
          if (applyEffect(eff)) progress = true;
        }
      }
    }

    const evalCtx = { flags: flagsSim, inventory: inventorySim };
    for (const road of region.roads) {
      const roadOpen = road.default === 'open' || evaluateCondition(road.when, evalCtx);
      if (!roadOpen) continue;
      addNode(`road:${road.id}`, 'road', road.lockBadge?.label ?? road.id, true);
      if (reachableRooms.has(road.from) && !reachableRooms.has(road.to)) {
        reachableRooms.add(road.to);
        progress = true;
      }
      if (road.bidirectional !== false && reachableRooms.has(road.to) && !reachableRooms.has(road.from)) {
        reachableRooms.add(road.from);
        progress = true;
      }
    }
  }

  // Update reachability on nodes
  for (const r of reachableRooms) addNode(`room:${r}`, 'room', r, true);
  for (const itemId of obtainableItems) addNode(`item:${itemId}`, 'item', itemId, true);
  for (const f of activeTrueFlags) {
    if (nodeMap.has('flag:'+f) || fps) addNode('flag:'+f,'flag',f,true);
  }
  for (const q of completableQuests) addNode(`quest:${q}`, 'quest', q, true);

  // Detect logic unreachability & cycles
  const issues: PuzzleGraphIssue[] = [];

  for (const loc of region.locations) {
    if (!reachableRooms.has(loc.id)) {
      issues.push({
        code: 'UNREACHABLE_ROOM_BY_LOGIC',
        message: `逻辑死锁：房间 "${loc.name}" (${loc.id}) 的前置解锁条件无法从起点 "${region.startLocation}" 达成`,
        nodeIds: [`room:${loc.id}`],
      });
    }
  }

  // Items that are referenced as required by any hotspot/combine/road must be obtainable
  const requiredItemIds = new Set(
    edges
      .filter((e) => (e.kind === 'requires' || e.kind === 'unlocks') && e.from.startsWith('item:'))
      .map((e) => e.from.slice('item:'.length)),
  );
  for (const itemId of requiredItemIds) {
    if (!obtainableItems.has(itemId)) {
      const def = items.items[itemId];
      issues.push({
        code: 'UNOBTAINABLE_ITEM',
        message: `关键物品不可获取："${def?.name ?? itemId}" (${itemId}) 被推进路径依赖，但无法在可达流程中取得`,
        nodeIds: [`item:${itemId}`],
      });
    }
  }

  // Directed cycle detection over dependency subgraph (excluding room<->road structural containment, focusing on item/flag/hotspot/combine/road)
  // Specifically: room -> spot is only an obstacle if the room itself is gated by a road, so include `connects` & `unlocks` & `requires` & `produces`!
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (e.kind === 'completes' || e.kind === 'evacuates') continue;
    // Skip bidirectional open roads from cycle search to avoid trivial room<->room back-edges
    if (e.kind === 'connects') {
      const roadId = e.from.slice('road:'.length);
      const roadDef = region.roads.find((r) => r.id === roadId);
      if (!roadDef || roadDef.default === 'open') continue;
    }
    const list = adj.get(e.from) ?? [];
    list.push(e.to);
    adj.set(e.from, list);
  }

  // Only flag cycles that involve at least one unreachable/unobtainable node (true deadlock cycle, not harmless bidirectional shortcuts between already-reachable rooms!)
  const unreachableNodes = new Set(
    [...nodeMap.values()].filter((n) => !n.reachable).map((n) => n.id),
  );
  if (unreachableNodes.size > 0) {
    const color = new Map<string, 0 | 1 | 2>();
    const stack: string[] = [];
    const seenCycles = new Set<string>();

    const dfs = (u: string) => {
      color.set(u, 1);
      stack.push(u);
      for (const v of adj.get(u) ?? []) {
        const c = color.get(v) ?? 0;
        if (c === 1) {
          const idx = stack.indexOf(v);
          const cycle = stack.slice(idx);
          if (cycle.some((id) => unreachableNodes.has(id))) {
            const key = [...cycle].sort().join('|');
            if (!seenCycles.has(key)) {
              seenCycles.add(key);
              issues.push({
                code: 'DEPENDENCY_CYCLE',
                message: `检测到死锁循环依赖: ${cycle.join(' -> ')} -> ${v}`,
                nodeIds: cycle,
              });
            }
          }
        } else if (c === 0) {
          dfs(v);
        }
      }
      stack.pop();
      color.set(u, 2);
    };

    for (const id of unreachableNodes) {
      if ((color.get(id) ?? 0) === 0) {
        dfs(id);
      }
    }
  }

  return {
    gameDir: gameDirName,
    floors: floors.map((f) => ({ id: f.id, label: f.label })),
    nodes: [...nodeMap.values()],
    edges,
    issues,
    summary: {
      roomsTotal: region.locations.length,
      roomsReachable: reachableRooms.size,
      itemsTotal: Object.keys(items.items).length,
      itemsObtainable: obtainableItems.size,
      questsTotal: Object.keys(quests.quests).length,
      questsCompletable: completableQuests.size,
    },
  };
}

function sanitizeMermaidId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_]/g, '_');
}

export function renderGraphMermaid(report: PuzzleGraphReport): string {
  const lines: string[] = ['flowchart TD'];
  const multiFloor = (report.floors?.length ?? 0) > 1;
  const renderedIds = new Set<string>();

  if (multiFloor && report.floors) {
    for (const floor of report.floors) {
      const floorRooms = report.nodes.filter((n) => n.kind === 'room' && n.floor === floor.id);
      if (floorRooms.length === 0) continue;
      lines.push(`  subgraph floor_${sanitizeMermaidId(floor.id)}["${floor.label.replace(/"/g, "'")}"]`);
      for (const n of floorRooms) {
        const safeId = sanitizeMermaidId(n.id);
        const label = n.label.replace(/"/g, "'");
        lines.push(`    ${safeId}["${n.kind}: ${label}"]`);
        renderedIds.add(n.id);
      }
      lines.push('  end');
    }
  }

  for (const n of report.nodes) {
    if (renderedIds.has(n.id)) continue;
    const safeId = sanitizeMermaidId(n.id);
    const label = n.label.replace(/"/g, "'");
    lines.push(`  ${safeId}["${n.kind}: ${label}"]`);
  }
  for (const e of report.edges) {
    const fromId = sanitizeMermaidId(e.from);
    const toId = sanitizeMermaidId(e.to);
    lines.push(`  ${fromId} -->|${e.kind}| ${toId}`);
  }
  return `${lines.join('\n')}\n`;
}

const isCliEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCliEntry) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const gamesRoot = path.join(root, 'games');
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const formatIdx = args.indexOf('--format');
  const format = formatIdx >= 0 ? args[formatIdx + 1] : 'mermaid';
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 ? args[outIdx + 1] : undefined;
  const runAll = args.includes('--all');

  const targets = runAll
    ? fs
        .readdirSync(gamesRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name !== '_corridor-fixture')
        .map((d) => d.name)
    : [process.env.GAME || 'rpd-prologue'];

  let failed = false;
  for (const target of targets) {
    const report = analyzePuzzleGraph(gamesRoot, target);
    if (report.issues.length > 0) {
      failed = true;
      console.error(`FAIL graph [${target}]:`);
      for (const issue of report.issues) {
        console.error(`  - [${issue.code}] ${issue.message}`);
      }
    } else if (check) {
      console.log(
        `PASS graph [${target}]: ${report.summary.roomsReachable}/${report.summary.roomsTotal} rooms reachable, ${report.summary.itemsObtainable}/${report.summary.itemsTotal} items obtainable, ${report.summary.questsCompletable}/${report.summary.questsTotal} quests completable`,
      );
    }

    if (!check || outPath) {
      const rendered =
        format === 'json' ? JSON.stringify(report, null, 2) : renderGraphMermaid(report);
      if (outPath) {
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, rendered, 'utf8');
      } else if (!check) {
        console.log(rendered);
      }
    }
  }

  if (failed) process.exit(1);
}
