/**
 * Where each API answer lives in the static archive (`/data/<file>`). No imports, so the
 * snapshot script (plain Node) can use the very same function to write the files.
 */
export const SEG = /^[a-z0-9-]+$/;
export const CITY_AREA = /^([a-z]{2})-(\d+)$/;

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
      if (city) return `${id}/cities/${city[1]}/${city[2]}.json`;
      // "Show all" asks with a limit; the full list is a separate file (only for long lists).
      return `${id}/results/${area}/${office}${q.has('limit') ? '.all' : ''}.json`;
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
