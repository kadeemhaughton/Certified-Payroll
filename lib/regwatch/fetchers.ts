// Provider-agnostic fetch adapters for the regulatory-watch cron. Each fetches a
// source over HTTPS and hands the text to the deterministic parser. Network
// failures and layout drift degrade gracefully: the caller still records a
// provenance row and raises a human-visible alert rather than emitting a rate.
//
// Runs on Vercel (open egress). In a restricted environment the fetch may be
// blocked; the adapters catch that and return a structured failure.
import { parseDirCountyTable, type DirParseResult } from '@/lib/regwatch/parse-dir';
import { parseSamWd, type SamParseResult } from '@/lib/regwatch/parse-sam';

// DIR county subtrade page codes. Partial map covering the demo counties; it must
// be completed against the DIR county subtrade index (jrnylist.html) for
// production. An unmapped county yields a graceful skip, not a wrong fetch.
export const DIR_COUNTY_CODES: Record<string, string> = {
  alameda: 'ALA',
  'contra costa': 'CON',
  fresno: 'FRE',
  'los angeles': 'LOS',
  orange: 'ORA',
  placer: 'PLA',
  sacramento: 'SAC',
  'san diego': 'SDO',
  'san francisco': 'SFO',
};

async function fetchText(url: string, accept: string): Promise<{ status: number; text: string }> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Plumbline-RegulatoryWatch/1.0', Accept: accept },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  return { status: res.status, text };
}

export interface DirFetchTarget {
  county: string;
  craft: string;
  classification: string;
  cycleId: string;
  effectiveOn: string;
}

export interface DirFetchResult {
  sourceUrl: string;
  httpStatus: number | null;
  rawText: string | null;
  parse: DirParseResult;
  error?: string;
}

export async function fetchDirCounty(target: DirFetchTarget): Promise<DirFetchResult> {
  const code = DIR_COUNTY_CODES[target.county.trim().toLowerCase()];
  if (!code) {
    const indexUrl = `https://www.dir.ca.gov/OPRL/${target.cycleId}/PWD/index.htm`;
    return {
      sourceUrl: indexUrl,
      httpStatus: null,
      rawText: null,
      parse: { parseShapeOk: false, rows: [] },
      error: `no DIR county code mapped for "${target.county}"`,
    };
  }
  const sourceUrl = `https://www.dir.ca.gov/OPRL/${target.cycleId}/PWD/Determinations/Subtrades/${code}.html`;
  try {
    const { status, text } = await fetchText(sourceUrl, 'text/html');
    const parse = parseDirCountyTable(text, {
      county: target.county,
      cycleId: target.cycleId,
      effectiveOn: target.effectiveOn,
      sourceUrl,
    });
    return { sourceUrl, httpStatus: status, rawText: text, parse };
  } catch (e) {
    return {
      sourceUrl,
      httpStatus: null,
      rawText: null,
      parse: { parseShapeOk: false, rows: [] },
      error: (e as Error).message,
    };
  }
}

export interface SamFetchTarget {
  county: string;
  wdNumber: string;
  wdRevision: string;
  effectiveOn: string;
  url: string; // the WD .txt download URL named in the contract
}

export interface SamFetchResult {
  sourceUrl: string;
  httpStatus: number | null;
  rawText: string | null;
  parse: SamParseResult;
  error?: string;
}

// SAM.gov has no public wage-determination API and the listing is a JS SPA, so a
// plain GET returns a WD body only for a direct .txt download URL. Where that is
// unavailable the job falls back to a manually saved file (recorded as a fetch
// with parse_shape_ok=false).
export async function fetchSamWd(target: SamFetchTarget): Promise<SamFetchResult> {
  try {
    const { status, text } = await fetchText(target.url, 'text/plain');
    const parse = parseSamWd(text, {
      county: target.county,
      wdNumber: target.wdNumber,
      wdRevision: target.wdRevision,
      effectiveOn: target.effectiveOn,
      sourceUrl: target.url,
    });
    return { sourceUrl: target.url, httpStatus: status, rawText: text, parse };
  } catch (e) {
    return {
      sourceUrl: target.url,
      httpStatus: null,
      rawText: null,
      parse: { parseShapeOk: false, rows: [] },
      error: (e as Error).message,
    };
  }
}
