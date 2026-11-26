import { describe, expect, it } from 'vitest';
import { archiveFile, normalize } from '../lib/archive';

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
    ['/api/elections/2026-1/results?area=br&office=presidente&limit=50', '2026-1/results/br/presidente.json'],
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
