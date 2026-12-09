import { NextResponse } from 'next/server';
import { getUpload, loadItems, logExport } from '@/lib/db';
import { FilterEngine } from '@/lib/filter';
import { exporterFor } from '@/lib/exporters';
import { filtersFromParams } from '@/lib/params';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const uploadId = Number(p.get('uploadId'));
  const up = uploadId ? getUpload(uploadId) : undefined;
  if (!up) return NextResponse.json({ error: 'Upload not found' }, { status: 404 });

  const f = filtersFromParams(p);
  const rows = new FilterEngine(loadItems(uploadId)).apply(f);
  const exporter = exporterFor(p.get('format') ?? 'csv');
  const kinds = (f.kind ?? []).map((k) => (k === 'C' ? 'Cabinets' : 'Other items'));
  const subtitle = [f.room?.join(', '), kinds.join(', '), f.category?.join(', '), f.finished?.length ? `Finished: ${f.finished.join(', ')}` : '', f.search && `"${f.search}"`]
    .filter(Boolean).join(' - ');
  const bytes = await exporter.build(rows, { job: up.job, source: up.filename, subtitle });
  logExport(uploadId, null, exporter.format);
  return new NextResponse(bytes as BodyInit, {
    headers: { 'Content-Type': exporter.mime, 'Content-Disposition': `attachment; filename="${exporter.fileName}"` },
  });
}
