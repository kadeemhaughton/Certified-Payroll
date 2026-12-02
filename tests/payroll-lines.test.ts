import { describe, it, expect } from 'vitest';
import { selectInForceDeterminationRow } from '@/lib/payroll/lines';
import type { Database } from '@/lib/db/database.types';

type Row = Database['public']['Tables']['determinations']['Row'];

function det(p: Partial<Row>): Row {
  return {
    id: p.id ?? 'x',
    craft: p.craft ?? 'Carpenter',
    classification: p.classification ?? 'Carpenter (Journeyman)',
    county: p.county ?? 'Alameda',
    effective_on: p.effective_on ?? '2026-01-01',
    expires_on: p.expires_on ?? null,
    base_rate_cents: p.base_rate_cents ?? 5000,
    fringe_rate_cents: p.fringe_rate_cents ?? 3000,
    version: p.version ?? 1,
    content_hash: null,
    det_code: null,
    created_at: '2026-01-01T00:00:00Z',
    ot_rule_json: null,
    parsed_by: null,
    predetermined_increases_json: null,
    source_url: null,
    supersedes_id: null,
  };
}

describe('selectInForceDeterminationRow', () => {
  it('picks the newest effective_on on or before the week', () => {
    const rows = [
      det({ id: 'a', effective_on: '2026-01-01', base_rate_cents: 5000 }),
      det({ id: 'b', effective_on: '2026-06-01', base_rate_cents: 5200 }),
    ];
    expect(selectInForceDeterminationRow(rows, 'Carpenter (Journeyman)', '2026-07-01')?.id).toBe('b');
    expect(selectInForceDeterminationRow(rows, 'Carpenter (Journeyman)', '2026-03-01')?.id).toBe('a');
  });

  it('breaks a same-effective-date tie by the higher version, regardless of input order', () => {
    const rows = [
      det({ id: 'v1', effective_on: '2026-01-01', version: 1, base_rate_cents: 5000 }),
      det({ id: 'v2', effective_on: '2026-01-01', version: 2, base_rate_cents: 5200 }),
    ];
    expect(selectInForceDeterminationRow(rows, 'Carpenter (Journeyman)', '2026-02-01')?.id).toBe('v2');
    expect(selectInForceDeterminationRow([...rows].reverse(), 'Carpenter (Journeyman)', '2026-02-01')?.id).toBe('v2');
  });

  it('skips a superseded/expired row (expires_on on or before the week)', () => {
    const rows = [
      det({ id: 'old', effective_on: '2026-01-01', expires_on: '2026-06-01', base_rate_cents: 5000 }),
      det({ id: 'new', effective_on: '2026-06-01', expires_on: null, base_rate_cents: 5200 }),
    ];
    // On the boundary week the prior row has expired and the new row is in force.
    expect(selectInForceDeterminationRow(rows, 'Carpenter (Journeyman)', '2026-06-01')?.id).toBe('new');
  });

  it('matches by craft when the classification label differs, and is null when nothing matches', () => {
    const rows = [det({ id: 'c', craft: 'electrician', classification: 'Inside Wireman (Electrician)' })];
    expect(selectInForceDeterminationRow(rows, 'electrician', '2026-07-01')?.id).toBe('c');
    expect(selectInForceDeterminationRow(rows, 'Plumber', '2026-07-01')).toBeNull();
  });

  it('is null when every matching row is future-dated', () => {
    const rows = [det({ id: 'f', effective_on: '2027-01-01' })];
    expect(selectInForceDeterminationRow(rows, 'Carpenter (Journeyman)', '2026-07-01')).toBeNull();
  });
});
