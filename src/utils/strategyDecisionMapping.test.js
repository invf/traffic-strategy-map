// ADV-004 - pure unit tests for mapStrategyDecisionPackageToGraph
// (deterministic, no-LLM package -> graph mapping) and
// reconcileImportedGraph (merge-safe re-import). No store, no network -
// same reasoning as useStore.js's own header for why these live as
// standalone pure functions.
import { describe, it, expect } from 'vitest';
import { mapStrategyDecisionPackageToGraph, reconcileImportedGraph } from './strategyDecisionMapping.js';

function minimalPackage(overrides = {}) {
  return {
    schemaVersion: 1,
    market: { facts: [], assumptions: [], unknowns: [] },
    competitors: { facts: [], assumptions: [], unknowns: [] },
    availableResources: { facts: [], assumptions: [], unknowns: [] },
    objectives: [],
    channelDecisions: [],
    hypotheses: [],
    actions: [],
    experiments: [],
    recommendationSummary: '',
    generatedFromRevisionId: 'rev-1',
    generatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('mapStrategyDecisionPackageToGraph', () => {
  it('maps each objective to an idea node, each channel decision to a channel node, each hypothesis to a hypothesis node, each action to an action node, and each experiment to a test node', () => {
    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'Grow signups', priority: 'high', justification: { facts: [], assumptions: [] } }],
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', relatedObjectiveIds: ['obj-0'], priority: 'high', justification: { facts: [], assumptions: [] } }],
      hypotheses: [{ id: 'hyp-0', statement: 'LinkedIn drives signups', relatedObjectiveIds: ['obj-0'], confidence: 'medium', evidence: [] }],
      actions: [{ id: 'act-0', title: 'Post on LinkedIn', description: 'd', priority: 'high', relatedHypothesisIds: ['hyp-0'], dependsOnActionIds: [] }],
      experiments: [{ id: 'exp-0', title: 'A/B test headline', hypothesisId: 'hyp-0', method: 'm', successCriteria: 's', relatedActionIds: ['act-0'] }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const types = nodes.map((n) => n.data.nodeType);
    expect(types).toEqual(['idea', 'channel', 'hypothesis', 'action', 'test']);
  });

  it('never produces a result or nextStep node - nothing has executed yet at import time', () => {
    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'X', priority: 'high', justification: { facts: [], assumptions: [] } }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    expect(nodes.every((n) => n.data.nodeType !== 'result' && n.data.nodeType !== 'nextStep')).toBe(true);
  });

  it('stamps every generated node with sourceDecisionRef (exportId, decisionId, decisionType)', () => {
    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'X', priority: 'high', justification: { facts: [], assumptions: [] } }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-42');
    expect(nodes[0].data.sourceDecisionRef).toEqual({ exportId: 'export-42', decisionId: 'obj-0', decisionType: 'objective' });
  });

  it('creates an edge from an objective node to a channel decision node that relates to it', () => {
    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'Grow signups', priority: 'high', justification: { facts: [], assumptions: [] } }],
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', relatedObjectiveIds: ['obj-0'], priority: 'high', justification: { facts: [], assumptions: [] } }],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const objNode = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'obj-0');
    const chNode = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'ch-0');
    expect(edges.some((e) => e.source === objNode.id && e.target === chNode.id)).toBe(true);
  });

  it('resolves an action\'s dependsOnActionIds to the REAL mapped node ids (never the package\'s own string ids)', () => {
    const pkg = minimalPackage({
      actions: [
        { id: 'act-0', title: 'Write post', description: 'd', priority: 'high', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-1', title: 'Publish post', description: 'd', priority: 'high', relatedHypothesisIds: [], dependsOnActionIds: ['act-0'] },
      ],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const act0Node = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'act-0');
    const act1Node = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'act-1');
    expect(act1Node.data.dependencies).toEqual([act0Node.id]);
    expect(act1Node.data.dependencies[0]).not.toBe('act-0');
    expect(edges.some((e) => e.source === act0Node.id && e.target === act1Node.id)).toBe(true);
  });

  it('carries priority straight through without any translation (the deterministic mapper never fuzzy-translates)', () => {
    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'X', priority: 'low', justification: { facts: [], assumptions: [] } }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    expect(nodes[0].data.priority).toBe('low');
  });

  it('every generated node starts with locallyEdited: false', () => {
    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'X', priority: 'high', justification: { facts: [], assumptions: [] } }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    expect(nodes[0].data.locallyEdited).toBe(false);
  });
});

describe('reconcileImportedGraph', () => {
  function importedNode(decisionId, overrides = {}) {
    return {
      id: `existing-${decisionId}`,
      type: 'custom',
      position: { x: 0, y: 0 },
      data: {
        label: 'Old label',
        nodeType: 'idea',
        status: 'todo',
        priority: 'medium',
        description: 'old',
        context: { why: '', product: '', audience: '', expectedResult: '' },
        actionPlan: { todo: '', tools: '', kpi: '', deadline: '', executionStatus: 'pending', actionItems: [], plannedTimeframe: null },
        comments: [],
        dependencies: [],
        sourceDecisionRef: { exportId: 'export-old', decisionId, decisionType: 'objective' },
        locallyEdited: false,
        ...overrides,
      },
    };
  }

  function handCreatedNode(id) {
    return {
      id,
      type: 'custom',
      position: { x: 0, y: 0 },
      data: {
        label: 'My own node',
        nodeType: 'idea',
        status: 'todo',
        priority: 'medium',
        description: '',
        context: { why: '', product: '', audience: '', expectedResult: '' },
        actionPlan: { todo: '', tools: '', kpi: '', deadline: '', executionStatus: 'pending', actionItems: [], plannedTimeframe: null },
        comments: [],
        dependencies: [],
        sourceDecisionRef: null,
        locallyEdited: false,
      },
    };
  }

  it('branch 1 (ADD NEW): a mapped decision with no existing match is added as a new node', () => {
    const pkg = minimalPackage({ objectives: [{ id: 'obj-0', statement: 'New objective', priority: 'high', justification: { facts: [], assumptions: [] } }] });
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');

    const result = reconcileImportedGraph([], [], mappedNodes, mappedEdges);
    expect(result.nodes).toHaveLength(1);
    expect(result.addedCount).toBe(1);
    expect(result.updatedCount).toBe(0);
    expect(result.preservedCount).toBe(0);
  });

  it('branch 2 (UPDATE IN PLACE): a mapped decision matching an existing, NOT locally-edited node is updated in place, keeping the SAME node id', () => {
    const existing = importedNode('obj-0', { label: 'Old label' });
    const pkg = minimalPackage({ objectives: [{ id: 'obj-0', statement: 'Updated objective text', priority: 'high', justification: { facts: [], assumptions: [] } }] });
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-2');

    const result = reconcileImportedGraph([existing], [], mappedNodes, mappedEdges);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].id).toBe(existing.id); // same node id preserved, never replaced wholesale
    expect(result.nodes[0].data.label).toBe('Updated objective text');
    expect(result.updatedCount).toBe(1);
    expect(result.addedCount).toBe(0);
  });

  it('branch 3 (PRESERVE): a mapped decision matching an existing, LOCALLY-EDITED node is left completely untouched', () => {
    const existing = importedNode('obj-0', { label: 'My hand-edited label', locallyEdited: true });
    const pkg = minimalPackage({ objectives: [{ id: 'obj-0', statement: 'A newer AI-generated statement', priority: 'high', justification: { facts: [], assumptions: [] } }] });
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-2');

    const result = reconcileImportedGraph([existing], [], mappedNodes, mappedEdges);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].data.label).toBe('My hand-edited label'); // untouched
    expect(result.nodes[0].data.locallyEdited).toBe(true);
    expect(result.preservedCount).toBe(1);
    expect(result.updatedCount).toBe(0);
  });

  it('branch 4 (LEAVE ORPHANED): an existing import-sourced node whose decision no longer appears in the new package is left in place, never deleted', () => {
    const existing = importedNode('obj-removed', { label: 'Still here' });
    const pkg = minimalPackage({ objectives: [] }); // the new package no longer has obj-removed at all
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-2');

    const result = reconcileImportedGraph([existing], [], mappedNodes, mappedEdges);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].id).toBe(existing.id);
    expect(result.nodes[0].data.label).toBe('Still here');
  });

  it('branch 5 (NEVER TOUCH HAND-CREATED): a node with sourceDecisionRef: null is never affected by import, regardless of what the new package contains', () => {
    const handNode = handCreatedNode('hand-1');
    const pkg = minimalPackage({ objectives: [{ id: 'obj-0', statement: 'Something unrelated', priority: 'high', justification: { facts: [], assumptions: [] } }] });
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');

    const result = reconcileImportedGraph([handNode], [], mappedNodes, mappedEdges);
    expect(result.nodes.find((n) => n.id === 'hand-1')).toEqual(handNode);
    expect(result.nodes).toHaveLength(2); // the hand-created node PLUS the one new import
  });

  it('a mixed re-import: one updated, one preserved, one newly added, one orphaned-but-kept, and one hand-created node untouched, all in a single call', () => {
    const toUpdate = importedNode('obj-update', { label: 'Stale' });
    const toPreserve = importedNode('obj-preserve', { label: 'Mine now', locallyEdited: true });
    const orphaned = importedNode('obj-orphaned', { label: 'No longer in the package' });
    const hand = handCreatedNode('hand-1');

    const pkg = minimalPackage({
      objectives: [
        { id: 'obj-update', statement: 'Fresh text', priority: 'high', justification: { facts: [], assumptions: [] } },
        { id: 'obj-preserve', statement: 'This would overwrite if not preserved', priority: 'high', justification: { facts: [], assumptions: [] } },
        { id: 'obj-new', statement: 'Brand new objective', priority: 'medium', justification: { facts: [], assumptions: [] } },
      ],
    });
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-3');

    const result = reconcileImportedGraph([toUpdate, toPreserve, orphaned, hand], [], mappedNodes, mappedEdges);

    expect(result.updatedCount).toBe(1);
    expect(result.preservedCount).toBe(1);
    expect(result.addedCount).toBe(1);
    expect(result.nodes).toHaveLength(5); // update + preserve + orphaned(kept) + hand(untouched) + 1 new
    expect(result.nodes.find((n) => n.id === toUpdate.id).data.label).toBe('Fresh text');
    expect(result.nodes.find((n) => n.id === toPreserve.id).data.label).toBe('Mine now');
    expect(result.nodes.find((n) => n.id === orphaned.id).data.label).toBe('No longer in the package');
    expect(result.nodes.find((n) => n.id === 'hand-1')).toEqual(hand);
  });

  it('never creates a duplicate edge when the same edge already exists from a prior import', () => {
    const existingObj = importedNode('obj-0');
    const existingChannel = { ...importedNode('ch-0'), data: { ...importedNode('ch-0').data, sourceDecisionRef: { exportId: 'export-old', decisionId: 'ch-0', decisionType: 'channel' } } };
    const existingEdge = { id: 'e-old', source: existingObj.id, target: existingChannel.id, type: 'custom', animated: false, data: {} };

    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'X', priority: 'high', justification: { facts: [], assumptions: [] } }],
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', relatedObjectiveIds: ['obj-0'], priority: 'high', justification: { facts: [], assumptions: [] } }],
    });
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-2');

    const result = reconcileImportedGraph([existingObj, existingChannel], [existingEdge], mappedNodes, mappedEdges);
    const matchingEdges = result.edges.filter((e) => e.source === existingObj.id && e.target === existingChannel.id);
    expect(matchingEdges).toHaveLength(1);
  });

  // ===== ADV-004-FIX-2 scenario 4: node collision prevention =====

  // A lone objective's default mapped position - the 'idea' band is the
  // SECOND band top-to-bottom (after 'action:discovery', per
  // ADV-005-FIX-2's Final Graph Layout Correction), at its first (only)
  // lane, so (x: 40, y: 260) is the real, current default slot. These
  // collision tests place a blocker exactly there to force the
  // collision-avoidance path to actually fire.
  const DEFAULT_IDEA_SLOT = { x: 40, y: 260 };

  it('a newly ADDED node is nudged away from an existing (unrelated/orphaned) node occupying its default slot - no overlapping bounding boxes', () => {
    const blocker = importedNode('some-other-decision-not-in-this-package', { label: 'Blocking node' });
    blocker.position = { ...DEFAULT_IDEA_SLOT };

    const pkg = minimalPackage({ objectives: [{ id: 'obj-0', statement: 'New objective', priority: 'high', justification: { facts: [], assumptions: [] } }] });
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    expect(mappedNodes[0].position).toEqual(DEFAULT_IDEA_SLOT); // confirms the test actually exercises a real collision, not a no-op

    const result = reconcileImportedGraph([blocker], [], mappedNodes, mappedEdges);
    const newNode = result.nodes.find((n) => n.data.sourceDecisionRef?.decisionId === 'obj-0');

    expect(newNode.position).not.toEqual(DEFAULT_IDEA_SLOT); // moved away from the blocker
    expect(newNode.position.x).toBe(DEFAULT_IDEA_SLOT.x); // same lane - type grouping/edge-crossing avoidance is preserved
    expect(newNode.position.y).toBeGreaterThan(DEFAULT_IDEA_SLOT.y); // nudged downward, deterministically
    expect(result.nodes.find((n) => n.id === blocker.id).position).toEqual(DEFAULT_IDEA_SLOT); // the existing node itself is never moved
  });

  it('a newly ADDED node is also nudged away from a fully HAND-CREATED node (no sourceDecisionRef at all) occupying its default slot', () => {
    const hand = handCreatedNode('hand-blocker');
    hand.position = { ...DEFAULT_IDEA_SLOT };

    const pkg = minimalPackage({ objectives: [{ id: 'obj-0', statement: 'New objective', priority: 'high', justification: { facts: [], assumptions: [] } }] });
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');

    const result = reconcileImportedGraph([hand], [], mappedNodes, mappedEdges);
    const newNode = result.nodes.find((n) => n.data.sourceDecisionRef?.decisionId === 'obj-0');

    expect(newNode.position).not.toEqual(DEFAULT_IDEA_SLOT);
    expect(result.nodes.find((n) => n.id === 'hand-blocker').position).toEqual(DEFAULT_IDEA_SLOT); // never moved
  });

  it('two newly ADDED nodes landing in the same band never overlap each other either', () => {
    const pkg = minimalPackage({
      objectives: [
        { id: 'obj-0', statement: 'First', priority: 'high', justification: { facts: [], assumptions: [] } },
        { id: 'obj-1', statement: 'Second', priority: 'high', justification: { facts: [], assumptions: [] } },
      ],
    });
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    // Force both onto the exact same default slot to prove the batch-internal collision check works, not just against pre-existing nodes.
    mappedNodes[1].position = { ...mappedNodes[0].position };

    const result = reconcileImportedGraph([], [], mappedNodes, mappedEdges);
    const first = result.nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'obj-0');
    const second = result.nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'obj-1');
    expect(first.position).not.toEqual(second.position);
  });

  it('collision avoidance is fully deterministic - the same existing graph produces the same new position on repeated (separate) calls', () => {
    const blocker = importedNode('unrelated-decision');
    blocker.position = { ...DEFAULT_IDEA_SLOT };
    const pkg = minimalPackage({ objectives: [{ id: 'obj-0', statement: 'X', priority: 'high', justification: { facts: [], assumptions: [] } }] });

    const run = () => {
      const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
      return reconcileImportedGraph([blocker], [], mappedNodes, mappedEdges).nodes.find((n) => n.data.sourceDecisionRef?.decisionId === 'obj-0').position;
    };

    expect(run()).toEqual(run());
  });

  it('a normal import with no pre-existing occupant at all keeps the original clean grid position unchanged (no unnecessary nudging)', () => {
    const pkg = minimalPackage({ objectives: [{ id: 'obj-0', statement: 'X', priority: 'high', justification: { facts: [], assumptions: [] } }] });
    const { nodes: mappedNodes, edges: mappedEdges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const result = reconcileImportedGraph([], [], mappedNodes, mappedEdges);
    expect(result.nodes[0].position).toEqual(DEFAULT_IDEA_SLOT);
  });
});

// ADV-005 - rich per-channel execution content, mapped to the
// semantically correct fields per the owner's explicit correction.
describe('mapStrategyDecisionPackageToGraph - rich channel content (ADV-005)', () => {
  function richChannelPackage(channelOverrides = {}) {
    return minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'Grow qualified signups', priority: 'high', justification: { facts: [], assumptions: [] } }],
      channelDecisions: [
        {
          id: 'ch-0',
          channelId: 'linkedin',
          channelName: 'LinkedIn',
          relatedObjectiveIds: ['obj-0'],
          priority: 'high',
          justification: {
            facts: [{ statement: 'Audience is B2B SaaS teams', sourceType: 'verified_fact', evidence: 'confirmed' }],
            assumptions: [{ statement: 'Founder-voice posts outperform brand posts', basis: 'industry pattern' }],
          },
          targetAudience: 'B2B SaaS founders',
          valueProposition: 'Real-time sentiment tracking for product teams',
          positioningAndMessaging: 'Position as the fast, no-setup alternative',
          recommendedTactics: 'Weekly founder-voice posts with product screenshots',
          implementationSteps: ['Create company page', 'Publish 3 posts/week', 'Engage in 5 threads/week'],
          cadence: '3x/week',
          estimatedTimeframe: { end: '', label: 'First 30 days' },
          requiredResources: { tools: ['LinkedIn Business'], skills: ['Copywriting'] },
          kpis: [{ metric: 'Profile visits', measurementMethod: 'LinkedIn analytics', target: '500/month' }],
          unknowns: ['Budget for sponsored posts not provided'],
          ...channelOverrides,
        },
      ],
    });
  }

  it('maps rich fields to the semantically correct node fields (owner correction #2)', () => {
    const pkg = richChannelPackage();
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const channelNode = nodes.find((n) => n.data.nodeType === 'channel');

    expect(channelNode.data.label).toBe('LinkedIn'); // channelName, never the raw id
    expect(channelNode.data.channelId).toBe('linkedin'); // identity kept separate from the display label
    expect(channelNode.data.context.product).toBe('Real-time sentiment tracking for product teams'); // valueProposition
    expect(channelNode.data.context.audience).toBe('B2B SaaS founders'); // targetAudience
    expect(channelNode.data.actionPlan.todo).toBe('Weekly founder-voice posts with product screenshots'); // recommendedTactics
    expect(channelNode.data.actionPlan.actionItems).toEqual(['Create company page', 'Publish 3 posts/week', 'Engage in 5 threads/week']); // ordered implementationSteps
    expect(channelNode.data.actionPlan.tools).toBe('LinkedIn Business'); // requiredResources.tools
    expect(channelNode.data.actionPlan.kpi).toBe('Profile visits (LinkedIn analytics) → 500/month'); // metric + method + target
    expect(channelNode.data.actionPlan.plannedTimeframe).toEqual({ end: '', label: 'First 30 days' }); // estimatedTimeframe
  });

  it('context.why (strategic rationale) distinguishes facts from assumptions and names unknowns explicitly - never turns an assumption into a verified fact', () => {
    const pkg = richChannelPackage();
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const channelNode = nodes.find((n) => n.data.nodeType === 'channel');

    expect(channelNode.data.context.why).toContain('Audience is B2B SaaS teams');
    expect(channelNode.data.context.why).toContain('Assumption: Founder-voice posts outperform brand posts');
    expect(channelNode.data.context.why).toContain('Supports: Grow qualified signups');
    expect(channelNode.data.context.why).toContain('Unknown: Budget for sponsored posts not provided');
  });

  it('context.expectedResult prefers a concrete KPI target over the more general positioning text', () => {
    const pkg = richChannelPackage();
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const channelNode = nodes.find((n) => n.data.nodeType === 'channel');
    expect(channelNode.data.context.expectedResult).toBe('Profile visits → 500/month');
  });

  it('keeps tactics/execution and strategic rationale logically separated - recommendedTactics never leaks into context.why', () => {
    const pkg = richChannelPackage();
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const channelNode = nodes.find((n) => n.data.nodeType === 'channel');
    expect(channelNode.data.context.why).not.toContain('founder-voice posts with product screenshots');
  });

  it('every new field is omitted (never a fabricated placeholder) for a sparse channel decision - "missing resource information" scenario', () => {
    const pkg = minimalPackage({
      channelDecisions: [{ id: 'ch-0', channelId: 'reddit', channelName: 'Reddit', relatedObjectiveIds: [], priority: 'low', justification: { facts: [], assumptions: [] } }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const channelNode = nodes.find((n) => n.data.nodeType === 'channel');
    expect(channelNode.data.context.product).toBe('');
    expect(channelNode.data.context.audience).toBe('');
    expect(channelNode.data.context.expectedResult).toBe('');
    expect(channelNode.data.actionPlan.todo).toBe('');
    expect(channelNode.data.actionPlan.tools).toBe('');
    expect(channelNode.data.actionPlan.kpi).toBe('');
    expect(channelNode.data.actionPlan.actionItems).toEqual([]);
    expect(channelNode.data.actionPlan.plannedTimeframe).toBe(null);
  });

  it('backward compatibility: a version-1-shaped channel decision (no channelName, no rich fields at all) still maps without crashing, falling back to channelId as the label', () => {
    const pkg = minimalPackage({
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const channelNode = nodes.find((n) => n.data.nodeType === 'channel');
    expect(channelNode.data.label).toBe('linkedin'); // same as pre-ADV-005 behavior
    expect(channelNode.data.channelId).toBe('linkedin');
    expect(channelNode.data.context.why).toBe(''); // no justification, no related objectives, no unknowns - nothing to say
  });

  it('channel-level dependsOnChannelIds resolves to real node ids and creates an edge, same backward-only rule as actions', () => {
    const pkg = minimalPackage({
      channelDecisions: [
        { id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } },
        { id: 'ch-1', channelId: 'reddit', channelName: 'Reddit', relatedObjectiveIds: [], priority: 'medium', justification: { facts: [], assumptions: [] }, dependsOnChannelIds: ['ch-0'] },
      ],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const ch0 = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'ch-0');
    const ch1 = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'ch-1');
    expect(ch1.data.dependencies).toEqual([ch0.id]);
    expect(edges.some((e) => e.source === ch0.id && e.target === ch1.id)).toBe(true);
  });

  it('a channel\'s suggestedExperimentIds creates an edge to the real experiment node, even though experiments are mapped AFTER channels', () => {
    const pkg = minimalPackage({
      hypotheses: [{ id: 'hyp-0', statement: 'H1', relatedObjectiveIds: [], confidence: 'medium', evidence: [] }],
      experiments: [{ id: 'exp-0', title: 'Validate messaging', hypothesisId: 'hyp-0', method: 'A/B', successCriteria: 'CTR +10%', relatedActionIds: [] }],
      channelDecisions: [
        { id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] }, suggestedExperimentIds: ['exp-0'] },
      ],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const channelNode = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'ch-0');
    const expNode = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'exp-0');
    expect(edges.some((e) => e.source === channelNode.id && e.target === expNode.id)).toBe(true);
  });
});

// ADV-005 (axes corrected by ADV-005-FIX-2's Final Graph Layout
// Correction) - Structured Graph Layout: channel-oriented visual
// grouping as PARALLEL VERTICAL BRANCHES (horizontal/x position), no
// overlapping bounding boxes, deterministic, scales to any number of
// channels/activities.
describe('mapStrategyDecisionPackageToGraph - structured graph layout (ADV-005)', () => {
  // Two channels with a DIFFERENT number of actions each - "support
  // graphs with multiple channels and different numbers of actions."
  function multiChannelPackage() {
    return minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'Grow signups', priority: 'high', justification: { facts: [], assumptions: [] } }],
      channelDecisions: [
        { id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: ['obj-0'], priority: 'high', justification: { facts: [], assumptions: [] } },
        { id: 'ch-1', channelId: 'reddit', channelName: 'Reddit', relatedObjectiveIds: ['obj-0'], priority: 'medium', justification: { facts: [], assumptions: [] } },
      ],
      actions: [
        // Channel A (LinkedIn, ch-0) gets 1 action.
        { id: 'act-0', title: 'LinkedIn post', description: 'd', priority: 'high', relatedChannelId: 'ch-0', relatedHypothesisIds: [], dependsOnActionIds: [] },
        // Channel B (Reddit, ch-1) gets 3 actions.
        { id: 'act-1', title: 'Reddit AMA', description: 'd', priority: 'medium', relatedChannelId: 'ch-1', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-2', title: 'Reddit comment outreach', description: 'd', priority: 'medium', relatedChannelId: 'ch-1', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-3', title: 'Reddit subreddit post', description: 'd', priority: 'medium', relatedChannelId: 'ch-1', relatedHypothesisIds: [], dependsOnActionIds: [] },
      ],
    });
  }

  it('groups an action under its own channel\'s vertical branch (x lane), not interleaved with an unrelated channel\'s actions (channel-oriented visual grouping)', () => {
    const pkg = multiChannelPackage();
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byDecisionId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));

    // Every Reddit action sits in a lane closer to the Reddit channel's
    // own lane than to LinkedIn's - the barycenter groups them together
    // rather than scattering them by overall array position. All of
    // them share the SAME band (y) by default (no executionPhase set),
    // so the lane (x) is the only axis that can express this grouping.
    const linkedinX = byDecisionId['ch-0'].position.x;
    const redditX = byDecisionId['ch-1'].position.x;
    const redditActionXs = [byDecisionId['act-1'].position.x, byDecisionId['act-2'].position.x, byDecisionId['act-3'].position.x];
    for (const x of redditActionXs) {
      expect(Math.abs(x - redditX)).toBeLessThanOrEqual(Math.abs(x - linkedinX));
    }
  });

  it('supports a different number of activities per channel without error - a channel with 1 action and one with 3 both lay out cleanly', () => {
    const pkg = multiChannelPackage();
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    expect(nodes).toHaveLength(7); // 1 objective + 2 channels + 4 actions
    expect(nodes.every((n) => Number.isFinite(n.position.x) && Number.isFinite(n.position.y))).toBe(true);
  });

  it('never produces two nodes at the exact same position - no overlapping bounding boxes straight out of the mapper', () => {
    const pkg = multiChannelPackage();
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const positionKeys = nodes.map((n) => `${n.position.x},${n.position.y}`);
    expect(new Set(positionKeys).size).toBe(positionKeys.length); // every node's own (x, y) is unique
  });

  it('is fully deterministic - the same package produces the exact same layout on repeated calls', () => {
    const pkg = multiChannelPackage();
    const run = () => mapStrategyDecisionPackageToGraph(pkg, 'export-1').nodes.map((n) => n.position);
    expect(run()).toEqual(run());
  });

  it('an action with no channel or hypothesis link at all still lays out (no crash) and trails after properly-anchored actions in the same band, never interleaved among them', () => {
    const pkg = minimalPackage({
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } }],
      actions: [
        { id: 'act-0', title: 'Linked action', description: 'd', priority: 'high', relatedChannelId: 'ch-0', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-1', title: 'Orphan action', description: 'd', priority: 'medium', relatedHypothesisIds: [], dependsOnActionIds: [] },
      ],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byDecisionId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    // Both default to the 'execution' phase, so both land in the SAME
    // band (same y) - the trailing/anchored distinction now shows up as
    // a later lane (x), not a later row.
    expect(byDecisionId['act-0'].position.y).toBe(byDecisionId['act-1'].position.y);
    expect(byDecisionId['act-1'].position.x).toBeGreaterThan(byDecisionId['act-0'].position.x);
  });

  it('a test node is grouped near its hypothesis AND its related action\'s lane when both exist', () => {
    const pkg = minimalPackage({
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } }],
      hypotheses: [{ id: 'hyp-0', statement: 'H1', relatedObjectiveIds: [], confidence: 'medium', evidence: [] }],
      actions: [{ id: 'act-0', title: 'A1', description: 'd', priority: 'high', relatedChannelId: 'ch-0', relatedHypothesisIds: ['hyp-0'], dependsOnActionIds: [] }],
      experiments: [{ id: 'exp-0', title: 'E1', hypothesisId: 'hyp-0', method: 'm', successCriteria: 's', relatedActionIds: ['act-0'] }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byDecisionId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    // With only one of each type in this fixture, the test node's lane
    // should land on or very near its single hypothesis/action anchor -
    // the validation row, now a vertical step BELOW execution, keeps the
    // SAME horizontal lane as the channel branch it belongs to.
    expect(Math.abs(byDecisionId['exp-0'].position.x - byDecisionId['act-0'].position.x)).toBeLessThanOrEqual(320);
    expect(byDecisionId['exp-0'].position.y).toBeGreaterThan(byDecisionId['act-0'].position.y);
  });
});

// ADV-005-FIX-2 - Execution-First Strategy Graph: executionPhase on
// actions (all six phases, never restricted to prep/execution), and the
// new deliverable/completion-criteria fields.
describe('mapStrategyDecisionPackageToGraph - execution phases (ADV-005-FIX-2)', () => {
  const phases = ['discovery', 'strategy', 'preparation', 'execution', 'validation', 'optimization'];

  it.each(phases)('carries an explicit executionPhase (%s) straight through onto the action node', (phase) => {
    const pkg = minimalPackage({
      actions: [{ id: 'act-0', title: 'A', description: 'd', priority: 'high', executionPhase: phase, relatedHypothesisIds: [], dependsOnActionIds: [] }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const actionNode = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'act-0');
    expect(actionNode.data.executionPhase).toBe(phase);
  });

  it('defaults executionPhase to "execution" when the field is missing entirely (historical v1/v2 package)', () => {
    const pkg = minimalPackage({
      actions: [{ id: 'act-0', title: 'A', description: 'd', priority: 'high', relatedHypothesisIds: [], dependsOnActionIds: [] }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const actionNode = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'act-0');
    expect(actionNode.data.executionPhase).toBe('execution');
  });

  it('defaults executionPhase to "execution" when the field is malformed (not one of the six real values)', () => {
    const pkg = minimalPackage({
      actions: [{ id: 'act-0', title: 'A', description: 'd', priority: 'high', executionPhase: 'not-a-real-phase', relatedHypothesisIds: [], dependsOnActionIds: [] }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const actionNode = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'act-0');
    expect(actionNode.data.executionPhase).toBe('execution');
  });

  it('every non-action node always has executionPhase: null, never inheriting the action convention', () => {
    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'X', priority: 'high', justification: { facts: [], assumptions: [] } }],
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } }],
      hypotheses: [{ id: 'hyp-0', statement: 'H', relatedObjectiveIds: [], confidence: 'medium', evidence: [] }],
      experiments: [{ id: 'exp-0', title: 'E', hypothesisId: 'hyp-0', method: 'm', successCriteria: 's', relatedActionIds: [] }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    expect(nodes.every((n) => n.data.nodeType === 'action' || n.data.executionPhase === null)).toBe(true);
  });

  it('carries completionCriteria into actionPlan.completionCriteria when provided, and leaves it empty when absent', () => {
    const pkg = minimalPackage({
      actions: [
        { id: 'act-0', title: 'A', description: 'd', priority: 'high', completionCriteria: 'All 3 posts published', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-1', title: 'B', description: 'd', priority: 'high', relatedHypothesisIds: [], dependsOnActionIds: [] },
      ],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(byId['act-0'].data.actionPlan.completionCriteria).toBe('All 3 posts published');
    expect(byId['act-1'].data.actionPlan.completionCriteria).toBe('');
  });

  it('carries expectedDeliverable into context.expectedResult when provided', () => {
    const pkg = minimalPackage({
      actions: [{ id: 'act-0', title: 'A', description: 'd', priority: 'high', expectedDeliverable: '3 published posts with screenshots', relatedHypothesisIds: [], dependsOnActionIds: [] }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const actionNode = nodes.find((n) => n.data.sourceDecisionRef.decisionId === 'act-0');
    expect(actionNode.data.context.expectedResult).toBe('3 published posts with screenshots');
  });
});

// ADV-005-FIX-2 (owner correction) - "avoid a redundant objective-to-
// action edge when a meaningful path already exists through the
// channel [or hypothesis]."
describe('mapStrategyDecisionPackageToGraph - redundant objective edge avoidance (ADV-005-FIX-2 owner correction)', () => {
  it('does NOT draw a direct objective-to-action edge when the action already has a channel link', () => {
    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'Grow signups', priority: 'high', justification: { facts: [], assumptions: [] } }],
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: ['obj-0'], priority: 'high', justification: { facts: [], assumptions: [] } }],
      actions: [{ id: 'act-0', title: 'A', description: 'd', priority: 'high', relatedChannelId: 'ch-0', relatedObjectiveId: 'obj-0', relatedHypothesisIds: [], dependsOnActionIds: [] }],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['obj-0'].id && e.target === byId['act-0'].id)).toBe(false);
    expect(byId['act-0'].data.context.why).toBe(''); // no redundant "Supports:" line either
  });

  it('does NOT draw a direct objective-to-action edge when the action already has a hypothesis link', () => {
    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'Grow signups', priority: 'high', justification: { facts: [], assumptions: [] } }],
      hypotheses: [{ id: 'hyp-0', statement: 'H', relatedObjectiveIds: ['obj-0'], confidence: 'medium', evidence: [] }],
      actions: [{ id: 'act-0', title: 'A', description: 'd', priority: 'high', relatedHypothesisIds: ['hyp-0'], relatedObjectiveId: 'obj-0', dependsOnActionIds: [] }],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['obj-0'].id && e.target === byId['act-0'].id)).toBe(false);
  });

  it('DOES draw a direct objective-to-action edge for a genuinely standalone action (no channel, no hypothesis)', () => {
    const pkg = minimalPackage({
      objectives: [{ id: 'obj-0', statement: 'Grow signups', priority: 'high', justification: { facts: [], assumptions: [] } }],
      actions: [{ id: 'act-0', title: 'A', description: 'd', priority: 'high', relatedObjectiveId: 'obj-0', relatedHypothesisIds: [], dependsOnActionIds: [] }],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['obj-0'].id && e.target === byId['act-0'].id)).toBe(true);
    expect(byId['act-0'].data.context.why).toBe('Supports: Grow signups');
  });
});

// ADV-005-FIX-2 - a hypothesis never connects to a channel directly in
// this schema, so an experiment's own relatedChannelId is the only path
// from a validation experiment back to the channel it validates.
describe('mapStrategyDecisionPackageToGraph - experiment relatedChannelId edge (ADV-005-FIX-2)', () => {
  it('creates an edge from the related channel to the experiment/test node when relatedChannelId is provided', () => {
    const pkg = minimalPackage({
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } }],
      hypotheses: [{ id: 'hyp-0', statement: 'H', relatedObjectiveIds: [], confidence: 'medium', evidence: [] }],
      experiments: [{ id: 'exp-0', title: 'E', hypothesisId: 'hyp-0', method: 'm', successCriteria: 's', relatedActionIds: [], relatedChannelId: 'ch-0' }],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['ch-0'].id && e.target === byId['exp-0'].id)).toBe(true);
  });

  it('omits the channel edge entirely when the experiment has no relatedChannelId (never fabricated)', () => {
    const pkg = minimalPackage({
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } }],
      hypotheses: [{ id: 'hyp-0', statement: 'H', relatedObjectiveIds: [], confidence: 'medium', evidence: [] }],
      experiments: [{ id: 'exp-0', title: 'E', hypothesisId: 'hyp-0', method: 'm', successCriteria: 's', relatedActionIds: [] }],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['ch-0'].id && e.target === byId['exp-0'].id)).toBe(false);
  });

  // ADV-005-FIX-2 (Final Graph Layout Correction) - "avoid a redundant
  // CHANNEL -> TEST edge when the same relationship is already
  // sufficiently represented through the actual action dependency path."
  it('omits the direct channel edge when the experiment\'s own relatedActionIds already belong to the SAME channel - the channel -> action -> experiment path already shows it', () => {
    const pkg = minimalPackage({
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } }],
      hypotheses: [{ id: 'hyp-0', statement: 'H', relatedObjectiveIds: [], confidence: 'medium', evidence: [] }],
      actions: [{ id: 'act-0', title: 'A', description: 'd', priority: 'high', relatedChannelId: 'ch-0', relatedHypothesisIds: [], dependsOnActionIds: [] }],
      experiments: [{ id: 'exp-0', title: 'E', hypothesisId: 'hyp-0', method: 'm', successCriteria: 's', relatedActionIds: ['act-0'], relatedChannelId: 'ch-0' }],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['ch-0'].id && e.target === byId['exp-0'].id)).toBe(false); // redundant, omitted
    expect(edges.some((e) => e.source === byId['act-0'].id && e.target === byId['exp-0'].id)).toBe(true); // the real path is still there
  });

  it('KEEPS the direct channel edge when relatedChannelId points at a DIFFERENT channel than any of the experiment\'s own relatedActionIds - a genuinely distinct relationship', () => {
    const pkg = minimalPackage({
      channelDecisions: [
        { id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } },
        { id: 'ch-1', channelId: 'paid_search', channelName: 'Paid Search', relatedObjectiveIds: [], priority: 'medium', justification: { facts: [], assumptions: [] } },
      ],
      hypotheses: [{ id: 'hyp-0', statement: 'H', relatedObjectiveIds: [], confidence: 'medium', evidence: [] }],
      actions: [{ id: 'act-0', title: 'A', description: 'd', priority: 'high', relatedChannelId: 'ch-0', relatedHypothesisIds: [], dependsOnActionIds: [] }],
      // This experiment validates a cross-channel effect on ch-1, even
      // though the action driving it belongs to ch-0 - a real, distinct
      // relationship the dependency path does not already show.
      experiments: [{ id: 'exp-0', title: 'E', hypothesisId: 'hyp-0', method: 'm', successCriteria: 's', relatedActionIds: ['act-0'], relatedChannelId: 'ch-1' }],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['ch-1'].id && e.target === byId['exp-0'].id)).toBe(true); // retained - distinct from the action's own channel
  });
});

// ADV-005-FIX-2 (axes corrected by the Final Graph Layout Correction) -
// phase-aware layout: distinct action BANDS (vertical, top-to-bottom)
// per phase, deterministic, no filler for an empty phase, and backward
// compatible with a v1/v2 action that never had executionPhase at all.
describe('mapStrategyDecisionPackageToGraph - phase-aware layout (ADV-005-FIX-2)', () => {
  it('places actions in different execution phases at different y bands, top to bottom, in phase order', () => {
    const pkg = minimalPackage({
      actions: [
        { id: 'act-discovery', title: 'D', description: 'd', priority: 'high', executionPhase: 'discovery', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-prep', title: 'P', description: 'd', priority: 'high', executionPhase: 'preparation', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-exec', title: 'E', description: 'd', priority: 'high', executionPhase: 'execution', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-valid', title: 'V', description: 'd', priority: 'high', executionPhase: 'validation', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-opt', title: 'O', description: 'd', priority: 'high', executionPhase: 'optimization', relatedHypothesisIds: [], dependsOnActionIds: [] },
      ],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    const ys = ['act-discovery', 'act-prep', 'act-exec', 'act-valid', 'act-opt'].map((id) => byId[id].position.y);
    expect(new Set(ys).size).toBe(5); // five distinct bands
    for (let i = 1; i < ys.length; i += 1) expect(ys[i]).toBeGreaterThan(ys[i - 1]); // top to bottom, in phase order
    // None of these five actions has any predecessor at all, so they
    // all trail, unanchored, into the SAME (first) lane - distinct
    // phases are expressed as distinct bands, never by scattering an
    // unrelated action sideways.
    const xs = ['act-discovery', 'act-prep', 'act-exec', 'act-valid', 'act-opt'].map((id) => byId[id].position.x);
    expect(new Set(xs).size).toBe(1);
  });

  it('folds a "strategy"-phase action into the same band as "execution" (the safe fallback bucket), never a 6th band', () => {
    const pkg = minimalPackage({
      actions: [
        { id: 'act-strategy', title: 'S', description: 'd', priority: 'high', executionPhase: 'strategy', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-exec', title: 'E', description: 'd', priority: 'high', executionPhase: 'execution', relatedHypothesisIds: [], dependsOnActionIds: [] },
      ],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(byId['act-strategy'].position.y).toBe(byId['act-exec'].position.y);
  });

  it('an empty phase (no actions at all in that phase) never produces any placeholder/filler node - only phases with real actions appear', () => {
    const pkg = minimalPackage({
      actions: [{ id: 'act-exec', title: 'E', description: 'd', priority: 'high', executionPhase: 'execution', relatedHypothesisIds: [], dependsOnActionIds: [] }],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    expect(nodes).toHaveLength(1); // no discovery/preparation/validation/optimization filler of any kind
  });

  it('backward compatibility: a v1/v2 action with no executionPhase at all lands in the same band as an explicit "execution" action', () => {
    const pkg = minimalPackage({
      actions: [
        { id: 'act-legacy', title: 'L', description: 'd', priority: 'high', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-exec', title: 'E', description: 'd', priority: 'high', executionPhase: 'execution', relatedHypothesisIds: [], dependsOnActionIds: [] },
      ],
    });
    const { nodes } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(byId['act-legacy'].position.y).toBe(byId['act-exec'].position.y);
  });
});

// ADV-005-FIX-2 (Final Dependency Direction Validation) - a
// relatedChannelId is a STRATEGIC ASSOCIATION, not automatically a
// chronological EXECUTION DEPENDENCY. These tests cover the correction
// ticket's own verification checklist item by item: a discovery action
// associated with a channel never presents that channel as its own
// prerequisite; a discovery action that genuinely gates a later action
// still does so through a real, preserved dependency edge; an explicit
// cross-phase dependency is never discarded; a genuinely contradictory
// phase assignment is flagged (never silently dropped or reversed); and
// a historical v1/v2 package (no executionPhase field at all) keeps
// working exactly as before.
describe('mapStrategyDecisionPackageToGraph - dependency direction validation (ADV-005-FIX-2)', () => {
  it('a discovery action associated with a channel gets an action -> channel edge (the research informs the decision), never a channel -> action edge (which would wrongly present the channel decision as a prerequisite to the research that is supposed to inform it)', () => {
    const pkg = minimalPackage({
      channelDecisions: [{ id: 'ch-0', channelId: 'paid_search', channelName: 'Paid Search', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } }],
      actions: [
        { id: 'act-discovery', title: 'Determine budget ceiling', description: 'd', priority: 'high', executionPhase: 'discovery', relatedChannelId: 'ch-0', relatedHypothesisIds: [], dependsOnActionIds: [] },
      ],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['act-discovery'].id && e.target === byId['ch-0'].id)).toBe(true);
    expect(edges.some((e) => e.source === byId['ch-0'].id && e.target === byId['act-discovery'].id)).toBe(false);
  });

  it('a non-discovery (preparation/execution/validation/optimization) action associated with a channel keeps the ORIGINAL channel -> action direction - the channel decision genuinely is an execution prerequisite there', () => {
    const pkg = minimalPackage({
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } }],
      actions: [
        { id: 'act-prep', title: 'P', description: 'd', priority: 'high', executionPhase: 'preparation', relatedChannelId: 'ch-0', relatedHypothesisIds: [], dependsOnActionIds: [] },
      ],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['ch-0'].id && e.target === byId['act-prep'].id)).toBe(true);
    expect(edges.some((e) => e.source === byId['act-prep'].id && e.target === byId['ch-0'].id)).toBe(false);
  });

  it('a discovery action that genuinely gates a later preparation action still produces a real, preserved dependsOnActionIds edge from discovery to the action it gates', () => {
    const pkg = minimalPackage({
      actions: [
        { id: 'act-discovery', title: 'D', description: 'd', priority: 'high', executionPhase: 'discovery', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-prep', title: 'P', description: 'd', priority: 'high', executionPhase: 'preparation', relatedHypothesisIds: [], dependsOnActionIds: ['act-discovery'] },
      ],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['act-discovery'].id && e.target === byId['act-prep'].id)).toBe(true);
    expect(byId['act-discovery'].position.y).toBeLessThan(byId['act-prep'].position.y);
  });

  it('a cross-phase dependency that is NOT contradictory (a later-phase action depending on an earlier-phase one) is preserved with no phase-order diagnostic at all', () => {
    const pkg = minimalPackage({
      actions: [
        { id: 'act-prep', title: 'P', description: 'd', priority: 'high', executionPhase: 'preparation', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-opt', title: 'O', description: 'd', priority: 'high', executionPhase: 'optimization', relatedHypothesisIds: [], dependsOnActionIds: ['act-prep'] },
      ],
    });
    const { nodes, edges, diagnostics } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    const depEdge = edges.find((e) => e.source === byId['act-prep'].id && e.target === byId['act-opt'].id);
    expect(depEdge).toBeTruthy();
    expect(depEdge.data.phaseOrderConflict).toBeUndefined();
    expect(diagnostics).toEqual([]);
  });

  it('a CONTRADICTORY phase assignment (an earlier-phase action declaring it depends on a later-phase action) still produces the real dependency edge, exactly as declared, and is never silently discarded or reversed - but IS flagged with a deterministic diagnostic and an edge-level phaseOrderConflict marker', () => {
    const pkg = minimalPackage({
      actions: [
        { id: 'act-valid', title: 'V', description: 'd', priority: 'high', executionPhase: 'validation', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-discovery', title: 'D', description: 'd', priority: 'high', executionPhase: 'discovery', relatedHypothesisIds: [], dependsOnActionIds: ['act-valid'] },
      ],
    });
    const { nodes, edges, diagnostics } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    // The real dependency edge is still built EXACTLY as declared:
    // act-valid -> act-discovery, source unchanged, never dropped.
    const depEdge = edges.find((e) => e.source === byId['act-valid'].id && e.target === byId['act-discovery'].id);
    expect(depEdge).toBeTruthy();
    expect(depEdge.data.phaseOrderConflict).toBe(true);
    expect(diagnostics).toEqual([
      { type: 'phase-order-conflict', decisionId: 'act-discovery', decisionPhase: 'discovery', dependsOnDecisionId: 'act-valid', dependsOnPhase: 'validation' },
    ]);
  });

  it('a historical v1/v2 package (actions with no executionPhase field at all) maps cleanly: defaults to "execution" for both sides, keeps the ORIGINAL channel -> action direction, and raises no phase-order diagnostic', () => {
    const pkg = minimalPackage({
      schemaVersion: 1,
      channelDecisions: [{ id: 'ch-0', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } }],
      actions: [
        { id: 'act-legacy-a', title: 'A', description: 'd', priority: 'high', relatedChannelId: 'ch-0', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-legacy-b', title: 'B', description: 'd', priority: 'high', relatedHypothesisIds: [], dependsOnActionIds: ['act-legacy-a'] },
      ],
    });
    const { nodes, edges, diagnostics } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(byId['act-legacy-a'].data.executionPhase).toBe('execution');
    expect(edges.some((e) => e.source === byId['ch-0'].id && e.target === byId['act-legacy-a'].id)).toBe(true);
    expect(edges.some((e) => e.source === byId['act-legacy-a'].id && e.target === byId['act-legacy-b'].id)).toBe(true);
    expect(diagnostics).toEqual([]);
  });

  it('parallel channel branches: each channel\'s own discovery action points only at ITS OWN channel, never at an unrelated parallel channel, and no edge is fabricated or deleted across branches', () => {
    const pkg = minimalPackage({
      channelDecisions: [
        { id: 'ch-linkedin', channelId: 'linkedin', channelName: 'LinkedIn', relatedObjectiveIds: [], priority: 'high', justification: { facts: [], assumptions: [] } },
        { id: 'ch-paid-search', channelId: 'paid_search', channelName: 'Paid Search', relatedObjectiveIds: [], priority: 'medium', justification: { facts: [], assumptions: [] } },
      ],
      actions: [
        { id: 'act-discovery-budget', title: 'Determine budget', description: 'd', priority: 'high', executionPhase: 'discovery', relatedChannelId: 'ch-paid-search', relatedHypothesisIds: [], dependsOnActionIds: [] },
        { id: 'act-prep-linkedin', title: 'LinkedIn prep', description: 'd', priority: 'high', executionPhase: 'preparation', relatedChannelId: 'ch-linkedin', relatedHypothesisIds: [], dependsOnActionIds: [] },
      ],
    });
    const { nodes, edges } = mapStrategyDecisionPackageToGraph(pkg, 'export-1');
    const byId = Object.fromEntries(nodes.map((n) => [n.data.sourceDecisionRef.decisionId, n]));
    expect(edges.some((e) => e.source === byId['act-discovery-budget'].id && e.target === byId['ch-paid-search'].id)).toBe(true);
    expect(edges.some((e) => e.source === byId['act-discovery-budget'].id && e.target === byId['ch-linkedin'].id)).toBe(false);
    expect(edges.some((e) => e.source === byId['ch-linkedin'].id && e.target === byId['act-prep-linkedin'].id)).toBe(true);
    expect(edges.some((e) => e.source === byId['ch-paid-search'].id && e.target === byId['act-prep-linkedin'].id)).toBe(false);
    // Exactly two edges total: one per channel-association, nothing extra.
    expect(edges).toHaveLength(2);
    expect(byId['ch-linkedin'].position.x).not.toBe(byId['ch-paid-search'].position.x);
  });
});
