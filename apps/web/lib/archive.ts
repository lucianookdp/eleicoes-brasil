/**
 * Archive mode (between elections): the site reads the final results from static JSON files in
 * `/data` instead of the API. Built with NEXT_PUBLIC_ARCHIVE=1; without it nothing here runs.
 * `scripts/snapshot-archive.ts` writes the files at exactly the paths `archiveFile` returns.
 */
import type {
  CandidateDTO,
  CityDetailDTO,
  CityRowDTO,
  Paginated,
  ResultDTO,
  SearchHitDTO,
} from '@eleicoes/election-core';
import { ApiError } from './api';
import { archiveFile } from './archive-paths';

export { archiveFile };

export const ARCHIVE = process.env.NEXT_PUBLIC_ARCHIVE === '1';
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

/** Lowercase, no accents, single spaces: how names are compared in the archive. */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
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
  opts: { q?: string; sort: string; page: number; pageSize?: number; leader?: string },
): Paginated<CityRowDTO> {
  const pageSize = opts.pageSize ?? 30;
  const key = opts.q ? normalize(opts.q) : '';
  let list = rows;
  if (opts.leader) list = list.filter((c) => c.leader?.number === opts.leader);
  if (opts.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  if (opts.sort === 'turnout')
    list = [...list].sort((a, b) => (b.progress?.turnout ?? 0) - (a.progress?.turnout ?? 0));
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

/**
 * City files keep only what changes from city to city (votes, percent, status); names, party,
 * coalition and running mates come from the same office's state (or country) file.
 */
export function hydrateResult(slim: ResultDTO, base: ResultDTO | undefined): ResultDTO {
  const byKey = new Map(base?.candidates.map((c) => [c.key, c]));
  return {
    ...slim,
    candidates: slim.candidates.map((c): CandidateDTO => {
      const b = byKey.get(c.key);
      const fallback = {
        name: c.number,
        ballotName: c.number,
        party: { name: '', number: '', abbreviation: '' },
        coalition: null,
        runningMates: [],
        color: 'var(--ink-3)',
      };
      return {
        ...fallback,
        ...b,
        ...c,
        deltaVotes: 0,
        deltaPp: 0,
      };
    }),
  };
}

/**
 * The file a slimmed city result takes names and party from; null for offices elected by the city
 * itself (Fernando de Noronha's council), which the city file keeps whole.
 */
export function cityBaseFile(id: string, office: ResultDTO['office'], uf: string): string | null {
  if (office.scope === 'city') return null;
  const area = office.scope === 'country' ? 'br' : uf.toLowerCase();
  return `${id}/results/${area}/${office.slug}.json`;
}

const files = new Map<string, Promise<unknown>>();
const cities = new Map<string, Promise<CityDetailDTO>>();

/** A city file with every office's candidates filled in (see hydrateResult). */
function loadCity(id: string, file: string): Promise<CityDetailDTO> {
  let p = cities.get(file);
  if (!p) {
    p = (load(file) as Promise<CityDetailDTO>).then(async (city) => {
      const results = await Promise.all(
        city.results.map(async (r) => {
          const baseFile = cityBaseFile(id, r.office, city.uf);
          if (!baseFile) return r;
          const base = (await load(baseFile).catch(() => undefined)) as ResultDTO | undefined;
          return hydrateResult(r, base);
        }),
      );
      return { ...city, results };
    });
    p.catch(() => cities.delete(file));
    cities.set(file, p);
  }
  return p;
}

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
  const q = new URLSearchParams(path.split('?')[1] ?? '');
  const pathname = path.split('?')[0] ?? '';
  const id = file.split('/')[0] ?? '';

  if (file.startsWith(`${id}/cities/`) && file.split('/').length === 4) {
    const city = await loadCity(id, file);
    if (!pathname.endsWith('/results')) return city as T;
    const found = city.results.find((r) => r.office.slug === q.get('office')?.toLowerCase());
    if (!found) throw new ApiError(404, 'archived');
    return found as T;
  }
  const data = await load(file);

  if (pathname.endsWith('/search')) return searchIndex(data as SearchHitDTO[], q.get('q') ?? '') as T;
  if (pathname.endsWith('/cities')) {
    return pageCities(data as CityRowDTO[], {
      q: q.get('q') ?? undefined,
      sort: q.get('sort') ?? 'default',
      page: Number(q.get('page')) || 1,
      pageSize: Number(q.get('pageSize')) || undefined,
      leader: q.get('leader') ?? undefined,
    }) as T;
  }
  if (pathname.endsWith('/events')) {
    const limit = Number(q.get('limit'));
    return (limit > 0 ? (data as unknown[]).slice(0, limit) : data) as T;
  }
  return data as T;
}
