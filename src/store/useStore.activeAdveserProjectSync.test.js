// ADV-005-FIX-3 - "eliminate stale visual context caused by
// activeAdveserProjectId not following the loaded strategy." Proves the
// new resolveAdveserProjectIdForStrategy wiring: loadStrategy/
// switchProject/createProject/deleteProject (and the fallbackToLocal
// path shared by clearCloudProjects/removeCloudProject) all keep
// activeAdveserProjectId in sync with whatever graph is ACTUALLY active,
// never a stale previous value. Uses the REAL store, not a mock.
import { describe, it, expect, beforeEach } from 'vitest';
import { useStore } from './useStore';

const LOCAL_DRAFT = { id: 'proj_1', name: 'Draft', nodes: [], edges: [], productInfo: {} };

const RESET_STATE = {
  projects: [LOCAL_DRAFT],
  activeProjectId: LOCAL_DRAFT.id,
  activeProjectSource: 'local',
  cloudProjects: [],
  adveserProjects: [{ id: 'adv-1', name: 'ADVESER One' }, { id: 'adv-2', name: 'ADVESER Two' }],
  activeAdveserProjectId: null,
  activeCloudUpdatedAt: null,
  lastSyncedSnapshot: null,
  nodes: [],
  edges: [],
  productInfo: {},
  aiSuggestions: null,
};

describe('useStore - activeAdveserProjectId follows the active strategy (ADV-005-FIX-3)', () => {
  beforeEach(() => {
    localStorage.clear();
    useStore.setState(RESET_STATE);
  });

  it('loadStrategy sets activeAdveserProjectId from an explicit projectId argument', () => {
    useStore.getState().loadStrategy({
      id: 'cloud-1', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't1', projectId: 'adv-1',
    });
    expect(useStore.getState().activeAdveserProjectId).toBe('adv-1');
  });

  it('loadStrategy falls back to the matching cloudProjects entry\'s own projectId when none is passed explicitly', () => {
    useStore.setState({ cloudProjects: [{ id: 'cloud-1', name: 'Linked', projectId: 'adv-2' }] });
    useStore.getState().loadStrategy({ id: 'cloud-1', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't1' });
    expect(useStore.getState().activeAdveserProjectId).toBe('adv-2');
  });

  it('loadStrategy clears activeAdveserProjectId for an unlinked cloud strategy (Personal / No Project)', () => {
    useStore.setState({ activeAdveserProjectId: 'adv-1' });
    useStore.getState().loadStrategy({ id: 'cloud-unlinked', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't1', projectId: null });
    expect(useStore.getState().activeAdveserProjectId).toBeNull();
  });

  it('loadStrategy is trusted - it does NOT require the projectId to already be a member of adveserProjects (unlike setActiveAdveserProject)', () => {
    useStore.getState().loadStrategy({ id: 'cloud-1', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't1', projectId: 'not-in-adveser-list' });
    expect(useStore.getState().activeAdveserProjectId).toBe('not-in-adveser-list');
  });

  it('switching to a Local Draft clears a previously-set activeAdveserProjectId - the exact "stale visual context" bug', () => {
    useStore.getState().createProject();
    const second = useStore.getState().activeProjectId;
    useStore.getState().loadStrategy({ id: 'cloud-1', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't1', projectId: 'adv-1' });
    expect(useStore.getState().activeAdveserProjectId).toBe('adv-1');

    useStore.getState().switchProject(second);
    expect(useStore.getState().activeProjectSource).toBe('local');
    expect(useStore.getState().activeAdveserProjectId).toBeNull();
  });

  it('createProject (a brand-new Local Draft) always starts Personal / No Project', () => {
    useStore.getState().loadStrategy({ id: 'cloud-1', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't1', projectId: 'adv-1' });
    useStore.getState().createProject();
    expect(useStore.getState().activeProjectSource).toBe('local');
    expect(useStore.getState().activeAdveserProjectId).toBeNull();
  });

  it('deleteProject, when the deleted draft WAS active, clears any lingering activeAdveserProjectId along with the fallback', () => {
    useStore.getState().createProject();
    const toDelete = useStore.getState().activeProjectId;
    // Simulate a stale value that shouldn't survive this transition.
    useStore.setState({ activeAdveserProjectId: 'adv-1' });

    useStore.getState().deleteProject(toDelete);
    expect(useStore.getState().activeProjectSource).toBe('local');
    expect(useStore.getState().activeAdveserProjectId).toBeNull();
  });

  it('removeCloudProject falling back to Local (the active cloud strategy was removed) clears activeAdveserProjectId', () => {
    useStore.getState().hydrateCloudProjects([{ id: 'cloud-1', name: 'Linked', projectId: 'adv-1' }]);
    useStore.getState().loadStrategy({ id: 'cloud-1', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't1', projectId: 'adv-1' });
    expect(useStore.getState().activeAdveserProjectId).toBe('adv-1');

    useStore.getState().removeCloudProject('cloud-1');
    expect(useStore.getState().activeProjectSource).toBe('local');
    expect(useStore.getState().activeAdveserProjectId).toBeNull();
  });

  it('clearCloudProjects (sign-out) falling back to Local also clears activeAdveserProjectId', () => {
    useStore.getState().loadStrategy({ id: 'cloud-1', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't1', projectId: 'adv-1' });
    useStore.getState().clearCloudProjects();
    expect(useStore.getState().activeProjectSource).toBe('local');
    expect(useStore.getState().activeAdveserProjectId).toBeNull();
  });

  it('switching between two DIFFERENT linked cloud strategies updates activeAdveserProjectId each time, never leaving the previous project\'s id behind', () => {
    useStore.getState().loadStrategy({ id: 'cloud-1', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't1', projectId: 'adv-1' });
    expect(useStore.getState().activeAdveserProjectId).toBe('adv-1');

    useStore.getState().loadStrategy({ id: 'cloud-2', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't2', projectId: 'adv-2' });
    expect(useStore.getState().activeAdveserProjectId).toBe('adv-2');
  });
});
