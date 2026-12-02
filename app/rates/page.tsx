import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/db/queries';
import { formatUSD } from '@/lib/money';

export const dynamic = 'force-dynamic';

// The in-force prevailing-wage determinations. Rates are integer cents from the
// determinations table (DIR OPRL / SAM.gov or an approved regulatory-watch flag),
// never invented. A row is "in force" when its effective date has passed and it
// has not expired or been superseded by a newer effective row for the same
// craft/classification/county.
export default async function RatesPage() {
  const supabase = await createSupabaseServerClient();
  const session = await getSessionUser(supabase);
  if (!session) redirect('/login');

  const today = new Date().toISOString().slice(0, 10);
  const { data } = await supabase
    .from('determinations')
    .select('*')
    .order('county', { ascending: true })
    .order('classification', { ascending: true })
    .order('effective_on', { ascending: false });
  const rows = data ?? [];

  // The newest effective-on-or-before-today row per craft/classification/county
  // is the one currently applied; mark it.
  const inForceKey = new Set<string>();
  const seen = new Set<string>();
  for (const d of rows) {
    const key = `${d.craft}|${d.classification}|${d.county}`.toLowerCase();
    if (seen.has(key)) continue;
    if (d.effective_on <= today && (d.expires_on === null || d.expires_on >= today)) {
      inForceKey.add(d.id);
      seen.add(key);
    }
  }

  return (
    <>
      <h1>Wage rates</h1>
      <p className="sub">
        Prevailing-wage determinations in the system. The engine locks each payroll line to the
        determination in force on the project bid-advertisement date; a change is proposed under
        Regulatory watch and takes effect only after an approver accepts it.
      </p>
      <div className="panel">
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Craft / classification</th>
                <th>County</th>
                <th>Determination</th>
                <th className="num">Base</th>
                <th className="num">Fringe</th>
                <th className="num">Total</th>
                <th>Effective</th>
                <th>Expires</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td>{d.classification}</td>
                  <td className="help">{d.county}</td>
                  <td className="mono">{d.det_code ?? ''}</td>
                  <td className="num">{formatUSD(d.base_rate_cents)}</td>
                  <td className="num">{formatUSD(d.fringe_rate_cents)}</td>
                  <td className="num">
                    <b>{formatUSD(d.base_rate_cents + d.fringe_rate_cents)}</b>
                  </td>
                  <td className="help">{d.effective_on}</td>
                  <td className="help">{d.expires_on ?? 'none'}</td>
                  <td>
                    {inForceKey.has(d.id) ? (
                      <span className="chip ok">in force</span>
                    ) : (
                      <span className="chip neutral">superseded</span>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="help">
                    No determinations loaded yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
