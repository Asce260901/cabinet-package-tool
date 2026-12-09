import { NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { PackageParser } from '@/lib/parser';
import { findUploadByHash, saveUpload, summarize } from '@/lib/db';

export const runtime = 'nodejs';
const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file received.' }, { status: 400 });
  if (!/\.pdf$/i.test(file.name)) return NextResponse.json({ error: 'PDF only. Please upload a .pdf file.' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'File is over 25 MB.' }, { status: 400 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 4)) !== '%PDF')
    return NextResponse.json({ error: 'That file is not a real PDF.' }, { status: 400 });

  const hash = createHash('sha256').update(bytes).digest('hex'); // before parsing, pdf.js may take over the buffer
  try {
    const pkg = await new PackageParser().parse(bytes);
    if (!pkg.items.length)
      return NextResponse.json({ error: 'No cabinet rows found. Is this a Mozaik Cabinet Production Package?' }, { status: 422 });
    const prev = findUploadByHash(hash);
    if (prev) // same file as before: show the saved copy, don't save the items twice
      return NextResponse.json({ ...summarize(prev.id, file.name, pkg), duplicateOf: { filename: prev.filename, uploadedAt: prev.uploaded_at } });
    return NextResponse.json(saveUpload(file.name, pkg, hash));
  } catch (e) {
    return NextResponse.json({ error: 'Could not read that PDF.' }, { status: 422 });
  }
}
