import { fractionToDecimal } from './fractions';
import type { ItemRow, ParsedPackage, TextItem, FinishedEnd } from './types';

const FR = '(?:\\d+\\s\\d+/\\d+|\\d+/\\d+|\\d+(?:\\.\\d+)?)';
const ROW = new RegExp(
  `^(R(\\d+)([CN])(\\d+))\\s+(.*?)\\s+(${FR})\\s+(${FR})\\s+(${FR})\\s+(None|Left|Right|Both)$`
);

// Reads a Mozaik "Cabinet Production Package" PDF and turns it into items.
export class PackageParser {
  async parse(data: Uint8Array): Promise<ParsedPackage> {
    const pages = await this.extractPages(data);
    return this.parsePages(pages);
  }

  private async extractPages(data: Uint8Array): Promise<TextItem[][]> {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data, useSystemFonts: true, isEvalSupported: false }).promise;
    const pages: TextItem[][] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      pages.push(
        tc.items
          .filter((t: any) => typeof t.str === 'string')
          .map((t: any) => ({ str: t.str as string, x: t.transform[4] as number, y: t.transform[5] as number }))
      );
    }
    return pages;
  }

  // Group text pieces that sit on the same line, left to right.
  private toLines(items: TextItem[]): string[] {
    const rows: { y: number; t: TextItem[] }[] = [];
    items
      .filter((t) => t.str.trim())
      .sort((a, b) => b.y - a.y || a.x - b.x)
      .forEach((t) => {
        const r = rows.find((r) => Math.abs(r.y - t.y) <= 2.5);
        if (r) r.t.push(t);
        else rows.push({ y: t.y, t: [t] });
      });
    return rows.map((r) =>
      r.t.sort((a, b) => a.x - b.x).map((t) => t.str.trim()).join(' ').replace(/\s+/g, ' ')
    );
  }

  // Studio rule (confirmed): Wall if the name says wall; Tall if it says tall, oven or pantry;
  // any other cabinet is a Base cabinet. Floating and miter fold shelves are Shelf.
  private categorize(name: string, kind: string): string {
    const n = name.toLowerCase();
    if (/floating shelf|mitt?er fold shelf/.test(n)) return 'Shelf';
    if (kind === 'C') {
      if (/\bwall\b/.test(n)) return 'Wall';
      if (/\b(tall|oven|pantry)\b/.test(n)) return 'Tall';
      return 'Base';
    }
    if (/applied dr|applied door/.test(n)) return 'Applied Door';
    if (/toe|^tk/.test(n)) return 'Toekick';          // "Toe Base" is a toekick (confirmed)
    if (/filler|^tf|^bf/.test(n)) return 'Filler';     // TF = tall filler, BF = base filler (confirmed)
    // TEP / WEP / BEP = tall / wall / base end panel (confirmed)
    if (/panel|^(tep|wep|bep)\b|^fp|^pnl/.test(n)) return 'Panel';
    return 'Other';
  }

  parsePages(pages: TextItem[][]): ParsedPackage {
    const out: ParsedPackage = { job: '', exportDate: '', rooms: [], items: [], skipped: [], missing: [] };
    const roomNames = new Map<number, string>(); // room number -> name, kept across pages
    const seen = new Map<string, string>();      // Cab# -> the line it came from
    pages.forEach((page, p) => {
      let room: string | null = null;
      for (const line of this.toLines(page)) {
        let m: RegExpMatchArray | null;
        if ((m = line.match(/^Job:\s*(.+)$/))) out.job ||= m[1].trim();
        else if (!out.exportDate && (m = line.match(/(\d\d\/\d\d\/\d{4})/))) out.exportDate = m[1];
        if ((m = line.match(/Floor Plan for (.+?)(?:\s*\(Page.*)?$/))) room = m[1].trim();
        if (/^Cab#\s/.test(line) || /^Doors:|^Materials|^Prefinished/.test(line)) continue;
        if (!/^R\d+[CN]\d+\s/.test(line)) continue;

        const skip = (reason: string) => out.skipped.push({ line, page: p + 1, reason });
        const r = line.match(ROW);
        if (!r) { skip('Does not match the row layout (a size or the finished end is missing or written wrong)'); continue; }
        const sizes = [r[6], r[7], r[8]].map(fractionToDecimal);
        if (sizes.some((n) => !Number.isFinite(n) || n <= 0)) { skip('A size is zero or not a real number'); continue; }
        if (seen.has(r[1])) {
          skip(seen.get(r[1]) === line ? 'Exact copy of an earlier row (duplicate)' : `Same Cab# as an earlier row with different values`);
          continue;
        }
        seen.set(r[1], line);

        const roomNo = Number(r[2]);
        // A table that runs onto the next page keeps its room name even if that page has no header.
        if (room && !roomNames.has(roomNo)) roomNames.set(roomNo, room);
        const item: ItemRow = {
          code: r[1], roomNo, kind: r[3] as 'C' | 'N', seq: Number(r[4]),
          name: r[5], category: this.categorize(r[5], r[3]),
          widthText: r[6], heightText: r[7], depthText: r[8],
          width: sizes[0], height: sizes[1], depth: sizes[2],
          finished: r[9] as FinishedEnd, room: roomNames.get(roomNo) ?? room ?? `Room ${r[2]}`,
        };
        out.items.push(item);
        if (!out.rooms.includes(item.room)) out.rooms.push(item.room);
      }
    });
    out.missing = this.findMissing(out);
    return out;
  }

  // Mozaik numbers rows 1, 2, 3... inside each room and kind (R8C1, R8C2...).
  // A number that is neither parsed nor skipped means a row was lost somewhere.
  private findMissing(out: ParsedPackage): string[] {
    const found = new Set([...out.items.map((i) => i.code), ...out.skipped.map((s) => s.line.split(' ')[0])]);
    const max = new Map<string, number>();
    for (const code of found) {
      const m = code.match(/^(R\d+[CN])(\d+)$/);
      if (m) max.set(m[1], Math.max(max.get(m[1]) ?? 0, Number(m[2])));
    }
    const missing: string[] = [];
    for (const [prefix, n] of max) for (let k = 1; k <= n; k++) if (!found.has(prefix + k)) missing.push(prefix + k);
    return missing;
  }
}
