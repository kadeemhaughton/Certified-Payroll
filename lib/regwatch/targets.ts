// Derive the deduped set of determination pages the firm's active projects
// actually need, so the cron fetches only what is required. A target is a
// (provider, county, craft, classification, cycle) tuple; overlapping projects
// collapse to one target.
import { selectCycleForBidDate } from '@/lib/regwatch/cycle';

export interface WatchProject {
  id: string;
  county: string | null;
  bidAdvertisedOn: string | null;
}

export interface WatchLine {
  projectId: string;
  craft: string;
  classification: string;
}

export interface WatchTarget {
  provider: 'dir';
  county: string;
  craft: string;
  classification: string;
  cycleId: string;
  effectiveOn: string;
  indexUrl: string;
  nearBoundary: boolean;
}

export function buildWatchTargets(projects: WatchProject[], lines: WatchLine[]): WatchTarget[] {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const seen = new Map<string, WatchTarget>();
  for (const line of lines) {
    const project = byId.get(line.projectId);
    if (!project || !project.county || !project.bidAdvertisedOn) continue;
    const cycle = selectCycleForBidDate(project.bidAdvertisedOn);
    const key = `dir|${project.county.toLowerCase()}|${line.craft.toLowerCase()}|${line.classification.toLowerCase()}|${cycle.cycleId}`;
    if (seen.has(key)) continue;
    seen.set(key, {
      provider: 'dir',
      county: project.county,
      craft: line.craft,
      classification: line.classification,
      cycleId: cycle.cycleId,
      effectiveOn: cycle.effectiveOn,
      indexUrl: cycle.indexUrl,
      nearBoundary: cycle.nearBoundary,
    });
  }
  return [...seen.values()];
}
