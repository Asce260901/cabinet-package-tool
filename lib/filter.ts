import type { Filters, ItemRow } from './types';

export class FilterEngine {
  constructor(private items: ItemRow[]) {}

  // Filters stack (AND between filters); inside one filter any picked value matches (OR).
  apply(f: Filters): ItemRow[] {
    const q = (f.search ?? '').toLowerCase();
    const ok = (list: readonly string[] | undefined, v: string) => !list || list.length === 0 || list.includes(v);
    return this.items.filter(
      (i) =>
        ok(f.room, i.room) &&
        ok(f.kind, i.kind) &&
        ok(f.category, i.category) &&
        ok(f.finished, i.finished) &&
        (!q || `${i.code} ${i.name} ${i.widthText} ${i.heightText} ${i.depthText} ${i.room}`.toLowerCase().includes(q))
    );
  }

  // Generic sort: works on any key of any object type.
  static sortBy<T, K extends keyof T>(rows: T[], key: K, dir: 1 | -1 = 1): T[] {
    return [...rows].sort((a, b) => {
      const x = a[key], y = b[key];
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
      return String(x).localeCompare(String(y)) * dir;
    });
  }

  // Recursive group-by: groupBy(rows, ['room','category']) -> { Kitchen: { Wall: [...] } }
  static groupBy<T>(rows: T[], keys: (keyof T)[]): any {
    if (keys.length === 0) return rows;
    const [first, ...rest] = keys;
    const groups: Record<string, T[]> = {};
    for (const r of rows) (groups[String(r[first])] ||= []).push(r);
    const out: Record<string, any> = {};
    for (const k of Object.keys(groups)) out[k] = FilterEngine.groupBy(groups[k], rest);
    return out;
  }
}
