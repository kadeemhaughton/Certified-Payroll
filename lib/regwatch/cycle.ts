// DIR prevailing-wage cycle selection by a project's bid-advertised date.
//
// DIR issues general determinations twice a year: February 22 (cycle {YYYY}-1)
// and August 22 (cycle {YYYY}-2), each effective ten days after issue (Feb 22 ->
// March 3 in a leap year, else March 4; Aug 22 -> September 1). A public-works
// project uses the determination in force when its call for bids was advertised,
// for the life of the project.
//
// MEDIUM CONFIDENCE: the bid-date selection rule is set by Labor Code 1773.2 /
// 8 CCR 16000 and the DIR Superseded-determinations index, not by the pages the
// sources check read. selectCycleForBidDate flags nearBoundary when a bid date
// falls in a cycle's issue-to-effective window so a human confirms rather than
// the system silently choosing. Verify against the DIR Superseded index before
// relying on it unattended (README Phase 2 note).

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export interface CycleSelection {
  cycleId: string; // e.g. '2026-2'
  indexUrl: string;
  effectiveOn: string; // the chosen cycle's effective date
  nearBoundary: boolean; // bid date is inside an issue-to-effective window
}

export function selectCycleForBidDate(bidAdvertisedOn: string): CycleSelection {
  const year = parseInt(bidAdvertisedOn.slice(0, 4), 10);
  const marchEffective = isLeap(year) ? `${year}-03-03` : `${year}-03-04`;
  const sepEffective = `${year}-09-01`;
  const febIssue = `${year}-02-22`;
  const augIssue = `${year}-08-22`;

  let cycleId: string;
  let effectiveOn: string;
  if (bidAdvertisedOn >= sepEffective) {
    cycleId = `${year}-2`;
    effectiveOn = sepEffective;
  } else if (bidAdvertisedOn >= marchEffective) {
    cycleId = `${year}-1`;
    effectiveOn = marchEffective;
  } else {
    // Before this year's spring determination took effect, the prior August
    // cycle is still in force.
    cycleId = `${year - 1}-2`;
    effectiveOn = `${year - 1}-09-01`;
  }

  const nearBoundary =
    (bidAdvertisedOn >= febIssue && bidAdvertisedOn < marchEffective) ||
    (bidAdvertisedOn >= augIssue && bidAdvertisedOn < sepEffective);

  return {
    cycleId,
    indexUrl: `https://www.dir.ca.gov/OPRL/${cycleId}/PWD/index.htm`,
    effectiveOn,
    nearBoundary,
  };
}
