// ADV-005-FIX-3 - classifyStrategyType/groupStrategiesByProject/
// strategiesForProject: pure, deterministic rules the unified
// Project -> Strategy selector relies on. No LLM, no store, no
// component - just the data shaping itself.
import { describe, it, expect } from 'vitest';
import { classifyStrategyType, groupStrategiesByProject, strategiesForProject } from './strategyContext';

describe('classifyStrategyType (ADV-005-FIX-3)', () => {
  it('a Local Draft is always local_draft, regardless of any other field', () => {
    expect(classifyStrategyType({ activeProjectSource: 'local', sourceLaunchAnalysisId: 'export-1' })).toBe('local_draft');
    expect(classifyStrategyType({ activeProjectSource: 'local', sourceLaunchAnalysisId: null })).toBe('local_draft');
  });

  it('a Cloud Strategy with a real sourceLaunchAnalysisId is launch_studio_import', () => {
    expect(classifyStrategyType({ activeProjectSource: 'cloud', sourceLaunchAnalysisId: 'export-1' })).toBe('launch_studio_import');
  });

  it('a Cloud Strategy with no sourceLaunchAnalysisId is manual - never "Historical", regardless of age', () => {
    expect(classifyStrategyType({ activeProjectSource: 'cloud', sourceLaunchAnalysisId: null })).toBe('manual');
    expect(classifyStrategyType({ activeProjectSource: 'cloud', sourceLaunchAnalysisId: undefined })).toBe('manual');
  });
});

describe('groupStrategiesByProject / strategiesForProject (ADV-005-FIX-3)', () => {
  const localDrafts = [{ id: 'proj_1', name: 'Draft One' }, { id: 'proj_2', name: 'Draft Two' }];
  const cloudStrategies = [
    { id: 'cloud-1', name: 'Linked to Alpha', projectId: 'adv-alpha' },
    { id: 'cloud-2', name: 'Also Alpha', projectId: 'adv-alpha' },
    { id: 'cloud-3', name: 'Unlinked', projectId: null },
    { id: 'cloud-4', name: 'Unlinked, field omitted' }, // projectId undefined
  ];

  it('every Local Draft is grouped under Personal / No Project (null), never under any ADVESER project', () => {
    const groups = groupStrategiesByProject(localDrafts, []);
    expect(strategiesForProject(groups, null).local).toEqual(localDrafts);
  });

  it('a Cloud Strategy with a real projectId is grouped under that project only', () => {
    const groups = groupStrategiesByProject([], cloudStrategies);
    const alpha = strategiesForProject(groups, 'adv-alpha');
    expect(alpha.cloud.map((s) => s.id)).toEqual(['cloud-1', 'cloud-2']);
    expect(alpha.local).toEqual([]);
  });

  it('an unlinked Cloud Strategy (projectId null or omitted) is grouped under Personal / No Project alongside Local Drafts', () => {
    const groups = groupStrategiesByProject(localDrafts, cloudStrategies);
    const personal = strategiesForProject(groups, null);
    expect(personal.cloud.map((s) => s.id).sort()).toEqual(['cloud-3', 'cloud-4']);
    expect(personal.local).toEqual(localDrafts);
  });

  it('a real ADVESER project with nothing linked yet still returns the empty shape, never undefined', () => {
    const groups = groupStrategiesByProject(localDrafts, cloudStrategies);
    expect(strategiesForProject(groups, 'adv-with-nothing-linked')).toEqual({ cloud: [], local: [] });
  });

  it('never reassigns or mutates a strategy\'s own projectId - a pure read-side view', () => {
    const groups = groupStrategiesByProject(localDrafts, cloudStrategies);
    void groups;
    expect(cloudStrategies[0].projectId).toBe('adv-alpha');
    expect(cloudStrategies[2].projectId).toBeNull();
  });
});
