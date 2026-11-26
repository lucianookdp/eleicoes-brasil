/**
 * Archive mode (between elections): the site reads the final results from static JSON files in
 * `/data` instead of the API. Built with NEXT_PUBLIC_ARCHIVE=1; without it nothing here runs.
 * `scripts/snapshot-archive.ts` writes the files at exactly the paths `archiveFile` returns.
 */
import { ApiError } from './api';

export const ARCHIVE = process.env.NEXT_PUBLIC_ARCHIVE === '1';
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const SEG = /^[a-z0-9-]+$/;
const CITY_AREA = /^([a-z]{2})-(\d+)$/;

/** Lowercase, no accents, single spaces: how names are compared in the archive. */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** The static file (relative to `/data`) that answers an API path, or null if the archive has none. */
export function archiveFile(path: string): string | null {
  const [pathname = '', search = ''] = path.split('?');
  const q = new URLSearchParams(search);
  const parts = pathname.split('/').filter(Boolean).map((p) => p.toLowerCase());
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
