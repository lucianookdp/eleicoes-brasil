import Link from 'next/link';

/**
 * Between elections the site is a static archive: what depended on the live count or on the API
 * (Comparar, Bastidores, Polymarket, unelected candidates' pages) shows this instead.
 */
export function Maintenance() {
  return (
    <div className="mx-auto max-w-lg rounded-xl border border-dashed border-line-strong px-5 py-12 text-center">
      <p className="text-[17px] font-semibold">Em manutenção até a próxima eleição</p>
      <p className="mx-auto mt-2 max-w-md text-[14px] text-muted">
        Esta parte do site volta na próxima eleição. Os resultados finais de 2026 continuam disponíveis.
      </p>
      <Link
        href="/eleicao/"
        className="mt-5 inline-block rounded-lg bg-ink px-4 py-2 text-[14px] font-medium text-surface hover:opacity-90"
      >
        Ver resultado final
      </Link>
    </div>
  );
}
