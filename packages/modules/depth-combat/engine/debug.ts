import type { CombatDebugEvent } from './combat-types.ts';

/** Append a bounded, rounded debug event used by deterministic browser regression. */
export function appendDebugEvent(
  events: CombatDebugEvent[],
  event: Omit<CombatDebugEvent, 'time'>,
  time: number,
): void {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const range = event.range
    ? {
        x: round(event.range.x),
        y: round(event.range.y),
        w: round(event.range.w),
        h: round(event.range.h),
        depth: round(event.range.depth),
        lateral: round(event.range.lateral),
      }
    : undefined;
  events.push({
    ...event,
    time: round(time),
    x: event.x === undefined ? undefined : round(event.x),
    y: event.y === undefined ? undefined : round(event.y),
    depth: event.depth === undefined ? undefined : round(event.depth),
    lateral: event.lateral === undefined ? undefined : round(event.lateral),
    u: event.u === undefined ? undefined : round(event.u),
    v: event.v === undefined ? undefined : round(event.v),
    range,
  });
  if (events.length > 64) events.shift();
}
