import type { CityRowDTO, ResultDTO, SearchHitDTO } from '@eleicoes/election-core';
import { describe, expect, it } from 'vitest';
import { archiveFile, cityBaseFile, hydrateResult, normalize, pageCities, searchIndex } from '../lib/archive';

describe('archiveFile (API path → static file)', () => {
  const cases: [string, string | null][] = [
    ['/api/elections', 'elections.json'],
    ['/api/elections/2026-1', '2026-1/round.json'],
    ['/api/elections/2026-1/overview', '2026-1/overview.json'],
    ['/api/elections/2026-2/benches', '2026-2/benches.json'],
    ['/api/elections/2026-1/timeline', '2026-1/timeline.json'],
    ['/api/elections/2026-1/occurrences', '2026-1/occurrences.json'],
    ['/api/elections/2026-1/events?limit=25', '2026-1/events.json'],
    ['/api/elections/2026-1/states/sp', '2026-1/states/sp.json'],
    ['/api/elections/2026-1/states/SP', '2026-1/states/sp.json'],
    ['/api/elections/2026-1/offices/governador/states', '2026-1/offices/governador.json'],
    ['/api/elections/2026-1/states/sp/cities/71072', '2026-1/cities/sp/71072.json'],
    ['/api/elections/2026-1/states/sp/cities?page=2&sort=name&q=agua', '2026-1/cities/sp.json'],
    ['/api/elections/2026-1/results?area=sp&office=governador', '2026-1/results/sp/governador.json'],
    [
      '/api/elections/2026-1/results?area=br&office=presidente&limit=50',
      '2026-1/results/br/presidente.all.json',
    ],
    ['/api/elections/2026-1/results?area=sp-71072&office=presidente', '2026-1/cities/sp/71072.json'],
    ['/api/elections/2026-1/series?office=presidente&area=br', '2026-1/series/br/presidente.json'],
    ['/api/elections/2026-1/candidates/presidente/13', '2026-1/candidates/presidente/13.json'],
    ['/api/elections/2026-1/candidates/presidente/13/areas', '2026-1/candidates/presidente/13.areas.json'],
    [
      '/api/elections/2026-1/candidates/deputado-federal/1234?uf=sp',
      '2026-1/candidates/deputado-federal/1234-sp.json',
    ],
    [
      '/api/elections/2026-1/candidates/deputado-federal/1234/areas?uf=sp',
      '2026-1/candidates/deputado-federal/1234-sp.areas.json',
    ],
    ['/api/elections/2026-1/search?q=sao', '2026-1/search.json'],
    ['/api/elections/2026-1/compare?states=sp,rj', null],
    ['/api/elections/2026-1/timeline?at=2026-10-04T20:00:00Z', null],
    ['/api/elections/2026-1/operations', null],
    ['/api/realtime/elections/2026-1', null],
    ['/api/visit', null],
    ['/api/elections/2026-1/results?area=sp', null],
    ['/api/elections/../x/overview', null],
  ];
  for (const [path, file] of cases) {
    it(`${path} → ${file}`, () => expect(archiveFile(path)).toBe(file));
  }
});

describe('normalize', () => {
  it('lowercases and drops accents', () => expect(normalize('São PAULO')).toBe('sao paulo'));
  it('trims and squeezes spaces', () => expect(normalize('  Águas   da Prata ')).toBe('aguas da prata'));
});

const hit = (kind: SearchHitDTO['kind'], label: string): SearchHitDTO => ({
  kind,
  label,
  detail: '',
  path: '',
});
const index: SearchHitDTO[] = [
  hit('state', 'São Paulo'),
  hit('city', 'Guarulhos'),
  hit('city', 'São Paulo'),
  hit('city', 'Paulo Afonso'),
  hit('candidate', 'Paulo Silva'),
  ...Array.from({ length: 20 }, (_, i) => hit('city', `Vila Paulo ${i}`)),
];

describe('searchIndex', () => {
  it('ignores accents and case', () => {
    expect(searchIndex(index, 'sao paulo').map((h) => h.kind)).toEqual(['state', 'city']);
    expect(searchIndex(index, 'SÃO').map((h) => h.label)).toEqual(['São Paulo', 'São Paulo']);
  });
  it('puts names starting with the query first, the state before the city', () => {
    const labels = searchIndex(index, 'paulo').map((h) => h.label);
    expect(labels.slice(0, 2)).toEqual(['Paulo Afonso', 'Paulo Silva']);
    expect(labels.indexOf('São Paulo')).toBeLessThan(labels.lastIndexOf('São Paulo'));
  });
  it('shows at most 8 cities', () => {
    expect(searchIndex(index, 'vila').length).toBe(8);
  });
  it('needs 2 characters', () => expect(searchIndex(index, 's')).toEqual([]));
});

const rows = Array.from(
  { length: 645 },
  (_, i) =>
    ({
      code: String(i),
      name: i === 3 ? 'Águas da Prata' : `Cidade ${644 - i}`,
      isCapital: false,
    }) as CityRowDTO,
);

describe('pageCities', () => {
  it('pages 30 at a time in file order', () => {
    const last = pageCities(rows, { sort: 'default', page: 22 });
    expect(last.items.length).toBe(15);
    expect(last.total).toBe(645);
    expect(pageCities(rows, { sort: 'default', page: 1 }).items[0]?.code).toBe('0');
  });
  it('sorts by name in Portuguese order', () => {
    expect(pageCities(rows, { sort: 'name', page: 1 }).items[0]?.name).toBe('Águas da Prata');
  });
  it('filters by name without accents', () => {
    const r = pageCities(rows, { q: 'aguas', sort: 'default', page: 1 });
    expect(r.items.map((c) => c.name)).toEqual(['Águas da Prata']);
    expect(r.total).toBe(1);
  });
  it('treats other sorts as the default', () => {
    expect(pageCities(rows, { sort: 'updated', page: 1 }).items[0]?.code).toBe('0');
  });
});

describe('hydrateResult (city files keep only the votes)', () => {
  const full = {
    key: '1',
    number: '13',
    name: 'LUIZ',
    ballotName: 'Lula',
    party: { name: 'PT', number: '13', abbreviation: 'PT' },
    coalition: 'PT / PV',
    runningMates: [],
    color: '#f00',
    votes: 100,
    percent: 50,
    elected: true,
    status: 'Eleito',
    voteDestination: 'Válido',
    deltaVotes: 3,
    deltaPp: 1,
  };
  const base = { candidates: [full] } as unknown as ResultDTO;
  const slim = {
    office: { slug: 'presidente' },
    candidates: [
      {
        key: '1',
        number: '13',
        votes: 7,
        percent: 70,
        elected: null,
        status: null,
        voteDestination: 'Válido',
      },
    ],
  } as unknown as ResultDTO;
  it('takes names, party and coalition from the state or country file, votes from the city', () => {
    const c = hydrateResult(slim, base).candidates[0]!;
    expect(c).toMatchObject({
      ballotName: 'Lula',
      coalition: 'PT / PV',
      color: '#f00',
      votes: 7,
      percent: 70,
    });
    expect(c.deltaVotes).toBe(0);
    expect(c.elected).toBe(null);
  });
  it('keeps the candidate when the bigger file lacks them', () => {
    const c = hydrateResult(slim, undefined).candidates[0]!;
    expect(c).toMatchObject({ number: '13', votes: 7, ballotName: '13', runningMates: [] });
  });
});

describe('pageCities: leader filter and turnout sort', () => {
  const list = [
    { code: '1', name: 'A', leader: { number: '13' }, progress: { turnout: 10 } },
    { code: '2', name: 'B', leader: { number: '22' }, progress: { turnout: 30 } },
    { code: '3', name: 'C', leader: { number: '13' }, progress: { turnout: 20 } },
  ] as unknown as CityRowDTO[];
  it('keeps only the cities the candidate won', () => {
    expect(pageCities(list, { sort: 'default', page: 1, leader: '13' }).items.map((c) => c.code)).toEqual([
      '1',
      '3',
    ]);
  });
  it('sorts by votes cast', () => {
    expect(pageCities(list, { sort: 'turnout', page: 1 }).items.map((c) => c.code)).toEqual(['2', '3', '1']);
  });
});

describe('cityBaseFile (where a city result takes its names from)', () => {
  const office = (scope: string, slug = 'x') => ({ slug, scope }) as ResultDTO['office'];
  it('country offices use the Brazil file', () =>
    expect(cityBaseFile('2026-1', office('country', 'presidente'), 'SP')).toBe(
      '2026-1/results/br/presidente.json',
    ));
  it('state offices use the state file', () =>
    expect(cityBaseFile('2026-1', office('state', 'governador'), 'SP')).toBe(
      '2026-1/results/sp/governador.json',
    ));
  it('city offices are kept whole in the city file', () =>
    expect(cityBaseFile('2026-1', office('city', 'conselheiro-distrital'), 'PE')).toBeNull());
});
