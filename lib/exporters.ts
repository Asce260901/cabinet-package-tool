import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { ItemRow } from './types';

export interface ExportMeta { job: string; source: string; subtitle: string }

export abstract class Exporter {
  abstract readonly format: 'csv' | 'pdf';
  abstract readonly mime: string;
  abstract build(rows: ItemRow[], meta: ExportMeta): Promise<Uint8Array>;
  get fileName() { return `cabinet_export.${this.format}`; }
}

export class CsvExporter extends Exporter {
  readonly format = 'csv' as const;
  readonly mime = 'text/csv';
  async build(rows: ItemRow[]): Promise<Uint8Array> {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = ['Cab#,Name,Width,Height,Depth,Finished,Room,Category'].concat(
      rows.map((i) => [i.code, i.name, i.widthText, i.heightText, i.depthText, i.finished, i.room, i.category].map(esc).join(','))
    );
    return new TextEncoder().encode(lines.join('\r\n'));
  }
}

export class PdfExporter extends Exporter {
  readonly format = 'pdf' as const;
  readonly mime = 'application/pdf';
  async build(rows: ItemRow[], meta: ExportMeta): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const W = 612, H = 792, M = 40, rowH = 18;
    const cols = [['Cab#', 40], ['Name', 105], ['W', 330], ['H', 385], ['D', 440], ['Finished', 490]] as const;
    let page = doc.addPage([W, H]);
    let y = H - M;
    const header = () => {
      page.drawText(`Job ${meta.job}`, { x: M, y, size: 16, font: bold }); y -= 18;
      page.drawText(meta.subtitle || 'All items', { x: M, y, size: 10, font }); y -= 12;
      page.drawText(`Printed ${new Date().toLocaleDateString()}  |  Source: ${meta.source}`, { x: M, y, size: 8, font, color: rgb(0.4, 0.4, 0.4) }); y -= 20;
      page.drawRectangle({ x: M - 4, y: y - 5, width: W - 2 * M + 8, height: rowH, color: rgb(0.12, 0.18, 0.24) });
      for (const [t, x] of cols) page.drawText(t, { x, y, size: 9, font: bold, color: rgb(1, 1, 1) });
      y -= rowH;
    };
    header();
    rows.forEach((r, n) => {
      if (y < M + 30) { page = doc.addPage([W, H]); y = H - M; header(); }
      if (n % 2) page.drawRectangle({ x: M - 4, y: y - 5, width: W - 2 * M + 8, height: rowH, color: rgb(0.96, 0.97, 0.98) });
      const cells = [r.code, r.name.slice(0, 38), r.widthText, r.heightText, r.depthText, r.finished];
      cols.forEach(([, x], k) => page.drawText(cells[k], { x, y, size: 9, font }));
      y -= rowH;
    });
    page.drawText(`Total items: ${rows.length}`, { x: M, y: y - 8, size: 10, font: bold });
    return doc.save();
  }
}

export function exporterFor(format: string): Exporter {
  return format === 'pdf' ? new PdfExporter() : new CsvExporter();
}
