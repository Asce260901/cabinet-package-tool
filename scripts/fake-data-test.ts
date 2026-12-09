// Random fake-data test: builds fake package pages, runs them through the parser, checks nothing is lost.
import { PackageParser } from '../lib/parser';
import { fractionToDecimal } from '../lib/fractions';
import type { TextItem } from '../lib/types';

const rnd = (n: number) => Math.floor(Math.random() * n);
const frac = () => { const w = 1 + rnd(96); const f = ['', ' 1/2', ' 1/4', ' 3/4', ' 5/8', ' 15/16'][rnd(6)]; return `${w}${f}`; };
const names = ['Wall Pair Door', 'Base 2 Drawer', 'Tall Pair Doors', 'Left End Panel', 'Toe Base', 'BF3'];
const COUNT = 200;
const items: TextItem[] = [{ str: 'Job: 99 - Fake', x: 257, y: 714 }, { str: 'Floor Plan for Test Room', x: 240, y: 694 }];
const expected: string[] = [];
for (let n = 1; n <= COUNT; n++) {
  const kind = rnd(2) ? 'C' : 'N', y = 5000 - n * 14;
  const row = [`R1${kind}${n}`, names[rnd(names.length)], frac(), frac(), frac(), ['None', 'Left', 'Right', 'Both'][rnd(4)]];
  expected.push(row.join('|'));
  [[row[0], 40], [row[1], 97], [row[2], 357], [row[3], 414], [row[4], 472], [row[5], 529]].forEach(([s, x]) => items.push({ str: s as string, x: x as number, y }));
}
const pkg = new PackageParser().parsePages([items]);
let bad = 0;
pkg.items.forEach((i, k) => { if ([i.code, i.name, i.widthText, i.heightText, i.depthText, i.finished].join('|') !== expected[k]) bad++; });
console.log(`Fake rows: ${COUNT} | parsed: ${pkg.items.length} | skipped: ${pkg.skipped.length} | mismatches: ${bad}`);
console.log('34 1/2 ->', fractionToDecimal('34 1/2'), '| 3/4 ->', fractionToDecimal('3/4'));
const ok = pkg.items.length === COUNT && bad === 0 && pkg.skipped.length === 0;
console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1);
