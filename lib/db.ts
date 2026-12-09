import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import type { Filters, ItemKind, ItemRow, ParsedPackage, Preset, SkippedRow } from './types';

const DB_FILE = process.env.DB_FILE || path.join(process.cwd(), 'data', 'cabinets.db');

let db: Database.Database | null = null;
export function getDb(): Database.Database {
  if (db) return db;
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  db = new Database(DB_FILE);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS uploads (
      id INTEGER PRIMARY KEY, filename TEXT NOT NULL, export_date TEXT, uploaded_at TEXT NOT NULL, rows_skipped INTEGER NOT NULL DEFAULT 0, file_hash TEXT);
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY, job_name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id), room_number INTEGER NOT NULL, room_name TEXT NOT NULL, materials_line TEXT,
      UNIQUE(job_id, room_number));
    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY, upload_id INTEGER NOT NULL REFERENCES uploads(id), room_id INTEGER NOT NULL REFERENCES rooms(id),
      item_code TEXT NOT NULL, item_kind TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL,
      width_in REAL, height_in REAL, depth_in REAL, width_text TEXT, height_text TEXT, depth_text TEXT, finished_end TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS filter_presets (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, room_filter TEXT, kind_filter TEXT, category_filter TEXT, finished_filter TEXT, search_text TEXT);
    CREATE TABLE IF NOT EXISTS export_history (
      id INTEGER PRIMARY KEY, upload_id INTEGER REFERENCES uploads(id), preset_id INTEGER REFERENCES filter_presets(id), format TEXT NOT NULL, created_at TEXT NOT NULL);
  `);
  // Databases made before the duplicate check don't have file_hash yet, so add it.
  const cols = db.prepare('PRAGMA table_info(uploads)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'file_hash')) db.exec('ALTER TABLE uploads ADD COLUMN file_hash TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_uploads_hash ON uploads(file_hash)');
  return db;
}

export interface SavedUpload {
  uploadId: number; job: string; rooms: string[]; items: ItemRow[]; filename: string;
  skipped: number; skippedRows: SkippedRow[]; missing: string[];
  duplicateOf?: { filename: string; uploadedAt: string }; // set when the same file was uploaded before
}

// The same PDF (same bytes, same SHA-256 hash) uploaded again points back to the first copy
// instead of adding all its items a second time.
export function findUploadByHash(hash: string) {
  return getDb().prepare('SELECT id, filename, uploaded_at FROM uploads WHERE file_hash=? ORDER BY id LIMIT 1').get(hash) as
    { id: number; filename: string; uploaded_at: string } | undefined;
}

export function summarize(uploadId: number, filename: string, pkg: ParsedPackage): SavedUpload {
  const items = loadItems(uploadId);
  return { uploadId, job: pkg.job, rooms: [...new Set(items.map((i) => i.room))], items, filename,
    skipped: pkg.skipped.length, skippedRows: pkg.skipped, missing: pkg.missing };
}

export function saveUpload(filename: string, pkg: ParsedPackage, fileHash: string | null = null): SavedUpload {
  const d = getDb();
  const now = new Date().toISOString();
  const tx = d.transaction(() => {
    const up = d.prepare('INSERT INTO uploads (filename, export_date, uploaded_at, rows_skipped, file_hash) VALUES (?,?,?,?,?)')
      .run(filename, pkg.exportDate, now, pkg.skipped.length, fileHash);
    const uploadId = Number(up.lastInsertRowid);
    d.prepare('INSERT OR IGNORE INTO jobs (job_name, created_at) VALUES (?,?)').run(pkg.job, now);
    const jobId = (d.prepare('SELECT id FROM jobs WHERE job_name=?').get(pkg.job) as { id: number }).id;
    const roomIds = new Map<string, number>();
    const insRoom = d.prepare('INSERT OR IGNORE INTO rooms (job_id, room_number, room_name) VALUES (?,?,?)');
    const getRoom = d.prepare('SELECT id FROM rooms WHERE job_id=? AND room_number=?');
    const insItem = d.prepare(`INSERT INTO items (upload_id, room_id, item_code, item_kind, name, category, width_in, height_in, depth_in, width_text, height_text, depth_text, finished_end)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const i of pkg.items) {
      if (!roomIds.has(i.room)) {
        insRoom.run(jobId, i.roomNo, i.room);
        roomIds.set(i.room, (getRoom.get(jobId, i.roomNo) as { id: number }).id);
      }
      insItem.run(uploadId, roomIds.get(i.room), i.code, i.kind, i.name, i.category, i.width, i.height, i.depth, i.widthText, i.heightText, i.depthText, i.finished);
    }
    return uploadId;
  });
  const uploadId = tx();
  return summarize(uploadId, filename, pkg);
}

export function loadItems(uploadId: number): ItemRow[] {
  const rows = getDb().prepare(`
    SELECT i.id, i.item_code, i.item_kind, i.name, i.category, i.width_in, i.height_in, i.depth_in,
           i.width_text, i.height_text, i.depth_text, i.finished_end, r.room_number, r.room_name
    FROM items i JOIN rooms r ON r.id = i.room_id WHERE i.upload_id = ? ORDER BY r.room_number, i.item_kind, i.id`).all(uploadId) as any[];
  return rows.map((r) => ({
    id: r.id, code: r.item_code, roomNo: r.room_number, kind: r.item_kind, seq: Number(String(r.item_code).split(/[CN]/)[1]),
    name: r.name, category: r.category, widthText: r.width_text, heightText: r.height_text, depthText: r.depth_text,
    width: r.width_in, height: r.height_in, depth: r.depth_in, finished: r.finished_end, room: r.room_name,
  }));
}

export function getUpload(uploadId: number) {
  return getDb().prepare(`SELECT u.id, u.filename, u.rows_skipped, (SELECT j.job_name FROM jobs j JOIN rooms r ON r.job_id=j.id JOIN items i ON i.room_id=r.id WHERE i.upload_id=u.id LIMIT 1) AS job
    FROM uploads u WHERE u.id=?`).get(uploadId) as { id: number; filename: string; rows_skipped: number; job: string } | undefined;
}

export function logExport(uploadId: number, presetId: number | null, format: string) {
  getDb().prepare('INSERT INTO export_history (upload_id, preset_id, format, created_at) VALUES (?,?,?,?)').run(uploadId, presetId, format, new Date().toISOString());
}

export class PresetRepository {
  list(): Preset[] {
    return (getDb().prepare('SELECT * FROM filter_presets ORDER BY name').all() as any[]).map(this.map);
  }
  // Multi-pick filters are stored in the same TEXT columns joined with "|" (Kitchen|Pantry).
  // Old presets with a single value still load as a one-item list.
  save(name: string, f: Filters): Preset {
    const j = (v: unknown) => (Array.isArray(v) ? v.join('|') : typeof v === 'string' ? v : '');
    const r = getDb().prepare('INSERT INTO filter_presets (name, room_filter, kind_filter, category_filter, finished_filter, search_text) VALUES (?,?,?,?,?,?)')
      .run(name, j(f.room), j(f.kind), j(f.category), j(f.finished), f.search ?? '');
    return this.map(getDb().prepare('SELECT * FROM filter_presets WHERE id=?').get(r.lastInsertRowid));
  }
  remove(id: number) { getDb().prepare('DELETE FROM filter_presets WHERE id=?').run(id); }
  private map = (r: any): Preset => {
    const s = (v: string | null) => (v ? v.split('|').filter(Boolean) : []);
    return {
      id: r.id, name: r.name,
      filters: { room: s(r.room_filter), kind: s(r.kind_filter) as ItemKind[], category: s(r.category_filter), finished: s(r.finished_filter), search: r.search_text ?? '' },
    };
  };
}
