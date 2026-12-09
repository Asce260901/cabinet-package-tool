// Edge-case tests. Every test starts from the real 513 B production package and changes one thing
// (breaks a row, deletes a row, copies a row, moves text around, uploads the same file twice...)
// to check the parser and the upload route catch it instead of losing or double-counting a cabinet.
// Run: npm run test:edge
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { PackageParser } from '../lib/parser';
import { fractionToDecimal } from '../lib/fractions';
import type { ParsedPackage, TextItem } from '../lib/types';

const SAMPLE = 'samples/513_B_Cabinet_Production_Package.pdf';
const results: { group: string; name: string; ok: boolean; detail: string }[] = [];
function check(group: string, name: string, ok: boolean, detail = '') {
  results.push({ group, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${group}] ${name}${detail ? '  -> ' + detail : ''}`);
}

type Pages = TextItem[][];
const clone = (p: Pages): Pages => p.map((pg) => pg.map((t) => ({ ...t })));
const parser = new PackageParser();
const run = (p: Pages): ParsedPackage => parser.parsePages(p);

// Find the text pieces that make up one table row (same line as its Cab#).
function rowPieces(pages: Pages, code: string): { page: number; pieces: TextItem[] } {
  for (let p = 0; p < pages.length; p++) {
    const head = pages[p].find((t) => t.str.trim() === code);
    // The PDF also stores the blank spaces between columns as pieces; leave those out.
    if (head) return { page: p, pieces: pages[p].filter((t) => t.str.trim() && Math.abs(t.y - head.y) <= 2.5).sort((a, b) => a.x - b.x) };
  }
  throw new Error('row not found: ' + code);
}
// Replace the n-th piece of a row (0 = Cab#, last = finished end) with new text.
function setPiece(pages: Pages, code: string, fromEnd: number, text: string) {
  const { pieces } = rowPieces(pages, code);
  pieces[pieces.length - 1 - fromEnd].str = text;
}
function summary(r: ParsedPackage) {
  return `parsed ${r.items.length}, skipped ${r.skipped.length}, missing ${r.missing.length ? r.missing.join('/') : 0}`;
}

(async () => {
  const bytes = new Uint8Array(fs.readFileSync(SAMPLE));
  const real: Pages = await (parser as any).extractPages(bytes.slice());
  const base = run(clone(real));

  // ---------- 0. Baseline: the real file, untouched ----------
  check('Baseline', 'Real 513 B package reads 65 of 65 rows', base.items.length === 65 && base.skipped.length === 0 && base.missing.length === 0, summary(base));

  // ---------- 1. Fractions ----------
  const cases: [string, number][] = [['34 1/2', 34.5], ['3/4', 0.75], ['11 15/16', 11.9375], ['74 3/8', 74.375], ['24', 24], ['23.5', 23.5], ['1 1/16', 1.0625]];
  for (const [t, v] of cases) check('Fractions', `"${t}" -> ${v}`, Math.abs(fractionToDecimal(t) - v) < 1e-9, String(fractionToDecimal(t)));
  check('Fractions', 'Every size in the real job turns into a real number', base.items.every((i) => [i.width, i.height, i.depth].every((n) => Number.isFinite(n) && n > 0)));
  check('Fractions', 'Original fraction text is kept for display (all 65 rows)', base.items.every((i) => fractionToDecimal(i.widthText) === i.width && fractionToDecimal(i.heightText) === i.height && fractionToDecimal(i.depthText) === i.depth));
  {
    const p = clone(real); setPiece(p, 'R8C3', 2, '1/0'); const r = run(p);
    check('Fractions', 'A size like "1/0" (divide by zero) is skipped, not saved as Infinity', r.items.length === 64 && r.skipped[0]?.line.startsWith('R8C3'), r.skipped[0]?.reason ?? '');
  }
  {
    const p = clone(real); setPiece(p, 'R8C4', 1, '0'); const r = run(p);
    check('Fractions', 'A size of 0 is skipped', r.items.length === 64 && r.skipped[0]?.line.startsWith('R8C4'), r.skipped[0]?.reason ?? '');
  }

  // ---------- 2. Malformed rows ----------
  {
    const p = clone(real);
    const { pieces, page } = rowPieces(p, 'R8C7'); const h = pieces[pieces.length - 3];
    p[page] = p[page].filter((t) => t !== h);                     // height missing
    setPiece(p, 'R1N3', 1, 'abc');                                 // text where a number should be
    setPiece(p, 'R8N5', 0, 'Lft');                                 // finished end written wrong
    setPiece(p, 'R1C2', 2, '34 1/2/');                             // garbled fraction
    const r = run(p);
    const codes = r.skipped.map((s) => s.line.split(' ')[0]).sort();
    check('Malformed rows', '4 broken rows are skipped, the other 61 still read', r.items.length === 61 && r.skipped.length === 4, summary(r));
    check('Malformed rows', 'The skipped list names the right rows', JSON.stringify(codes) === JSON.stringify(['R1C2', 'R1N3', 'R8C7', 'R8N5']), codes.join(', '));
    check('Malformed rows', 'Each skipped row has its page number and a reason', r.skipped.every((s) => s.page >= 1 && s.reason.length > 0));
    check('Malformed rows', 'Broken rows are not reported as missing (they are already listed as skipped)', r.missing.length === 0);
  }

  // ---------- 3. Skipped / lost records ----------
  {
    const p = clone(real); const { pieces, page } = rowPieces(p, 'R8C12');
    p[page] = p[page].filter((t) => !pieces.includes(t)); const r = run(p);
    check('Lost rows', 'A row that is gone from the text (R8C12) shows up as missing', r.items.length === 64 && JSON.stringify(r.missing) === '["R8C12"]', summary(r));
  }
  {
    const p = clone(real);
    for (const c of ['R1C3', 'R1N7', 'R8N10']) { const { pieces, page } = rowPieces(p, c); p[page] = p[page].filter((t) => !pieces.includes(t)); }
    const r = run(p);
    check('Lost rows', 'Three lost rows in two rooms are all reported', JSON.stringify(r.missing.sort()) === JSON.stringify(['R1C3', 'R1N7', 'R8N10']), r.missing.join(', '));
  }
  {
    const p = clone(real); const { pieces, page } = rowPieces(p, 'R8N21');
    p[page] = p[page].filter((t) => !pieces.includes(t)); const r = run(p);
    // Known limit: if the LAST row of a room is lost, nothing comes after it to show a gap.
    check('Lost rows', 'Known limit: losing the last row of a room (R8N21) cannot be seen from the numbers', r.items.length === 64 && r.missing.length === 0, 'counts still show 64 instead of 65');
  }

  // ---------- 4. Duplicate rows inside one file ----------
  {
    const p = clone(real); const { pieces, page } = rowPieces(p, 'R8C2');
    p[page].push(...pieces.map((t) => ({ ...t, y: t.y - 400 })));   // same row printed twice
    const r = run(p);
    check('Duplicates', 'A row printed twice is only counted once', r.items.length === 65 && r.skipped.length === 1 && /duplicate/i.test(r.skipped[0].reason), summary(r));
  }
  {
    const p = clone(real); const { pieces, page } = rowPieces(p, 'R1C4');
    const copy = pieces.map((t) => ({ ...t, y: t.y - 300 })); copy[copy.length - 4].str = '31';
    p[page].push(...copy); const r = run(p);
    check('Duplicates', 'Same Cab# with different sizes is flagged, first one kept', r.items.length === 65 && r.items.find((i) => i.code === 'R1C4')!.widthText === '30' && r.skipped.length === 1, r.skipped[0]?.reason ?? '');
  }

  // ---------- 5. Unusual layouts ----------
  {
    const p = clone(real).map((pg) => pg.sort(() => Math.random() - 0.5)); const r = run(p);
    check('Layouts', 'Text pieces in random order inside the PDF still give the same 65 rows', r.items.length === 65 && r.items.map((i) => i.code).join() === base.items.map((i) => i.code).join(), summary(r));
  }
  {
    const p = clone(real).map((pg) => pg.map((t) => ({ ...t, y: t.y + (Math.random() * 2 - 1) }))); const r = run(p);
    check('Layouts', 'Text pieces shifted up/down by up to 1 point still line up', r.items.length === 65 && r.skipped.length === 0, summary(r));
  }
  {
    const p = clone(real);
    const hdr = p.findIndex((pg) => pg.some((t) => /Page 2 of 2/.test(t.str)));
    p[hdr] = p[hdr].filter((t) => !/Floor Plan for/.test(t.str) && !/Page 2 of 2/.test(t.str));
    const r = run(p);
    const kitchen = r.items.filter((i) => i.room === 'Kitchen').length;
    check('Layouts', 'Kitchen table continued on a page with no room header still goes to Kitchen', hdr >= 0 && kitchen === 48 && !r.rooms.some((x) => x.startsWith('Room ')), `page ${hdr + 1}, Kitchen items ${kitchen}, rooms ${r.rooms.join('/')}`);
  }
  {
    const p = clone(real); const { pieces, page } = rowPieces(p, 'R8C9'); const last = pieces[pieces.length - 1];
    p[page].push({ str: '36', x: last.x + 60, y: last.y });            // stray floor-plan number on the same line
    const r = run(p);
    check('Layouts', 'A stray drawing number on a row makes it skipped and listed, never read wrong', r.items.length === 64 && r.skipped[0]?.line.startsWith('R8C9'), summary(r));
  }
  {
    const p = clone(real); setPiece(p, 'R8C1', 4, 'Base 2 Drawer 18'); const r = run(p);
    check('Layouts', 'A cabinet name with numbers in it ("Base 2 Drawer 18") keeps its sizes right', r.items.find((i) => i.code === 'R8C1')?.name === 'Base 2 Drawer 18' && r.items.length === 65);
  }
  {
    // Bigger job: the real rooms copied 10 times under new room numbers (R1..R80).
    const big: Pages = [];
    for (let k = 0; k < 10; k++) big.push(...clone(real).map((pg) => pg.map((t) => ({ ...t, str: t.str.replace(/^R(\d+)([CN]\d+)$/, (_, n, rest) => `R${Number(n) + k * 10}${rest}`) }))));
    const t0 = performance.now(); const r = run(big); const ms = performance.now() - t0;
    check('Layouts', 'A 30-page, 20-room job (real rooms copied 10x) reads all 650 rows', r.items.length === 650 && r.skipped.length === 0 && r.missing.length === 0, `${summary(r)} in ${ms.toFixed(0)} ms`);
  }

  // ---------- 6. Upload route: wrong files and duplicate uploads ----------
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cabtool-'));
  process.env.DB_FILE = path.join(tmp, 'test.db');                  // throwaway database, the real one is not touched
  const { POST } = await import('../app/api/upload/route');
  const { getDb } = await import('../lib/db');
  const post = async (data: Uint8Array | string, name: string) => {
    const fd = new FormData(); fd.append('file', new File([data as any], name, { type: 'application/pdf' }));
    const res = await POST(new Request('http://x/api/upload', { method: 'POST', body: fd }));
    return { status: res.status, body: await res.json() as any };
  };
  const itemCount = () => (getDb().prepare('SELECT COUNT(*) AS n FROM items').get() as { n: number }).n;
  const uploadCount = () => (getDb().prepare('SELECT COUNT(*) AS n FROM uploads').get() as { n: number }).n;

  const first = await post(bytes.slice(), '513_B_Cabinet_Production_Package.pdf');
  check('Uploads', 'First upload of the real file is saved (65 items)', first.status === 200 && first.body.items.length === 65 && !first.body.duplicateOf && itemCount() === 65);
  const again = await post(bytes.slice(), '513_B_Cabinet_Production_Package.pdf');
  check('Uploads', 'Same file uploaded again is caught and nothing is saved twice', again.status === 200 && !!again.body.duplicateOf && again.body.uploadId === first.body.uploadId && itemCount() === 65 && uploadCount() === 1,
    `items in database: ${itemCount()}, uploads: ${uploadCount()}`);
  const renamed = await post(bytes.slice(), 'copy of 513B (2).pdf');
  check('Uploads', 'Same file with a different name is still caught', !!renamed.body.duplicateOf && itemCount() === 65);
  const changedPdf = await PDFDocument.load(bytes.slice()); changedPdf.setTitle('re-export');
  const changed = await post(await changedPdf.save(), '513_B_reexport.pdf');
  check('Uploads', 'A different file (re-exported package) is saved as a new upload', changed.status === 200 && !changed.body.duplicateOf && changed.body.uploadId !== first.body.uploadId && itemCount() === 130);
  const notPdf = await post('Cab# Name Width Height Depth', 'fake.pdf');
  check('Uploads', 'A text file renamed to .pdf is refused', notPdf.status === 400, notPdf.body.error);
  const wrongExt = await post(bytes.slice(), 'package.csv');
  check('Uploads', 'A file that is not .pdf is refused', wrongExt.status === 400, wrongExt.body.error);
  const blank = await PDFDocument.create(); blank.addPage().drawText('Hello');
  const empty = await post(await blank.save(), 'blank.pdf');
  check('Uploads', 'A real PDF with no cabinet table is refused with a clear message', empty.status === 422, empty.body.error);
  const broken = new Uint8Array([...new TextEncoder().encode('%PDF-1.7\n'), 1, 2, 3, 4]);
  const brk = await post(broken, 'broken.pdf');
  check('Uploads', 'A damaged PDF is refused instead of crashing', brk.status === 422, brk.body.error);

  // ---------- Result ----------
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
  fs.writeFileSync(path.join(tmp, 'results.json'), JSON.stringify(results, null, 2));
  if (process.env.RESULTS_OUT) fs.writeFileSync(process.env.RESULTS_OUT, JSON.stringify(results, null, 2));
  process.exit(failed.length ? 1 : 0);
})();
