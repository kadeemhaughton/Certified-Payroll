// Shared export pipeline used by the three export routes. Authorizes via the
// signed-in user's RLS, derives the document from the engine snapshot (the frozen
// certified snapshot when present, otherwise a live draft computation), optionally
// persists to Storage when a service role is configured, records a cpr_exports
// row, and appends an export entry to the append-only audit_log.
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { loadPayrollContext, resolveComputed } from '@/lib/db/queries';
import { buildLcpCsv } from '@/lib/integrations/lcptracker';
import { buildEcprXml } from '@/lib/integrations/ecpr';
import { buildWh347Csv } from '@/lib/integrations/wh347';
import { hasServiceRole, createSupabaseServiceClient } from '@/lib/supabase/service';
import type { Database } from '@/lib/db/database.types';

type ExportFormat = Database['public']['Enums']['export_format'];

export interface ExportResult {
  status: number;
  body: Record<string, unknown>;
}

export async function generateExport(payrollId: string, format: ExportFormat): Promise<ExportResult> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: 401, body: { error: 'not authenticated' } };

  const ctx = await loadPayrollContext(supabase, payrollId);
  if (!ctx) return { status: 404, body: { error: 'payroll not found or not accessible' } };

  const { computed, source } = resolveComputed(ctx);

  let content: string;
  let filename: string;
  let contentType: string;
  switch (format) {
    case 'lcptracker_csv':
      content = buildLcpCsv(ctx.exportContext, computed);
      filename = `payroll-${ctx.payroll.payroll_number}.lcptracker.csv`;
      contentType = 'text/csv';
      break;
    case 'dir_ecpr_xml':
      content = buildEcprXml(ctx.exportContext, computed);
      filename = `payroll-${ctx.payroll.payroll_number}.ecpr.xml`;
      contentType = 'application/xml';
      break;
    case 'wh347':
      content = buildWh347Csv(ctx.exportContext, computed);
      filename = `payroll-${ctx.payroll.payroll_number}.wh347.csv`;
      contentType = 'text/csv';
      break;
  }

  let storagePath: string | null = null;
  if (hasServiceRole()) {
    try {
      const svc = createSupabaseServiceClient();
      const path = `${ctx.firmClientId}/${payrollId}/${filename}`;
      const { error } = await svc.storage.from('exports').upload(path, content, { contentType, upsert: true });
      if (!error) storagePath = path;
    } catch {
      // Storage is optional in environments without a service role; the content
      // is still returned for direct download.
    }
  }

  await supabase.from('cpr_exports').insert({ payroll_id: payrollId, format, storage_path: storagePath });
  await supabase.rpc('log_compliance_event', {
    p_action: 'export',
    p_entity: 'payroll',
    p_entity_id: payrollId,
    p_firm_client_id: ctx.firmClientId,
    p_after: { format, grossCents: computed.totals.grossCents, source, storagePath },
  });

  return {
    status: 200,
    body: { filename, contentType, content, storagePath, source, grossCents: computed.totals.grossCents },
  };
}
