import { evaluateCondition } from './conditions.ts';
import type { EvalContext, FloorMapDef, LocationDef, RegionDef, RoadDef } from './types.ts';

export type RoomCompletionStatus = 'unexplored' | 'incomplete' | 'cleared';

export interface RouteResult {
  allowed: boolean;
  path: string[];
  message: string;
  directRoad?: RoadDef;
}

export function getRegionFloors(region: RegionDef): FloorMapDef[] {
  if (region.maps && region.maps.length > 0) {
    return region.maps
      .map((m, idx) => ({ m, idx }))
      .sort((a, b) => (a.m.order ?? a.idx) - (b.m.order ?? b.idx))
      .map(({ m }) => m);
  }
  if (region.map) {
    return [
      {
        id: 'default',
        label: region.hud?.areaLabel ?? '平面图',
        shortLabel: '1F',
        order: 0,
        ...region.map,
      },
    ];
  }
  return [];
}

export function getLocationFloorId(region: RegionDef, loc: LocationDef | undefined): string {
  const floors = getRegionFloors(region);
  const fallback = floors[0]?.id ?? 'default';
  if (!loc?.floor) return fallback;
  return floors.some((f) => f.id === loc.floor) ? loc.floor : fallback;
}

export function isCrossFloorRoad(region: RegionDef, road: RoadDef): boolean {
  const from = region.locations.find((l) => l.id === road.from);
  const to = region.locations.find((l) => l.id === road.to);
  if (!from || !to) return false;
  return getLocationFloorId(region, from) !== getLocationFloorId(region, to);
}

export function getRoomCompletionStatus(
  loc: LocationDef,
  ctx: EvalContext,
  visited: Record<string, boolean>,
): RoomCompletionStatus {
  if (!visited[loc.id]) return 'unexplored';
  if (loc.resolvedWhen) {
    return evaluateCondition(loc.resolvedWhen, ctx) ? 'cleared' : 'incomplete';
  }
  const hasPendingInspect = loc.hotspots.some(
    (spot) =>
      spot.kind !== 'exit' &&
      spot.kind !== 'ambient' &&
      !spot.repeatable &&
      evaluateCondition(spot.when, ctx),
  );
  return hasPendingInspect ? 'incomplete' : 'cleared';
}

export function isLocationVisible(
  loc: LocationDef,
  ctx: EvalContext,
  visited: Record<string, boolean>,
): boolean {
  if (visited[loc.id]) return true;
  if (!loc.mapVisibleWhen) return true;
  return evaluateCondition(loc.mapVisibleWhen, ctx);
}

export function isRoadOpen(road: RoadDef, ctx: EvalContext): boolean {
  if (road.when) return evaluateCondition(road.when, ctx);
  return road.default === 'open';
}

export function isRoadDiscovered(road: RoadDef, ctx: EvalContext, visited: Record<string, boolean>): boolean {
  return isRoadOpen(road, ctx) && Boolean(visited[road.from] || (road.bidirectional !== false && visited[road.to]));
}

export function getVisibleLocations(region: RegionDef, ctx: EvalContext, visited: Record<string, boolean>): LocationDef[] {
  const limited = new Set(getRegionFloors(region).filter(f => f.fog?.revealAdjacentOnly).map(f => f.id));
  const adjacent = new Set<string>();
  if (limited.size) {
    for (const road of region.roads) {
      if (!isRoadDiscovered(road, ctx, visited)) continue;
      adjacent.add(road.from);
      adjacent.add(road.to);
    }
  }
  return region.locations.filter(loc => isLocationVisible(loc, ctx, visited) &&
    (visited[loc.id] || adjacent.has(loc.id) || !limited.has(getLocationFloorId(region, loc))));
}

export function getDirectRoad(region: RegionDef, fromId: string, toId: string): { road: RoadDef; reverse: boolean } | null {
  for (const road of region.roads) {
    if (road.from === fromId && road.to === toId) return { road, reverse: false };
    if (road.bidirectional !== false && road.to === fromId && road.from === toId) return { road, reverse: true };
  }
  return null;
}

export function roadTravelMessage(road: RoadDef, reverse: boolean): string {
  if (reverse) return road.reverseTravelMessage ?? road.reverseMessage ?? road.travelMessage ?? road.message ?? '';
  return road.travelMessage ?? road.message ?? '';
}

export function roadBlockedMessage(road: RoadDef, reverse: boolean): string {
  if (reverse) return road.reverseMessage ?? road.message ?? '此通路尚未开启。';
  return road.message ?? '此通路尚未开启。';
}

export function collectRouteMessages(region: RegionDef, path: string[]): string[] {
  const messages: string[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const direct = getDirectRoad(region, path[i], path[i + 1]);
    if (!direct) continue;
    const msg = roadTravelMessage(direct.road, direct.reverse).trim();
    if (msg && messages[messages.length - 1] !== msg) {
      messages.push(msg);
    }
  }
  return messages;
}

export function findRoutePath(
  region: RegionDef,
  fromId: string,
  toId: string,
  ctx: EvalContext,
): RouteResult {
  if (fromId === toId) {
    return { allowed: true, path: [fromId], message: '' };
  }

  const direct = getDirectRoad(region, fromId, toId);
  if (direct && isRoadOpen(direct.road, ctx)) {
    return {
      allowed: true,
      path: [fromId, toId],
      message: roadTravelMessage(direct.road, direct.reverse),
      directRoad: direct.road,
    };
  }

  // BFS across open roads to find shortest multi-hop path (shortcuts naturally minimize hops)
  const queue: string[][] = [[fromId]];
  const seen = new Set<string>([fromId]);

  while (queue.length > 0) {
    const path = queue.shift()!;
    const cur = path[path.length - 1];
    for (const road of region.roads) {
      if (!isRoadOpen(road, ctx)) continue;
      let next: string | null = null;
      if (road.from === cur) next = road.to;
      else if (road.bidirectional !== false && road.to === cur) next = road.from;
      if (!next || seen.has(next)) continue;
      const nextPath = [...path, next];
      if (next === toId) {
        return { allowed: true, path: nextPath, message: '' };
      }
      seen.add(next);
      queue.push(nextPath);
    }
  }

  if (direct) {
    return {
      allowed: false,
      path: [],
      message: roadBlockedMessage(direct.road, direct.reverse),
      directRoad: direct.road,
    };
  }

  return {
    allowed: false,
    path: [],
    message: '尚无已打通的路线可直接抵达该区域。',
  };
}
