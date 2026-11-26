/**
 * Writes the static archive of an election (apps/web/public/data) from a running API, usually the
 * local one over the restored backup:
 *
 *   DATABASE_URL=postgres://postgres@127.0.0.1:55433/eleicoes_archive PORT=4000 node apps/api/dist/main.js
 *   API=http://localhost:4000 node scripts/snapshot-archive.ts
 *
 * Files land exactly where the site in archive mode reads them (archiveFile). City files keep only
 * the majoritarian offices and, per candidate, only what changes from city to city; the site fills
 * in names and party from the state file (hydrateResult in apps/web/lib/archive.ts).
 */
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { archiveFile } from '../apps/web/lib/archive-paths.ts';

const API = process.env.API ?? 'http://localhost:4000';
const OUT = join(import.meta.dirname, '..', 'apps', 'web', 'public', 'data');
const BUDGET_MB = 150;
const UFS = 'ac al ap am ba ce df es go ma mt ms mg pa pb pr pe pi rj rn rs ro rr sc sp se to'.split(' ');
const STATE_NAMES: Record<string, string> = {
  ac: 'Acre',
  al: 'Alagoas',
  ap: 'Amapá',
  am: 'Amazonas',
  ba: 'Bahia',
  ce: 'Ceará',
  df: 'Distrito Federal',
  es: 'Espírito Santo',
  go: 'Goiás',
  ma: 'Maranhão',
  mt: 'Mato Grosso',
  ms: 'Mato Grosso do Sul',
  mg: 'Minas Gerais',
  pa: 'Pará',
  pb: 'Paraíba',
  pr: 'Paraná',
  pe: 'Pernambuco',
  pi: 'Piauí',
  rj: 'Rio de Janeiro',
  rn: 'Rio Grande do Norte',
  rs: 'Rio Grande do Sul',
  ro: 'Rondônia',
  rr: 'Roraima',
  sc: 'Santa Catarina',
  sp: 'São Paulo',
  se: 'Sergipe',
  to: 'Tocantins',
  zz: 'Exterior',
};
/** Per candidate, what a city file keeps. */
const CITY_FIELDS = ['key', 'number', 'votes', 'percent', 'elected', 'status', 'voteDestination'];

interface Office {
  slug: string;
  name: string;
  kind: 'majoritarian' | 'proportional';
  scope: 'country' | 'state' | 'city';
  states: string[] | null;
}
interface Candidate {
  key: string;
  number: string;
  ballotName: string;
  party: { abbreviation: string };
  elected: boolean | null;
}
interface Result {
  office: Office;
  candidates: Candidate[];
  candidatesTotal: number;
  provenance?: unknown;
}

async function get<T>(path: string): Promise<T | null> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}${path}`);
    if (res.status === 404 || res.status === 400) return null;
    if (res.ok) return (await res.json()) as T;
    if (attempt >= 4) throw new Error(`${path}: HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
  }
}

async function put(path: string, data: unknown) {
  const file = archiveFile(path);
  if (!file) throw new Error(`no archive file for ${path}`);
  await save(file, JSON.stringify(data));
}

async function save(file: string, body: string | Uint8Array) {
  const target = join(OUT, file);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, body);
}

/** Fetches and stores `path` as is; returns the data (null when the API has nothing there). */
async function copy<T>(path: string): Promise<T | null> {
  const data = await get<T>(path);
  if (data !== null) await put(path, data);
  return data;
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const item = items[next++] as T;
        await fn(item);
        if (++done % 500 === 0) console.log(`  ${done}/${items.length}`);
      }
    }),
  );
}

function titleCase(name: string): string {
  const small = new Set(['da', 'das', 'de', 'do', 'dos', 'e']);
  return name
    .toLocaleLowerCase('pt-BR')
    .split(' ')
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1)))
    .join(' ')
    .replace(/-(\p{L})/gu, (_, c: string) => `-${c.toLocaleUpperCase('pt-BR')}`);
}

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) total += (await stat(join(entry.parentPath, entry.name))).size;
  }
  return total;
}

async function snapshotRound(id: string) {
  const base = `/api/elections/${id}`;
  console.log(`round ${id}`);
  const round = await copy<{ offices: Office[] }>(base);
  if (!round) throw new Error(`round ${id} not found`);
  for (const part of ['overview', 'benches', 'timeline', 'occurrences']) await copy(`${base}/${part}`);
  await copy(`${base}/events?limit=50`);

  const areasOf = (o: Office) =>
    o.scope === 'country'
      ? ['br', ...UFS, 'zz']
      : UFS.filter((uf) => !o.states || o.states.includes(uf.toUpperCase()));

  // States and the state-level offices in every state.
  await pool([...UFS, 'zz'], 8, async (uf) => void (await copy(`${base}/states/${uf}`)));
  for (const o of round.offices.filter((o) => o.scope === 'state'))
    await copy(`${base}/offices/${o.slug}/states`);

  // Results per area, and who gets a page of their own.
  const pages: { office: Office; candidate: Candidate; uf: string | null }[] = [];
  const results: [Office, string][] = round.offices
    .filter((o) => o.scope !== 'city')
    .flatMap((o) => areasOf(o).map((a): [Office, string] => [o, a]));
  await pool(results, 8, async ([o, area]) => {
    const path = `${base}/results?area=${area}&office=${o.slug}`;
    let r = await copy<Result>(path);
    if (!r) return;
    if (r.candidates.length < r.candidatesTotal) {
      r = await copy<Result>(`${path}&limit=${Math.min(r.candidatesTotal, 3000)}`);
      if (!r) return;
    }
    if (o.kind === 'majoritarian') await copy(`${base}/series?office=${o.slug}&area=${area}`);
    if (o.scope === 'country' && area !== 'br') return;
    for (const c of r.candidates) {
      if (o.kind === 'majoritarian' || c.elected) {
        pages.push({ office: o, candidate: c, uf: o.scope === 'country' ? null : area });
      }
    }
  });

  // Candidate pages and photos.
  console.log(`  ${pages.length} candidate pages`);
  await pool(pages, 8, async ({ office, candidate, uf }) => {
    const path = `${base}/candidates/${office.slug}/${candidate.number}${uf ? `?uf=${uf}` : ''}`;
    await copy(path);
    await copy(path.replace(`/${candidate.number}`, `/${candidate.number}/areas`));
    const photo = await fetch(`${API}${base}/photos/${candidate.key}`);
    if (photo.ok) await save(`photos/${id}/${candidate.key}.jpg`, new Uint8Array(await photo.arrayBuffer()));
  });

  // City lists, then every city (majoritarian offices only, slimmed).
  const cities: { uf: string; code: string; name: string; electorate: number; capital: boolean }[] = [];
  for (const uf of [...UFS, 'zz']) {
    const items: {
      code: string;
      name: string;
      isCapital: boolean;
      progress: { electorateTotal?: number } | null;
    }[] = [];
    for (let page = 1; ; page++) {
      const res = await get<{ items: typeof items; total: number }>(
        `${base}/states/${uf}/cities?sort=default&pageSize=100&page=${page}`,
      );
      if (!res) break;
      items.push(...res.items);
      if (items.length >= res.total || res.items.length === 0) break;
    }
    if (!items.length) continue;
    await put(`${base}/states/${uf}/cities`, items);
    for (const c of items) {
      cities.push({
        uf,
        code: c.code,
        name: c.name,
        electorate: c.progress?.electorateTotal ?? 0,
        capital: c.isCapital,
      });
    }
  }
  console.log(`  ${cities.length} cities`);
  await pool(cities, 16, async ({ uf, code }) => {
    const path = `${base}/states/${uf}/cities/${code}`;
    const city = await get<{ results: Result[] }>(path);
    if (!city) return;
    city.results = city.results
      .filter((r) => r.office.kind === 'majoritarian')
      // Offices elected by the city itself have no state file to take names from: kept whole.
      .map((r) =>
        r.office.scope === 'city'
          ? r
          : {
              ...r,
              provenance: null,
              candidates: r.candidates.map(
                (c) =>
                  Object.fromEntries(
                    CITY_FIELDS.map((k) => [k, (c as unknown as Record<string, unknown>)[k]]),
                  ) as unknown as Candidate,
              ),
            },
      );
    await put(path, city);
  });

  // Search index, in the API's order: states, offices, cities (capitals and biggest first), candidates.
  const hits: unknown[] = [];
  for (const uf of UFS) {
    hits.push({
      kind: 'state',
      label: STATE_NAMES[uf],
      detail: `Estado · ${uf.toUpperCase()}`,
      path: `/states/${uf}`,
    });
  }
  for (const o of round.offices) {
    hits.push({ kind: 'office', label: o.name, detail: 'Cargo', path: '', params: { cargo: o.slug } });
  }
  for (const c of [...cities].sort(
    (a, b) => Number(b.capital) - Number(a.capital) || b.electorate - a.electorate,
  )) {
    hits.push({
      kind: 'city',
      label: titleCase(c.name),
      detail: STATE_NAMES[c.uf],
      path: `/states/${c.uf}/cities/${c.code}`,
    });
  }
  const rank = (p: (typeof pages)[number]) =>
    p.office.scope === 'country' ? 0 : p.office.kind === 'majoritarian' ? 1 : 2;
  for (const p of [...pages].sort((a, b) => rank(a) - rank(b))) {
    const uf = p.uf?.toUpperCase() ?? null;
    hits.push({
      kind: 'candidate',
      label: titleCase(p.candidate.ballotName),
      detail: `${p.candidate.number} · ${p.candidate.party.abbreviation} · ${p.office.name}${uf ? ` · ${uf}` : ''}`,
      path: p.uf ? `/states/${p.uf}` : '',
      params: { cargo: p.office.slug },
      photo: p.candidate.key,
      candidate: { office: p.office.slug, number: p.candidate.number, uf },
    });
  }
  await put(`${base}/search`, hits);
}

async function main() {
  const health = await get<{ status: string }>('/api/health');
  if (health?.status !== 'ok') throw new Error(`API not reachable at ${API}`);
  await rm(OUT, { recursive: true, force: true });
  const elections = await copy<{ rounds: { slug: string }[] }[]>('/api/elections');
  for (const e of elections ?? []) for (const r of e.rounds) await snapshotRound(r.slug);

  const total = await dirSize(OUT);
  for (const entry of await readdir(OUT, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      for (const sub of await readdir(join(OUT, entry.name), { withFileTypes: true })) {
        if (sub.isDirectory()) {
          const mb = (await dirSize(join(OUT, entry.name, sub.name))) / 1e6;
          console.log(`${entry.name}/${sub.name}: ${mb.toFixed(1)} MB`);
        }
      }
    }
  }
  console.log(`total: ${(total / 1e6).toFixed(1)} MB`);
  if (total > BUDGET_MB * 1e6) throw new Error(`archive is over the ${BUDGET_MB} MB budget`);
}

await main();
