import type { Marker, PairCount } from '@contract';

/** The strength of the ink says how far a pair is from an even share. */
function shade(count: number, evenShare: number): string {
  if (count === 0) return 'bg-sheet text-soft';
  if (count < evenShare / 2) return 'bg-shade text-ink';
  return count > evenShare * 1.5 ? 'bg-ink text-sheet' : 'bg-rule text-ink';
}

const initials = (name: string) => name.split(' ').map((word) => word[0]).join('');

/** Each pair stands in the table once, so only the lower half is filled. */
export function PairGrid({ markers, pairs }: { markers: Marker[]; pairs: PairCount[] }) {
  const possiblePairs = (markers.length * (markers.length - 1)) / 2;
  const evenShare = pairs.reduce((sum, pair) => sum + pair.count, 0) / possiblePairs;
  const count = (a: string, b: string) =>
    pairs.find((pair) => (pair.first === a && pair.second === b) || (pair.first === b && pair.second === a))?.count ?? 0;
  const columns = markers.slice(0, -1);
  return (
    <div className="sheet overflow-x-auto p-3 sm:p-5" tabIndex={0} role="region" aria-label="Table of shared submissions">
      <table className="w-full border-separate border-spacing-0.5">
        <thead>
          <tr>
            <td />
            {columns.map((marker) => (
              <th key={marker.id} scope="col" className="min-w-5 pb-1 text-sm font-semibold text-soft">
                <abbr title={marker.name} className="no-underline">
                  {initials(marker.name)}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {markers.slice(1).map((row, index) => (
            <tr key={row.id}>
              <th scope="row" className="w-0 pr-2 text-left text-sm font-normal sm:pr-4 sm:whitespace-nowrap">
                {row.name}
              </th>
              {columns.map((column, position) => {
                if (position > index) return <td key={column.id} />;
                const shared = count(row.id, column.id);
                return (
                  <td
                    key={column.id}
                    title={`${row.name} and ${column.name}: ${shared}`}
                    className={`marks h-11 border border-rule text-center text-sm ${shade(shared, evenShare)}`}
                  >
                    {shared}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
