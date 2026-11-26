/**
 * Archive mode (between elections): the site reads the final results from static JSON files in
 * `/data` instead of the API. Built with NEXT_PUBLIC_ARCHIVE=1; without it nothing here runs.
 * `scripts/snapshot-archive.ts` writes the files at exactly the paths `archiveFile` returns.
 */
import type { CityRowDTO, Paginated, SearchHitDTO } from '@eleicoes/election-core';
import { ApiError } from './api';

export const ARCHIVE = process.env.NEXT_PUBLIC_ARCHIVE === '1';
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const SEG = /^[a-z0-9-]+$/;
const CITY_AREA = /^([a-z]{2})-(\d+)$/;

/** Lowercase, no accents, single spaces: how names are compared in the archive. */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

/** The static file (relative to `/data`) that answers an API path, or null if the archive has none. */
export function archiveFile(path: string): string | null {
  const [pathname = '', search = ''] = path.split('?');
  const q = new URLSearchParams(search);
  const parts = pathname
    .split('/')
    .filter(Boolean)
    .map((p) => p.toLowerCase());
  if (parts[0] !== 'api' || parts[1] !== 'elections') return null;
  if (parts.length === 2) return 'elections.json';
  const [, , id, kind, ...rest] = parts;
  if (!id || !SEG.test(id) || !parts.slice(3).every((p) => SEG.test(p))) return null;
  if (!kind) return `${id}/round.json`;

  switch (kind) {
    case 'overview':
    case 'benches':
    case 'occurrences':
      return rest.length ? null : `${id}/${kind}.json`;
    case 'timeline':
      return rest.length || q.has('at') ? null : `${id}/timeline.json`;
    case 'events':
      return rest.length ? null : `${id}/events.json`;
    case 'search':
      return rest.length ? null : `${id}/search.json`;
    case 'offices':
      return rest.length === 2 && rest[1] === 'states' ? `${id}/offices/${rest[0]}.json` : null;
    case 'states': {
      const [uf, sub, city] = rest;
      if (!uf) return null;
      if (rest.length === 1) return `${id}/states/${uf}.json`;
      if (sub !== 'cities') return null;
      if (rest.length === 2) return `${id}/cities/${uf}.json`;
      return rest.length === 3 ? `${id}/cities/${uf}/${city}.json` : null;
    }
    case 'results': {
      const area = q.get('area')?.toLowerCase();
      const office = q.get('office')?.toLowerCase();
      if (rest.length || !area || !office || !SEG.test(area) || !SEG.test(office)) return null;
      const city = CITY_AREA.exec(area);
      return city ? `${id}/cities/${city[1]}/${city[2]}.json` : `${id}/results/${area}/${office}.json`;
    }
    case 'series': {
      const area = q.get('area')?.toLowerCase();
      const office = q.get('office')?.toLowerCase();
      if (rest.length || !area || !office || !SEG.test(area) || !SEG.test(office)) return null;
      return `${id}/series/${area}/${office}.json`;
    }
    case 'candidates': {
      const [office, number, areas] = rest;
      if (!office || !number || rest.length > 3 || (areas && areas !== 'areas')) return null;
      const uf = q.get('uf')?.toLowerCase();
      if (uf && !SEG.test(uf)) return null;
      return `${id}/candidates/${office}/${number}${uf ? `-${uf}` : ''}${areas ? '.areas' : ''}.json`;
    }
    default:
      return null;
  }
}

const KIND_ORDER: SearchHitDTO['kind'][] = ['state', 'office', 'party', 'city', 'candidate'];
const KIND_LIMIT: Partial<Record<SearchHitDTO['kind'], number>> = { city: 8, candidate: 8 };

/**
 * The search box, answered from the index file: names containing the query (accents and case
 * ignored), those starting with it first, then by kind; the file is already in the API's order
 * (capitals and bigger cities first).
 */
export function searchIndex(index: SearchHitDTO[], q: string): SearchHitDTO[] {
  const key = normalize(q);
  if (key.length < 2) return [];
  const scored = index
    .map((hit, i) => ({ hit, i, name: normalize(hit.label) }))
    .filter((x) => x.name.includes(key))
    .sort(
      (a, b) =>
        Number(b.name.startsWith(key)) - Number(a.name.startsWith(key)) ||
        KIND_ORDER.indexOf(a.hit.kind) - KIND_ORDER.indexOf(b.hit.kind) ||
        a.i - b.i,
    );
  const count = new Map<string, number>();
  return scored
    .filter(({ hit }) => {
      const n = (count.get(hit.kind) ?? 0) + 1;
      count.set(hit.kind, n);
      return n <= (KIND_LIMIT[hit.kind] ?? Number.POSITIVE_INFINITY);
    })
    .map((x) => x.hit);
}

/** A state's city list (the whole list is one file), filtered, sorted and paged like the API. */
export function pageCities(
  rows: CityRowDTO[],
  opts: { q?: string; sort: string; page: number; pageSize?: number },
): Paginated<CityRowDTO> {
  const pageSize = opts.pageSize ?? 30;
  const key = opts.q ? normalize(opts.q) : '';
  let list = rows;
  if (opts.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  if (key) {
    const named = list.map((c) => ({ c, name: normalize(c.name) })).filter((x) => x.name.includes(key));
    list = [
      ...named.filter((x) => x.name.startsWith(key)),
      ...named.filter((x) => !x.name.startsWith(key)),
    ].map((x) => x.c);
  }
  const page = Math.max(1, opts.page);
  return { items: list.slice((page - 1) * pageSize, page * pageSize), total: list.length, page, pageSize };
}

const files = new Map<string, Promise<unknown>>();

/** One request per file: a city file answers its detail and every office's results. */
function load(file: string): Promise<unknown> {
  let p = files.get(file);
  if (!p) {
    p = fetch(`${BASE_PATH}/data/${file}`).then((res) => {
      if (!res.ok) throw new ApiError(404, 'archived');
      return res.json();
    });
    p.catch(() => files.delete(file));
    files.set(file, p);
  }
  return p;
}

/** Same answer the API gave for `path`, read from the archive; ApiError(404, 'archived') if absent. */
export async function archiveFetch<T>(path: string): Promise<T> {
  const file = archiveFile(path);
  if (!file) throw new ApiError(404, 'archived');
  const data = await load(file);
  const q = new URLSearchParams(path.split('?')[1] ?? '');
  const pathname = path.split('?')[0] ?? '';

  if (pathname.endsWith('/search')) return searchIndex(data as SearchHitDTO[], q.get('q') ?? '') as T;
  if (pathname.endsWith('/cities')) {
    return pageCities(data as CityRowDTO[], {
      q: q.get('q') ?? undefined,
      sort: q.get('sort') ?? 'default',
      page: Number(q.get('page')) || 1,
      pageSize: Number(q.get('pageSize')) || undefined,
    }) as T;
  }
  if (pathname.endsWith('/events')) {
    const limit = Number(q.get('limit'));
    return (limit > 0 ? (data as unknown[]).slice(0, limit) : data) as T;
  }
  if (pathname.endsWith('/results') && CITY_AREA.test(q.get('area')?.toLowerCase() ?? '')) {
    const office = q.get('office')?.toLowerCase();
    const found = (data as { results: { office: { slug: string } }[] }).results.find(
      (r) => r.office.slug === office,
    );
    if (!found) throw new ApiError(404, 'archived');
    return found as T;
  }
  return data as T;
}
