import fs from 'node:fs';
import { isMap, isSeq, parseDocument, YAMLMap, YAMLSeq, type Document } from 'yaml';
import {
  RegionDefSchema,
  type HotspotDef,
  type LocationDef,
  type RegionDef,
  type RoadDef,
} from '../../../packages/schema/index.ts';

function makeFlowTuple(doc: Document, pair: [number, number]): YAMLSeq {
  const seq = doc.createNode(pair) as YAMLSeq;
  seq.flow = true;
  return seq;
}

function setOrDeleteScalar(map: YAMLMap, key: string, value: unknown): void {
  if (value === undefined) {
    map.delete(key);
  } else {
    map.set(key, value);
  }
}

function syncHotspotMap(doc: Document, map: YAMLMap, spot: HotspotDef): void {
  map.set('id', spot.id);
  map.set('text', spot.text);
  setOrDeleteScalar(map, 'hint', spot.hint);
  setOrDeleteScalar(map, 'kind', spot.kind);
  setOrDeleteScalar(map, 'exitTo', spot.exitTo);
  setOrDeleteScalar(map, 'repeatable', spot.repeatable);
  map.set('action', spot.action);
  if (spot.when === undefined) {
    map.delete('when');
  } else {
    map.set('when', doc.createNode(spot.when));
  }
  map.set('pin', makeFlowTuple(doc, spot.pin));
}

function syncLocationMap(doc: Document, map: YAMLMap, loc: LocationDef): void {
  map.set('id', loc.id);
  map.set('name', loc.name);
  setOrDeleteScalar(map, 'floor', loc.floor);
  map.set('sceneImage', loc.sceneImage);
  map.set('pos', makeFlowTuple(doc, loc.pos));
  if (loc.fogRadius) {
    map.set('fogRadius', makeFlowTuple(doc, loc.fogRadius));
  } else {
    map.delete('fogRadius');
  }
  setOrDeleteScalar(map, 'pinStyle', loc.pinStyle);

  // Preserve existing hotspot AST nodes matched by id to keep inline comments
  const existingHotspotsNode = map.get('hotspots', true);
  const existingById = new Map<string, YAMLMap>();
  if (isSeq(existingHotspotsNode)) {
    for (const item of existingHotspotsNode.items) {
      if (isMap(item)) {
        const id = item.get('id');
        if (typeof id === 'string') existingById.set(id, item);
      }
    }
  }

  const nextSeq = new YAMLSeq();
  for (const spot of loc.hotspots) {
    const existing = existingById.get(spot.id);
    const node = existing ?? (doc.createNode({}) as YAMLMap);
    syncHotspotMap(doc, node, spot);
    nextSeq.items.push(node);
  }
  map.set('hotspots', nextSeq);
}

function syncRoadMap(doc: Document, map: YAMLMap, road: RoadDef): void {
  map.set('id', road.id);
  map.set('from', road.from);
  map.set('to', road.to);
  setOrDeleteScalar(map, 'kind', road.kind);
  setOrDeleteScalar(map, 'bidirectional', road.bidirectional);
  setOrDeleteScalar(map, 'shortcut', road.shortcut);
  map.set('default', road.default);
  if (road.lockBadge) {
    map.set('lockBadge', doc.createNode(road.lockBadge));
  } else {
    map.delete('lockBadge');
  }
  if (road.waypoints && road.waypoints.length > 0) {
    const wpSeq = new YAMLSeq();
    for (const pt of road.waypoints) {
      wpSeq.items.push(makeFlowTuple(doc, pt));
    }
    map.set('waypoints', wpSeq);
  } else {
    map.delete('waypoints');
  }
}

/**
 * Updates region.yaml text in-place using yaml AST Document API so top-level
 * and field comments are preserved while coordinates, hotspots, and roads stay
 * 100% compliant with RegionDefSchema.
 */
export function updateRegionYamlString(rawYaml: string, nextRegion: RegionDef): string {
  const validated = RegionDefSchema.parse(nextRegion);
  const doc = parseDocument(rawYaml);

  // Sync locations (preserving existing YAMLMap nodes & their comments by id)
  const existingLocs = doc.get('locations', true);
  const locById = new Map<string, YAMLMap>();
  if (isSeq(existingLocs)) {
    for (const item of existingLocs.items) {
      if (isMap(item)) {
        const id = item.get('id');
        if (typeof id === 'string') locById.set(id, item);
      }
    }
  }
  const nextLocSeq = new YAMLSeq();
  for (const loc of validated.locations) {
    const node = locById.get(loc.id) ?? (doc.createNode(loc) as YAMLMap);
    syncLocationMap(doc, node, loc);
    nextLocSeq.items.push(node);
  }
  doc.set('locations', nextLocSeq);

  // Sync roads (preserving existing YAMLMap nodes & their comments by id)
  const existingRoads = doc.get('roads', true);
  const roadById = new Map<string, YAMLMap>();
  if (isSeq(existingRoads)) {
    for (const item of existingRoads.items) {
      if (isMap(item)) {
        const id = item.get('id');
        if (typeof id === 'string') roadById.set(id, item);
      }
    }
  }
  const nextRoadSeq = new YAMLSeq();
  for (const road of validated.roads) {
    const node = roadById.get(road.id) ?? (doc.createNode(road) as YAMLMap);
    syncRoadMap(doc, node, road);
    nextRoadSeq.items.push(node);
  }
  doc.set('roads', nextRoadSeq);

  return doc.toString({ lineWidth: 120 });
}

export function writeRegionYamlFile(filePath: string, nextRegion: RegionDef): string {
  const raw = fs.readFileSync(filePath, 'utf8');
  const updated = updateRegionYamlString(raw, nextRegion);
  fs.writeFileSync(filePath, updated, 'utf8');
  return updated;
}
