import { readCatalog } from '../catalog.ts';
import { keyOf } from '../search.ts';
import { quantity, type Trial } from '../trial.ts';

// Reconcile receipts against the real kit. No inventory is generated or modified here.
// These loadouts have no free shots, ammo recovery, or ranged durability discounts.
export function auditTrials(trials: Trial[]) {
  const catalog = readCatalog();
  const recipes = new Map(catalog.recipes.map((r) => [r.id, r]));
  const items = new Map(catalog.items.map((i) => [i.id, i]));
  const totals = {
    rooms: 0,
    shots: 0,
    ammo: 0,
    repairs: 0,
    crafts: 0,
    herbs: 0,
    healed: 0,
    reloads: 0,
    completed: 0,
    canceled: 0,
  };
  for (const t of trials)
    for (const r of t.rooms) {
      const check = (ok: boolean, note: string) => {
        if (!ok) throw new Error(keyOf(t.setup) + ' 第 ' + r.room + ' 房对账失败，' + note);
      };
      const { repairs, trace } = r.pack!;
      totals.rooms++;
      totals.shots += r.shots.length;
      totals.repairs += repairs.length;
      totals.healed += trace.healed;
      totals.reloads += r.reloads.length;
      totals.completed += trace.reloaded.length;
      totals.canceled += trace.canceled.length;
      check(
        trace.reloaded.length + trace.canceled.length <= r.reloads.length,
        '上弦完成或取消次数过多',
      );
      for (const id of new Set(['arrow', 'piercer', 'bolt', ...r.shots.map((s) => s.ammo)])) {
        const spent = quantity(r.before, id) - quantity(r.after, id);
        check(
          spent === (r.net[id] ?? 0) &&
            spent === r.shots.filter((s) => s.ammo === id).length &&
            spent <= (r.before.gear[id] ?? 0),
          id + ' 射击与装备弹药不符',
        );
        totals.ammo += spent;
      }
      for (const id of ['bow', 'crossbow']) {
        check(
          (r.wear[id] ?? 0) === r.shots.filter((s) => s.weapon === id).length,
          id + ' 远程磨损不符',
        );
      }
      const herbs = quantity(r.before, 'green_herb') - quantity(r.after, 'green_herb');
      check(
        herbs >= 0 && herbs <= (r.before.gear.green_herb ?? 0) && herbs > 0 === trace.healed > 0,
        '治疗与装备绿草不符',
      );
      totals.herbs += herbs;
      // The first-room starter kit has already been assembled at the first snapshot.
      if (r.room === 1) continue;
      const prior = t.rooms[r.room - 2].rewards!.after;
      const changes = new Map<string, number>();
      const add = (id: string, n: number) => changes.set(id, (changes.get(id) ?? 0) + n);
      for (const action of r.actions.filter((a) => a.startsWith('craft_'))) {
        const recipe = recipes.get(action);
        if (!recipe) throw new Error('未找到配方 ' + action);
        for (const id of recipe.ingredients) add(id, -1);
        add(recipe.result, recipe.count);
        totals.crafts++;
      }
      for (const fix of repairs) {
        const rule = items.get(fix.id)?.repair;
        const before = prior.condition.find((i) => i.id === fix.id);
        const after = r.before.condition.find((i) => i.uid === before?.uid);
        check(
          !!rule &&
            !!before &&
            !!after &&
            rule.mat === fix.material &&
            rule.gain === fix.capacity &&
            fix.gain === after.durability - before.durability &&
            fix.gain > 0 &&
            fix.gain <= fix.capacity,
          fix.id + ' 修理记录不符',
        );
        add(fix.material, -1);
      }
      for (const [id, delta] of changes) {
        check(quantity(r.before, id) - quantity(prior, id) === delta, id + ' 材料或产物不符');
      }
    }
  return totals;
}
