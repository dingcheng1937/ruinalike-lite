/**
 * Lightweight, zero-DOM deterministic action timeline recorder for inspecting
 * player/enemy action phases, input buffer consumption, single-settlement verification,
 * and legacy-vs-unified comparisons.
 */

export type TimelineChannel =
  | 'state'
  | 'input'
  | 'buffer'
  | 'strike'
  | 'defense'
  | 'interrupt'
  | 'resource'
  | 'enemy';

export interface TimelineEntry {
  seq: number;
  tick: number;
  timeMs: number;
  actor: string;
  channel: TimelineChannel;
  phase: string;
  detail: string;
  actionId?: number;
  settled?: boolean;
  hp?: number;
  stamina?: number;
  ammo?: number;
  durability?: number;
}

export interface TimelineSummary {
  totalEntries: number;
  strikeCount: number;
  maxSettlementPerAction: number;
  duplicateActionIds: number[];
  bufferQueuedCount: number;
  bufferConsumedCount: number;
  interruptCount: number;
  defenseCount: number;
  lastTimeMs: number;
}

export class CombatTimelineRecorder {
  enabled: boolean;
  maxEntries: number;
  private seq = 0;
  private items: TimelineEntry[] = [];

  constructor(enabled = false, maxEntries = 512) {
    this.enabled = enabled;
    this.maxEntries = maxEntries;
  }

  clear(): void {
    this.seq = 0;
    this.items = [];
  }

  record(entry: Omit<TimelineEntry, 'seq'>): void {
    if (!this.enabled) return;
    this.items.push({ seq: ++this.seq, ...entry });
    if (this.items.length > this.maxEntries) {
      this.items.splice(0, this.items.length - this.maxEntries);
    }
  }

  get entries(): readonly TimelineEntry[] {
    return this.items;
  }

  recent(limit = 32): readonly TimelineEntry[] {
    return this.items.slice(Math.max(0, this.items.length - limit));
  }

  settlementCounts(): Map<number, number> {
    const counts = new Map<number, number>();
    for (const item of this.items) {
      if (item.channel === 'strike' && item.settled && item.actionId !== undefined) {
        counts.set(item.actionId, (counts.get(item.actionId) ?? 0) + 1);
      }
    }
    return counts;
  }

  exportSummary(): TimelineSummary {
    const counts = this.settlementCounts();
    let maxSettlementPerAction = 0;
    const duplicateActionIds: number[] = [];
    for (const [id, count] of counts.entries()) {
      if (count > maxSettlementPerAction) maxSettlementPerAction = count;
      if (count > 1) duplicateActionIds.push(id);
    }
    let strikeCount = 0;
    let bufferQueuedCount = 0;
    let bufferConsumedCount = 0;
    let interruptCount = 0;
    let defenseCount = 0;
    for (const item of this.items) {
      if (item.channel === 'strike' && item.settled) strikeCount++;
      if (item.channel === 'buffer' && item.phase === 'queued') bufferQueuedCount++;
      if (item.channel === 'buffer' && item.phase === 'consumed') bufferConsumedCount++;
      if (item.channel === 'interrupt') interruptCount++;
      if (item.channel === 'defense') defenseCount++;
    }
    return {
      totalEntries: this.items.length,
      strikeCount,
      maxSettlementPerAction,
      duplicateActionIds,
      bufferQueuedCount,
      bufferConsumedCount,
      interruptCount,
      defenseCount,
      lastTimeMs: this.items.at(-1)?.timeMs ?? 0,
    };
  }

  formatAscii(limit = 28): string {
    return this.recent(limit)
      .map((e) => {
        const aid = e.actionId !== undefined ? `#${e.actionId}` : '';
        const t = `${String(e.timeMs).padStart(5, ' ')}ms`;
        return `${t} [T${String(e.tick).padStart(4, '0')}] ${e.actor.padEnd(6, ' ')} ${e.channel.padEnd(9, ' ')} ${e.phase.padEnd(15, ' ')} ${aid.padEnd(4, ' ')} ${e.detail}`;
      })
      .join('\n');
  }
}
