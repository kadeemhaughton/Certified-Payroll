// Content hashing for change detection. DIR and SAM pages carry boilerplate and
// generated timestamps that change every fetch; hashing the raw bytes would raise
// a false change flag on every run. normalizeForHash collapses whitespace and
// strips known volatile lines before hashing, so only a substantive change (a
// rate, an effective date, an added classification) changes the hash. The
// boilerplate patterns are deliberately conservative: better an occasional false
// flag a human dismisses than a hidden real change.
import { createHash } from 'node:crypto';

const VOLATILE_LINE_PATTERNS: RegExp[] = [
  /^\s*(last\s+updated|generated|printed|retrieved|as\s+of)\b.*$/gim,
  /<!--[\s\S]*?-->/g, // HTML comments
  /\bpage\s+\d+\s+of\s+\d+\b/gi,
];

export function normalizeForHash(raw: string): string {
  let text = raw;
  for (const pattern of VOLATILE_LINE_PATTERNS) {
    text = text.replace(pattern, '');
  }
  return text.replace(/\s+/g, ' ').trim();
}

export function contentHash(raw: string): string {
  return createHash('sha256').update(normalizeForHash(raw), 'utf8').digest('hex');
}

// A per-candidate hash for the pending-flag dedup. The whole-page content hash is
// identical for every classification on a county page, so the flag must be keyed
// on the specific classification and its proposed figures, or only the first
// changed classification in a county would ever get a flag.
export function flagContentHash(parts: Array<string | number | null | undefined>): string {
  return createHash('sha256').update(parts.map((p) => String(p ?? '')).join('|'), 'utf8').digest('hex');
}
