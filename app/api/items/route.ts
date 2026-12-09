import { NextResponse } from 'next/server';
import { loadItems } from '@/lib/db';
import { FilterEngine } from '@/lib/filter';
import { filtersFromParams } from '@/lib/params';
import type { ItemRow } from '@/lib/types';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const uploadId = Number(p.get('uploadId'));
  if (!uploadId) return NextResponse.json({ error: 'uploadId required' }, { status: 400 });
  const all = loadItems(uploadId);
  const rows = FilterEngine.sortBy(new FilterEngine(all).apply(filtersFromParams(p)), 'id' as keyof ItemRow);
  return NextResponse.json({ total: all.length, items: rows });
}
