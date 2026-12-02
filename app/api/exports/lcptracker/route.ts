import { NextResponse } from 'next/server';
import { generateExport } from '@/lib/api/export-service';

export async function POST(req: Request) {
  const { payrollId } = (await req.json().catch(() => ({}))) as { payrollId?: string };
  if (!payrollId) return NextResponse.json({ error: 'payrollId is required' }, { status: 400 });
  const result = await generateExport(payrollId, 'lcptracker_csv');
  return NextResponse.json(result.body, { status: result.status });
}
