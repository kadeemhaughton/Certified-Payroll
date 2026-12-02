// Regulatory-watch orchestration for the cron job. Runs as the service role.
// Builds the fetch targets from the firm's active projects, fetches each DIR
// county page, content-hashes and diffs against the in-force determination, and
// inserts a pending flag (deduped by content hash) plus an audit_log entry when a
// rate changed. It never writes determinations and never emits a rate on parse
// drift; it only queues candidates for human approval.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/database.types';
import { buildWatchTargets } from '@/lib/regwatch/targets';
import { fetchDirCounty } from '@/lib/regwatch/fetchers';
import { contentHash, flagContentHash } from '@/lib/regwatch/hash';
import { diffDetermination, hasChange } from '@/lib/regwatch/diff';
import type { InForceDetermination, RateCandidate } from '@/lib/regwatch/types';

type Svc = SupabaseClient<Database>;

export interface RegWatchSummary {
  targets: number;
  fetched: number;
  changed: number;
  flagged: number;
  parseShapeAlerts: number;
  errors: string[];
}

function norm(s: string): string {
  return s.trim().toLowerCase();
}

export async function runRegulatoryWatch(svc: Svc): Promise<RegWatchSummary> {
  const summary: RegWatchSummary = { targets: 0, fetched: 0, changed: 0, flagged: 0, parseShapeAlerts: 0, errors: [] };
  const today = new Date().toISOString().slice(0, 10);

  const { data: projects } = await svc
    .from('projects')
    .select('id, county, bid_advertised_on')
    .in('status', ['active', 'flag']);
  if (!projects || projects.length === 0) return summary;

  const projectIds = projects.map((p) => p.id);
  const { data: payrolls } = await svc.from('payrolls').select('id, project_id').in('project_id', projectIds);
  const projectByPayroll = new Map((payrolls ?? []).map((p) => [p.id, p.project_id]));
  const payrollIds = (payrolls ?? []).map((p) => p.id);

  const { data: lines } = payrollIds.length
    ? await svc.from('payroll_lines').select('payroll_id, classification, determination_id').in('payroll_id', payrollIds)
    : { data: [] as { payroll_id: string; classification: string; determination_id: string | null }[] };
  const detIds = [...new Set((lines ?? []).map((l) => l.determination_id).filter((x): x is string => Boolean(x)))];
  const { data: dets } = detIds.length
    ? await svc.from('determinations').select('id, craft, classification').in('id', detIds)
    : { data: [] as { id: string; craft: string; classification: string }[] };
  const craftByDet = new Map((dets ?? []).map((d) => [d.id, d.craft]));

  const watchLines = (lines ?? [])
    .map((l) => {
      const projectId = projectByPayroll.get(l.payroll_id);
      if (!projectId) return null;
      return {
        projectId,
        craft: l.determination_id ? (craftByDet.get(l.determination_id) ?? l.classification) : l.classification,
        classification: l.classification,
      };
    })
    .filter((x): x is { projectId: string; craft: string; classification: string } => x !== null);

  const targets = buildWatchTargets(
    projects.map((p) => ({ id: p.id, county: p.county, bidAdvertisedOn: p.bid_advertised_on })),
    watchLines,
  );
  summary.targets = targets.length;

  for (const target of targets) {
    const result = await fetchDirCounty(target);
    summary.fetched += 1;
    const pageHash = result.rawText ? contentHash(result.rawText) : contentHash(`${result.sourceUrl}|${result.error ?? 'error'}`);

    const { data: fetchRow } = await svc
      .from('regulatory_fetches')
      .insert({
        provider: 'dir',
        source_url: result.sourceUrl,
        scope: { county: target.county, craft: target.craft, classification: target.classification, cycle_id: target.cycleId },
        content_hash: pageHash,
        raw_text: result.rawText ? result.rawText.slice(0, 100_000) : null,
        format: 'html',
        http_status: result.httpStatus,
        parse_shape_ok: result.parse.parseShapeOk,
        bytes: result.rawText ? result.rawText.length : 0,
      })
      .select('id')
      .single();

    if (result.error) summary.errors.push(`${target.county}/${target.classification}: ${result.error}`);
    if (!result.parse.parseShapeOk) {
      summary.parseShapeAlerts += 1;
      continue; // alert raised; never emit a rate on drift
    }

    // Exact normalized classification match only. A fuzzy match could attach a
    // page row to the wrong classification; the engine resolves lines by exact
    // classification anyway, so a mis-attached rate would be dead or misleading.
    const candidate = result.parse.rows.find((r) => norm(r.classification) === norm(target.classification));
    if (!candidate) continue;

    const { data: inForceRows } = await svc
      .from('determinations')
      .select('*')
      .eq('county', target.county)
      .eq('classification', candidate.classification)
      .lte('effective_on', today)
      .order('effective_on', { ascending: false })
      .limit(1);
    const inForceRow = (inForceRows ?? [])[0];
    const inForce: InForceDetermination | null = inForceRow
      ? {
          id: inForceRow.id,
          craft: inForceRow.craft,
          classification: inForceRow.classification,
          county: inForceRow.county,
          effectiveOn: inForceRow.effective_on,
          baseRateCents: inForceRow.base_rate_cents,
          fringeRateCents: inForceRow.fringe_rate_cents,
          expiresOn: inForceRow.expires_on,
        }
      : null;

    const candidateForDiff: RateCandidate = candidate;
    const diff = diffDetermination(inForce, candidateForDiff);
    if (!hasChange(diff)) continue;
    summary.changed += 1;

    // Per-candidate hash so distinct classifications on the same county page get
    // distinct pending flags (the whole-page hash is identical for all of them).
    const flagHash = flagContentHash([pageHash, candidate.classification, candidate.baseRateCents, candidate.fringeRateCents, candidate.effectiveOn]);
    const { data: existing } = await svc
      .from('regulatory_watch_flags')
      .select('id')
      .eq('content_hash', flagHash)
      .eq('status', 'pending')
      .limit(1);
    if ((existing ?? []).length > 0) continue;

    const { error: insertError } = await svc.from('regulatory_watch_flags').insert({
      fetch_id: fetchRow?.id ?? null,
      provider: 'dir',
      status: 'pending',
      county: target.county,
      craft: candidate.craft,
      classification: candidate.classification,
      cycle_id: target.cycleId,
      proposed_effective_on: candidate.effectiveOn,
      proposed_expires_on: candidate.expiresOn ?? null,
      proposed_base_rate_cents: candidate.baseRateCents,
      proposed_fringe_rate_cents: candidate.fringeRateCents,
      source_url: candidate.sourceUrl ?? result.sourceUrl,
      content_hash: flagHash,
      in_force_determination_id: inForce?.id ?? null,
      diff_json: diff as unknown as Database['public']['Tables']['regulatory_watch_flags']['Insert']['diff_json'],
    });
    if (insertError) {
      summary.errors.push(`flag insert ${target.county}/${candidate.classification}: ${insertError.message}`);
      continue;
    }
    summary.flagged += 1;
    await svc.from('audit_log').insert({
      action: 'regwatch_flag_raised',
      entity: 'determination',
      firm_client_id: null,
      after_json: {
        county: target.county,
        classification: candidate.classification,
        proposed_base_rate_cents: candidate.baseRateCents,
        proposed_fringe_rate_cents: candidate.fringeRateCents,
        source_url: candidate.sourceUrl ?? result.sourceUrl,
      },
    });
  }

  return summary;
}
