// ADV-005-FIX-2 (delivery requirement) - "Include a representative
// multi-channel graph fixture with preparation, execution, validation,
// selective discovery and parallel branches." This is that fixture: a
// SentiPulse-style package with two independent channel branches
// (LinkedIn, Paid Search) that each run their own
// preparation -> execution -> validation sequence in parallel, ONE
// selective discovery action (a genuinely justified gap - the paid
// search budget - tied to a real downstream dependency, never "one
// research node per unknown"), and one optimization action. Exercised
// end-to-end through the real mapper so this doubles as an acceptance
// test for the whole feature, not just its individual rules (covered
// separately in strategyDecisionMapping.test.js).
import { describe, it, expect } from 'vitest';
import { mapStrategyDecisionPackageToGraph } from './strategyDecisionMapping.js';

export const EXECUTION_FIRST_FIXTURE_PACKAGE = {
  schemaVersion: 3,
  market: { facts: [], assumptions: [], unknowns: [] },
  competitors: { facts: [], assumptions: [], unknowns: [] },
  availableResources: { facts: [], assumptions: [], unknowns: [] },
  objectives: [
    { id: 'obj-0', statement: 'Grow qualified signups for SentiPulse', priority: 'high', justification: { facts: [], assumptions: [] } },
  ],
  channelDecisions: [
    { id: 'ch-linkedin', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: ['obj-0'], priority: 'high', justification: { facts: [], assumptions: [] } },
    { id: 'ch-paid-search', channelId: 'paid_search', channelName: 'Paid Search', relatedObjectiveIds: ['obj-0'], priority: 'medium', justification: { facts: [], assumptions: [] } },
  ],
  hypotheses: [
    { id: 'hyp-linkedin', statement: 'Founder-voice LinkedIn posts drive more signups than brand-voice posts', relatedObjectiveIds: ['obj-0'], confidence: 'medium', evidence: [] },
    { id: 'hyp-paid-search', statement: 'Paid search can acquire signups under the target CPA', relatedObjectiveIds: ['obj-0'], confidence: 'low', evidence: [] },
  ],
  actions: [
    // Selective discovery (Option B) - genuinely justified: a paid
    // campaign cannot be budgeted without this, so it is a real
    // dependency of act-prep-paid-search below, not a generic unknown.
    {
      id: 'act-discovery-budget',
      title: 'Determine paid search budget ceiling',
      description: 'Confirm the maximum monthly spend finance will approve before any paid campaign is built.',
      priority: 'high',
      executionPhase: 'discovery',
      relatedChannelId: 'ch-paid-search',
      relatedHypothesisIds: [],
      dependsOnActionIds: [],
      expectedDeliverable: 'Approved monthly budget range',
      completionCriteria: 'Finance has signed off on a specific budget ceiling',
    },
    // LinkedIn branch - preparation -> execution, independent of Paid Search.
    {
      id: 'act-prep-linkedin',
      title: 'Set up LinkedIn company page and content calendar',
      description: 'Create the company page and draft a 30-day founder-voice content calendar.',
      priority: 'high',
      executionPhase: 'preparation',
      relatedChannelId: 'ch-linkedin',
      relatedHypothesisIds: [],
      dependsOnActionIds: [],
      completionCriteria: 'Company page live, calendar approved',
    },
    {
      id: 'act-exec-linkedin',
      title: 'Publish 3x/week LinkedIn founder posts',
      description: 'Execute the content calendar.',
      priority: 'high',
      executionPhase: 'execution',
      relatedChannelId: 'ch-linkedin',
      relatedHypothesisIds: [],
      dependsOnActionIds: ['act-prep-linkedin'],
    },
    // Paid Search branch - depends on the discovery action above for its
    // budget, then its own preparation -> execution, in parallel with LinkedIn.
    {
      id: 'act-prep-paid-search',
      title: 'Build paid search campaign structure and ad creatives',
      description: 'Build the campaign structure within the approved budget ceiling.',
      priority: 'medium',
      executionPhase: 'preparation',
      relatedChannelId: 'ch-paid-search',
      relatedHypothesisIds: [],
      dependsOnActionIds: ['act-discovery-budget'],
    },
    {
      id: 'act-exec-paid-search',
      title: 'Launch the paid search campaign',
      description: 'Launch within the approved budget ceiling.',
      priority: 'medium',
      executionPhase: 'execution',
      relatedChannelId: 'ch-paid-search',
      relatedHypothesisIds: [],
      dependsOnActionIds: ['act-prep-paid-search'],
    },
    // Optimization - only for the channel where it is actually justified
    // (paid search has a tunable budget/keyword mix; LinkedIn posting
    // cadence does not get an optimization node here - "include
    // optimization tasks only when justified").
    {
      id: 'act-optimize-paid-search',
      title: 'Reallocate budget toward best-performing keywords',
      description: 'Shift spend toward the keywords with the lowest CPA once enough data exists.',
      priority: 'medium',
      executionPhase: 'optimization',
      relatedChannelId: 'ch-paid-search',
      relatedHypothesisIds: [],
      dependsOnActionIds: ['act-exec-paid-search'],
    },
  ],
  experiments: [
    {
      id: 'exp-linkedin-voice',
      title: 'A/B test founder-voice vs brand-voice LinkedIn posts',
      hypothesisId: 'hyp-linkedin',
      method: 'A/B test, alternating post voice for 4 weeks',
      successCriteria: 'Founder-voice posts show a statistically significant lift in profile-to-signup CTR',
      relatedActionIds: ['act-exec-linkedin'],
      relatedChannelId: 'ch-linkedin',
    },
    {
      id: 'exp-paid-search-cpa',
      title: 'Measure paid search CPA against target',
      hypothesisId: 'hyp-paid-search',
      method: 'Run the campaign for 2 weeks and measure CPA',
      successCriteria: 'CPA is at or below the target set during discovery',
      relatedActionIds: ['act-exec-paid-search'],
      relatedChannelId: 'ch-paid-search',
    },
  ],
  recommendationSummary: 'Run LinkedIn organic and paid search in parallel; paid search is gated on a discovery step for budget before any spend commitment.',
  generatedFromRevisionId: 'rev-fixture-1',
  generatedAt: '2026-01-01T00:00:00.000Z',
};

describe('mapStrategyDecisionPackageToGraph - representative multi-channel fixture (ADV-005-FIX-2 delivery requirement)', () => {
  function mapFixture() {
    return mapStrategyDecisionPackageToGraph(EXECUTION_FIRST_FIXTURE_PACKAGE, 'export-fixture-1');
  }

  it('maps every decision to exactly one node, with no fabricated result/nextStep nodes', () => {
    const { nodes } = mapFixture();
    expect(nodes).toHaveLength(13); // 1 objective + 2 channels + 2 hypotheses + 6 actions + 2 experiments
    expect(nodes.every((n) => n.data.nodeType !== 'result' && n.data.nodeType !== 'nextStep')).toBe(true);
  });

  it('the selective discovery action is phase-tagged "discovery" and sits in an earlier band (visually ABOVE) than the preparation it unblocks - never downstream of the decision it gates', () => {
    const { nodes } = mapFixture();
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(byId['act-discovery-budget'].data.executionPhase).toBe('discovery');
    expect(byId['act-discovery-budget'].position.y).toBeLessThan(byId['act-prep-paid-search'].position.y);
  });

  it('the paid-search preparation action has a real dependency edge from the discovery action it is actually gated on', () => {
    const { nodes, edges } = mapFixture();
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(byId['act-prep-paid-search'].data.dependencies).toContain(byId['act-discovery-budget'].id);
    expect(edges.some((e) => e.source === byId['act-discovery-budget'].id && e.target === byId['act-prep-paid-search'].id)).toBe(true);
  });

  it('each channel runs its own preparation -> execution sequence, visible as real dependency edges', () => {
    const { nodes, edges } = mapFixture();
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['act-prep-linkedin'].id && e.target === byId['act-exec-linkedin'].id)).toBe(true);
    expect(edges.some((e) => e.source === byId['act-prep-paid-search'].id && e.target === byId['act-exec-paid-search'].id)).toBe(true);
  });

  it('the two channel branches are independent of each other (LinkedIn\'s actions never depend on Paid Search\'s, or vice versa) - a real parallel structure, not a template', () => {
    const { nodes } = mapFixture();
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(byId['act-prep-linkedin'].data.dependencies).toEqual([]);
    expect(byId['act-exec-linkedin'].data.dependencies).toEqual([byId['act-prep-linkedin'].id]);
    expect(byId['act-prep-paid-search'].data.dependencies).not.toContain(byId['act-prep-linkedin'].id);
    expect(byId['act-prep-paid-search'].data.dependencies).not.toContain(byId['act-exec-linkedin'].id);
  });

  it('each validation experiment is connected back to its own channel through the real action dependency path, never a fabricated or redundant direct edge, and never a cross-channel link', () => {
    const { nodes, edges } = mapFixture();
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    // Both experiments' relatedActionIds already belong to the SAME
    // channel their relatedChannelId names, so channel -> action ->
    // experiment already shows the relationship - the direct
    // channel -> experiment edge is redundant and correctly omitted
    // (ADV-005-FIX-2 Final Graph Layout Correction).
    expect(edges.some((e) => e.source === byId['ch-linkedin'].id && e.target === byId['exp-linkedin-voice'].id)).toBe(false);
    expect(edges.some((e) => e.source === byId['ch-paid-search'].id && e.target === byId['exp-paid-search-cpa'].id)).toBe(false);
    // The real, indirect path is still fully there.
    expect(edges.some((e) => e.source === byId['act-exec-linkedin'].id && e.target === byId['exp-linkedin-voice'].id)).toBe(true);
    expect(edges.some((e) => e.source === byId['act-exec-paid-search'].id && e.target === byId['exp-paid-search-cpa'].id)).toBe(true);
    // Never a fabricated cross-channel link either.
    expect(edges.some((e) => e.source === byId['ch-linkedin'].id && e.target === byId['exp-paid-search-cpa'].id)).toBe(false);
    expect(edges.some((e) => e.source === byId['ch-paid-search'].id && e.target === byId['exp-linkedin-voice'].id)).toBe(false);
  });

  it('the optimization action exists only for paid search (where it is justified) and depends on that channel\'s execution action', () => {
    const { nodes, edges } = mapFixture();
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(byId['act-optimize-paid-search'].data.executionPhase).toBe('optimization');
    expect(edges.some((e) => e.source === byId['act-exec-paid-search'].id && e.target === byId['act-optimize-paid-search'].id)).toBe(true);
    // LinkedIn deliberately has no optimization action in this fixture -
    // never filler, only where justified.
    expect(nodes.some((n) => n.data.sourceDecisionRef.decisionType === 'action' && n.data.executionPhase === 'optimization' && n.data.description.includes('LinkedIn'))).toBe(false);
  });

  it('phase bands appear top to bottom in the expected order: discovery, preparation, execution, validation (experiments), optimization', () => {
    const { nodes } = mapFixture();
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    const discoveryY = byId['act-discovery-budget'].position.y;
    const prepY = Math.min(byId['act-prep-linkedin'].position.y, byId['act-prep-paid-search'].position.y);
    const execY = Math.min(byId['act-exec-linkedin'].position.y, byId['act-exec-paid-search'].position.y);
    const validationExperimentY = Math.min(byId['exp-linkedin-voice'].position.y, byId['exp-paid-search-cpa'].position.y);
    const optimizationY = byId['act-optimize-paid-search'].position.y;
    expect(discoveryY).toBeLessThan(prepY);
    expect(prepY).toBeLessThan(execY);
    expect(execY).toBeLessThan(validationExperimentY);
    expect(validationExperimentY).toBeLessThan(optimizationY);
  });

  it('the two channel branches keep their own horizontal lane as they move down through preparation, execution and validation - a real parallel vertical branch, not just a shared band', () => {
    const { nodes } = mapFixture();
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    const linkedinLaneX = byId['ch-linkedin'].position.x;
    const paidSearchLaneX = byId['ch-paid-search'].position.x;
    expect(linkedinLaneX).not.toBe(paidSearchLaneX); // the two channels start in distinct lanes
    for (const id of ['act-prep-linkedin', 'act-exec-linkedin', 'exp-linkedin-voice']) {
      expect(Math.abs(byId[id].position.x - linkedinLaneX)).toBeLessThanOrEqual(Math.abs(byId[id].position.x - paidSearchLaneX));
    }
    for (const id of ['act-prep-paid-search', 'act-exec-paid-search', 'exp-paid-search-cpa']) {
      expect(Math.abs(byId[id].position.x - paidSearchLaneX)).toBeLessThanOrEqual(Math.abs(byId[id].position.x - linkedinLaneX));
    }
  });

  it('is fully deterministic - mapping the same fixture twice produces the exact same node positions and the exact same edges, by decision identity (raw node ids are expected to differ between separate mapper calls)', () => {
    const run = () => {
      const { nodes, edges } = mapFixture();
      const decisionIdByNodeId = new Map(nodes.map((n) => [n.id, n.data.sourceDecisionRef.decisionId]));
      return {
        positionsByDecisionId: Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n.position])),
        edgeKeys: edges.map((e) => `${decisionIdByNodeId.get(e.source)}->${decisionIdByNodeId.get(e.target)}`).sort(),
      };
    };
    const a = run();
    const b = run();
    expect(a).toEqual(b);
  });
});
