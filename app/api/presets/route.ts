import { NextResponse } from 'next/server';
import { PresetRepository } from '@/lib/db';

export const runtime = 'nodejs';
const repo = new PresetRepository();

export async function GET() { return NextResponse.json(repo.list()); }

export async function POST(req: Request) {
  const { name, filters } = await req.json();
  if (!name || typeof name !== 'string') return NextResponse.json({ error: 'Name required' }, { status: 400 });
  return NextResponse.json(repo.save(name.trim().slice(0, 60), filters ?? {}));
}

export async function DELETE(req: Request) {
  const id = Number(new URL(req.url).searchParams.get('id'));
  if (id) repo.remove(id);
  return NextResponse.json({ ok: true });
}
