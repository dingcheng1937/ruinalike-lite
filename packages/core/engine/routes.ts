import { evaluateCondition } from './conditions.ts';
import type { EvalContext, LocationDef, RegionDef, RoadDef } from './types.ts';

export interface RouteResult {
  allowed: boolean;
  path: string[];
  message: string;
  directRoad?: RoadDef;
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
