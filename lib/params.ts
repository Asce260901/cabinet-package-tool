import type { Filters, ItemKind } from './types';

// ?room=Kitchen&room=Pantry -> ['Kitchen', 'Pantry']
const list = (p: URLSearchParams, k: string) => p.getAll(k).filter(Boolean);

export function filtersFromParams(p: URLSearchParams): Filters {
  return {
    room: list(p, 'room'), kind: list(p, 'kind') as ItemKind[],
    category: list(p, 'category'), finished: list(p, 'finished'), search: p.get('search') ?? '',
  };
}
