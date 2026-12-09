export type ItemKind = 'C' | 'N'; // C = cabinet, N = non-cabinet (panel, toe base, filler...)
export type FinishedEnd = 'None' | 'Left' | 'Right' | 'Both';

export interface ItemRow {
  id?: number;
  code: string;        // R8C7
  roomNo: number;      // 8
  kind: ItemKind;
  seq: number;         // 7
  name: string;
  category: string;    // Base | Wall | Tall | Shelf | Panel | Applied Door | Toekick | Filler | Other
  widthText: string;   // original text, e.g. "34 1/2"
  heightText: string;
  depthText: string;
  width: number;       // decimal inches
  height: number;
  depth: number;
  finished: FinishedEnd;
  room: string;        // Pantry, Kitchen...
}

export interface ParsedPackage {
  job: string;
  exportDate: string;
  rooms: string[];
  items: ItemRow[];
  skipped: SkippedRow[];  // rows that looked like table rows but could not be read
  missing: string[];      // Cab# numbers that never showed up (e.g. R8C12 when R8C11 and R8C13 exist)
}

// A row the parser could not use, with the page it was on and why.
export interface SkippedRow { line: string; page: number; reason: string }

// Each list filter can hold several picks (e.g. Kitchen + Pantry). Empty list = no filter.
export interface Filters {
  room?: string[];
  kind?: ItemKind[];
  category?: string[];
  finished?: string[];
  search?: string;
}

export interface Preset { id: number; name: string; filters: Filters }

export interface TextItem { str: string; x: number; y: number }
