// ADV-005-FIX-3 - pure helpers for the unified Project -> Strategy
// selector (ProjectStrategySwitcher.jsx). Kept separate from the
// component so the classification/grouping rules this ticket requires
// are unit-testable without mounting anything.

// Exactly the three strategy types the ticket authorizes - deliberately
// NOT a "Historical Strategy" category (explicitly out of scope), and
// never inferred from age/staleness, only from reliably-known fields:
// activeProjectSource (Local Draft vs Cloud) and, for a Cloud Strategy,
// whether it carries a real source_launch_analysis_id (set ONLY by the
// Launch Studio import flow - see launchStrategyImportFlow.js).
export function classifyStrategyType({ activeProjectSource, sourceLaunchAnalysisId }) {
  if (activeProjectSource !== 'cloud') return 'local_draft';
  return sourceLaunchAnalysisId ? 'launch_studio_import' : 'manual';
}

// Groups every known strategy (Local Drafts + Cloud Strategies) under
// its owning ADVESER project id, or the `null` key for
// "Personal / No Project" - an unlinked Cloud Strategy, or ANY Local
// Draft (Local Drafts have no project_id concept at all and are always
// Personal, per the ticket's own "Unlinked strategies" requirement).
// Never mutates its inputs, never reassigns an existing strategy's own
// project_id - purely a read-side view for the selector to render.
export function groupStrategiesByProject(localDrafts, cloudStrategies) {
  const groups = new Map();
  const ensure = (key) => {
    if (!groups.has(key)) groups.set(key, { cloud: [], local: [] });
    return groups.get(key);
  };
  ensure(null).local.push(...localDrafts);
  for (const strategy of cloudStrategies) {
    ensure(strategy.projectId ?? null).cloud.push(strategy);
  }
  return groups;
}

// Safe accessor - a project with nothing in it yet (a real ADVESER
// project with no linked strategy) still returns the empty shape rather
// than undefined, so callers never need their own fallback.
export function strategiesForProject(groups, projectId) {
  return groups.get(projectId ?? null) || { cloud: [], local: [] };
}
