'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import type { Filters, ItemRow, Preset } from '@/lib/types';

type View = 'upload' | 'items' | 'presets';
interface Upload {
  uploadId: number; job: string; rooms: string[]; items: ItemRow[]; skipped: number; filename: string;
  skippedRows: { line: string; page: number; reason: string }[]; missing: string[];
  duplicateOf?: { filename: string; uploadedAt: string };
}
type ListKey = 'room' | 'kind' | 'category' | 'finished';
const EMPTY: Filters = { room: [], kind: [], category: [], finished: [], search: '' };
const KIND_LABEL: Record<string, string> = { C: 'Cabinets', N: 'Other items' };
type SortKey = keyof ItemRow;
const COLS: [SortKey, string][] = [['id', 'Cab#'], ['name', 'Name'], ['width', 'Width'], ['height', 'Height'], ['depth', 'Depth'], ['finished', 'Finished'], ['room', 'Room'], ['category', 'Category']];

// Older presets may hold a single string instead of a list.
const asList = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' && v ? [v] : []);
function normalize(f: Partial<Filters>): Filters {
  return { room: asList(f.room), kind: asList(f.kind) as Filters['kind'], category: asList(f.category), finished: asList(f.finished), search: f.search ?? '' };
}

function qs(uploadId: number, f: Filters, extra: Record<string, string> = {}) {
  const p = new URLSearchParams({ uploadId: String(uploadId), ...extra });
  (['room', 'kind', 'category', 'finished'] as ListKey[]).forEach((k) => (f[k] ?? []).forEach((v) => p.append(k, v)));
  if (f.search) p.set('search', f.search);
  return p.toString();
}

// A list of checkboxes; ticking several boxes shows items that match any of them.
function CheckList({ options, picked, onToggle, label = (v) => v }: {
  options: string[]; picked: string[]; onToggle: (v: string) => void; label?: (v: string) => string;
}) {
  return (<div className="checks">{options.map((o) => (
    <label key={o} className="opt"><input type="checkbox" checked={picked.includes(o)} onChange={() => onToggle(o)} /> {label(o)}</label>))}
    {picked.length === 0 && <div className="any">Any</div>}</div>);
}

export default function Home() {
  const [view, setView] = useState<View>('upload');
  const [up, setUp] = useState<Upload | null>(null);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [debounced, setDebounced] = useState('');
  const [rows, setRows] = useState<ItemRow[]>([]);
  const [total, setTotal] = useState(0);
  const [sortKey, setSortKey] = useState<SortKey>('id');
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [presets, setPresets] = useState<Preset[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadPresets = useCallback(() => fetch('/api/presets').then((r) => r.json()).then(setPresets), []);
  useEffect(() => { loadPresets(); }, [loadPresets]);

  // search debounce (200 ms)
  useEffect(() => { const t = setTimeout(() => setDebounced(filters.search ?? ''), 200); return () => clearTimeout(t); }, [filters.search]);

  const active: Filters = { ...filters, search: debounced };
  useEffect(() => {
    if (!up) return;
    fetch('/api/items?' + qs(up.uploadId, active)).then((r) => r.json()).then((d) => { setRows(d.items); setTotal(d.total); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [up, JSON.stringify([filters.room, filters.kind, filters.category, filters.finished]), debounced]);

  async function upload(file: File) {
    setError('');
    if (!/\.pdf$/i.test(file.name)) { setError('PDF only. Please upload a .pdf file.'); return; }
    const fd = new FormData(); fd.append('file', file);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) { setError(data.error || 'Upload failed.'); return; }
    setUp(data); setFilters(EMPTY); setDebounced('');
  }
  async function loadSample() {
    const blob = await (await fetch('/sample.pdf')).blob();
    upload(new File([blob], '513_B_Cabinet_Production_Package.pdf', { type: 'application/pdf' }));
  }
  async function savePreset() {
    const name = prompt('Name this preset:'); if (!name) return;
    await fetch('/api/presets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, filters: active }) });
    loadPresets();
  }
  async function delPreset(id: number) { await fetch('/api/presets?id=' + id, { method: 'DELETE' }); loadPresets(); }
  function download(format: 'csv' | 'pdf') { if (up) window.location.href = '/api/export?' + qs(up.uploadId, active, { format }); }

  const sorted = [...rows].sort((a, b) => {
    const x = a[sortKey], y = b[sortKey];
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sortDir;
  });
  const cats = up ? [...new Set(up.items.map((i) => i.category))].sort() : [];
  const toggle = (k: ListKey) => (v: string) => {
    const cur = (filters[k] ?? []) as string[];
    setFilters({ ...filters, [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  // One chip per picked value; clicking a chip removes that pick.
  const chips: { key: string; text: string; remove: () => void }[] = [
    ...(['room', 'kind', 'category', 'finished'] as ListKey[]).flatMap((k) => ((filters[k] ?? []) as string[]).map((v) => ({
      key: k + v, text: `${{ room: 'Room', kind: 'Type', category: 'Category', finished: 'Finished' }[k]}: ${k === 'kind' ? KIND_LABEL[v] : v}`, remove: () => toggle(k)(v),
    }))),
    ...(debounced ? [{ key: 'search', text: `Search: ${debounced}`, remove: () => { setFilters({ ...filters, search: '' }); setDebounced(''); } }] : []),
  ];
  const listText = (v: unknown, f: (s: string) => string = (s) => s) => asList(v).map(f).join(', ') || 'Any';

  return (
    <>
      <header><b>Cutlist Tool</b>
        <nav>{(['upload', 'items', 'presets'] as View[]).map((v) => (
          <a key={v} className={view === v ? 'on' : ''} onClick={() => setView(v === 'items' && !up ? 'upload' : v)}>{v[0].toUpperCase() + v.slice(1)}</a>))}</nav>
      </header>
      <main>
        {view === 'upload' && (<section>
          <h2>1. Upload a production package</h2>
          <div className={'drop' + (over ? ' over' : '')}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) upload(f); }}>
            Drag a Mozaik cabinet production package here (.pdf)<br />
            <button onClick={() => fileRef.current?.click()}>Browse files</button>
            <button className="sec" onClick={loadSample}>Use sample (513 B)</button>
            <input ref={fileRef} type="file" accept="application/pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
            <div style={{ fontSize: 12, marginTop: 8 }}>Max 25 MB. Only PDF files are accepted.</div>
          </div>
          {error && <div className="warn" style={{ marginTop: 12 }}><b>{error}</b></div>}
          {up && (<>
            <div className="stats">
              <div className="stat"><small>File</small><b style={{ fontSize: 13 }}>{up.filename}</b></div>
              <div className="stat"><small>Job</small><span>{up.job}</span></div>
              <div className="stat"><small>Rooms found</small><span>{up.rooms.length}</span></div>
              <div className="stat"><small>Items parsed</small><span>{up.items.length}</span></div>
              <div className="stat"><small>Rows skipped</small><span style={{ color: up.skipped ? '#c05621' : '#2f855a' }}>{up.skipped}</span></div>
            </div>
            {up.duplicateOf && <div className="warn"><b>This file was already uploaded</b> ({up.duplicateOf.filename}, {new Date(up.duplicateOf.uploadedAt).toLocaleString()}). Showing that saved copy so nothing gets counted twice.</div>}
            {up.missing.length > 0 && <div className="warn"><b>Missing Cab# numbers: {up.missing.join(', ')}.</b> Check these against the paper package before cutting.</div>}
            {up.skippedRows.length > 0 && <div className="warn"><b>Rows that could not be read:</b>
              <ul style={{ margin: '6px 0 0 18px' }}>{up.skippedRows.map((s, k) => <li key={k}>Page {s.page}: <code>{s.line}</code> ({s.reason})</li>)}</ul></div>}
            <div className={up.skipped || up.missing.length ? 'warn' : 'ok'}><b>{up.skipped ? `${up.skipped} rows skipped.` : up.missing.length ? 'Some rows are missing.' : 'All rows were read.'}</b>{' '}
              {up.rooms.map((r) => { const a = up.items.filter((i) => i.room === r); return `${r}: ${a.filter((i) => i.kind === 'C').length} cabinets, ${a.filter((i) => i.kind === 'N').length} other items`; }).join('. ')}.</div>
            <button onClick={() => setView('items')}>View items &rarr;</button>
            <button className="sec" onClick={() => fileRef.current?.click()}>Upload another file</button>
          </>)}
        </section>)}

        {view === 'items' && up && (<div className="layout">
          <aside><b>Filters</b>
            <label>Preset</label>
            <select value="" onChange={(e) => { const p = presets.find((p) => p.id === Number(e.target.value)); if (p) { const f = normalize(p.filters); setFilters(f); setDebounced(f.search ?? ''); } }}>
              <option value="">(choose)</option>{presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <label>Room</label><CheckList options={up.rooms} picked={filters.room ?? []} onToggle={toggle('room')} />
            <label>Item type</label><CheckList options={['C', 'N']} picked={filters.kind ?? []} onToggle={toggle('kind')} label={(v) => KIND_LABEL[v]} />
            <label>Category</label><CheckList options={cats} picked={filters.category ?? []} onToggle={toggle('category')} />
            <label>Finished end</label><CheckList options={['None', 'Left', 'Right', 'Both']} picked={filters.finished ?? []} onToggle={toggle('finished')} />
            <button onClick={savePreset}>Save preset</button><button className="sec" onClick={() => { setFilters(EMPTY); setDebounced(''); }}>Clear</button>
          </aside>
          <div className="tablewrap">
            <div className="bar"><input type="text" placeholder="Search any text..." style={{ maxWidth: 300 }} value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
              <span className="cnt">Showing {rows.length} of {total} items</span></div>
            <div className="chips">{chips.map((c) => <span key={c.key} onClick={c.remove} title="Remove this filter">{c.text} &times;</span>)}</div>
            <table><thead><tr>{COLS.map(([k, label]) => (
              <th key={k} onClick={() => { if (k === sortKey) setSortDir((d) => (d === 1 ? -1 : 1)); else { setSortKey(k); setSortDir(1); } }}>
                {label}{k === sortKey ? (sortDir === 1 ? ' ▲' : ' ▼') : ''}</th>))}</tr></thead>
              <tbody>{sorted.map((i) => (<tr key={i.id}><td>{i.code}</td><td>{i.name}</td><td>{i.widthText}</td><td>{i.heightText}</td><td>{i.depthText}</td><td>{i.finished}</td><td>{i.room}</td><td>{i.category}</td></tr>))}</tbody></table>
            <div style={{ marginTop: 12 }}><button onClick={() => download('csv')}>Download CSV</button><button onClick={() => download('pdf')}>Download PDF</button></div>
          </div>
        </div>)}

        {view === 'presets' && (<section><h2>Saved presets</h2>
          {presets.length === 0 ? <p>No presets yet. Set some filters and press Save preset.</p> :
            <table><thead><tr><th>Name</th><th>Room</th><th>Type</th><th>Category</th><th>Finished</th><th></th></tr></thead><tbody>
              {presets.map((p) => (<tr key={p.id}><td>{p.name}</td><td>{listText(p.filters.room)}</td><td>{listText(p.filters.kind, (k) => KIND_LABEL[k] ?? k)}</td><td>{listText(p.filters.category)}</td><td>{listText(p.filters.finished)}</td>
                <td><button className="sec" onClick={() => delPreset(p.id)}>Delete</button></td></tr>))}</tbody></table>}
        </section>)}
      </main>
    </>
  );
}
