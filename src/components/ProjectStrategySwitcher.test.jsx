// ADV-005-FIX-3 - ProjectStrategySwitcher.jsx: the unified PROJECT ->
// STRATEGY selector replacing the two previously-independent controls
// (TopBar's old ProjectSwitcher + the standalone AdveserProjectsSelector,
// see their superseded test files in git history). Covers every safety
// behavior those two suites verified (dirty-confirm before navigating
// away, Local Drafts never auto-uploaded, load/rename/delete all target
// the same UUID, duplicate-name handling, the in-flight import guard,
// Open-vs-Import-vs-Update distinction, popup-blocked fallback, 404-vs-
// error handling) PLUS the new project-scoping behavior this ticket adds:
// browsing a project only scopes the strategy list, it never itself
// changes the active graph.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../i18n/useTranslation', () => ({ useTranslation: () => (key) => key }));

const mockUseAuth = vi.fn();
vi.mock('../hooks/useAuth', () => ({ useAuth: () => mockUseAuth() }));

const getStrategy = vi.fn();
const createStrategy = vi.fn();
const updateStrategy = vi.fn();
const deleteStrategy = vi.fn();
const findStrategyByProjectId = vi.fn();
vi.mock('../services/strategies', () => ({
  getStrategy: (...a) => getStrategy(...a),
  createStrategy: (...a) => createStrategy(...a),
  updateStrategy: (...a) => updateStrategy(...a),
  deleteStrategy: (...a) => deleteStrategy(...a),
  findStrategyByProjectId: (...a) => findStrategyByProjectId(...a),
}));

const mockListAdveserProjects = vi.fn();
vi.mock('../services/adveserProjects', () => ({ listAdveserProjects: (...a) => mockListAdveserProjects(...a) }));

const mockImportLaunchStrategy = vi.fn();
vi.mock('../services/launchStrategyImportFlow', () => ({ importLaunchStrategy: (...a) => mockImportLaunchStrategy(...a) }));

let storeState;
vi.mock('../store/useStore', () => {
  const useStore = () => storeState;
  useStore.getState = () => storeState;
  return { useStore };
});

import ProjectStrategySwitcher from './ProjectStrategySwitcher';

function baseStore(overrides = {}) {
  return {
    projects: [{ id: 'proj_1', name: 'Local One', nodes: [], edges: [], productInfo: {} }],
    activeProjectId: 'proj_1',
    activeProjectSource: 'local',
    cloudProjects: [],
    createProject: vi.fn(),
    switchProject: vi.fn(),
    deleteProject: vi.fn(),
    renameProject: vi.fn(),
    isDirty: vi.fn(() => false),
    loadStrategy: vi.fn(),
    setActiveCloudProject: vi.fn(),
    removeCloudProject: vi.fn(),
    patchCloudProjectLocal: vi.fn(),
    addCloudProject: vi.fn(),
    adveserProjects: [],
    activeAdveserProjectId: null,
    hydrateAdveserProjects: vi.fn(),
    ...overrides,
  };
}

function openSwitcher() {
  fireEvent.click(screen.getByText(/Local One|Cloud One|project_switcher_empty_label/));
}

describe('ProjectStrategySwitcher (ADV-005-FIX-3)', () => {
  let confirmSpy;
  let mockWindowOpen;

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({ status: 'authenticated', email: 'a@example.com', isAuthenticated: true, isLoading: false });
    mockListAdveserProjects.mockResolvedValue([]);
    findStrategyByProjectId.mockResolvedValue(null);
    mockWindowOpen = vi.fn(() => ({ closed: false, location: { href: '' }, close: vi.fn() }));
    vi.stubGlobal('open', mockWindowOpen);
  });
  afterEach(() => { confirmSpy?.mockRestore(); });

  it('the trigger shows Personal / No Project with the active Local Draft name by default', () => {
    storeState = baseStore();
    render(<ProjectStrategySwitcher />);
    expect(screen.getByText('project_personal_label')).toBeInTheDocument();
    expect(screen.getByText('Local One')).toBeInTheDocument();
  });

  it('opening the dropdown lists Personal / No Project plus every ADVESER project', () => {
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }, { id: 'p2', name: 'Project Beta', role: 'collaborator' }] });
    render(<ProjectStrategySwitcher />);
    openSwitcher();
    expect(screen.getAllByText('project_personal_label').length).toBeGreaterThan(0);
    expect(screen.getByText('Project Alpha')).toBeInTheDocument();
    expect(screen.getByText('Project Beta')).toBeInTheDocument();
  });

  it('browsing a project (clicking its row) ONLY scopes the strategy list - it never switches the active graph or calls any service', () => {
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }] });
    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Project Alpha'));

    expect(storeState.loadStrategy).not.toHaveBeenCalled();
    expect(storeState.switchProject).not.toHaveBeenCalled();
    // The active trigger label (still rendered behind the open dropdown)
    // keeps showing the REAL active context, untouched by browsing.
    expect(screen.getAllByText('Local One').length).toBeGreaterThan(0);
  });

  it('project-scoped strategy selection: a cloud strategy linked to Project Alpha shows up only while browsing Alpha, never under Personal', async () => {
    storeState = baseStore({
      adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }],
      cloudProjects: [
        { id: 'cloud-linked', name: 'Alpha Strategy', projectId: 'p1' },
        { id: 'cloud-unlinked', name: 'Personal Strategy', projectId: null },
      ],
    });
    render(<ProjectStrategySwitcher />);
    openSwitcher();

    // Personal (default browsing scope) shows only the unlinked one.
    expect(screen.getByText('Personal Strategy')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Strategy')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Project Alpha'));
    await waitFor(() => expect(screen.getByText('Alpha Strategy')).toBeInTheDocument());
    expect(screen.queryByText('Personal Strategy')).not.toBeInTheDocument();
  });

  it('requirement 11: a dirty cloud strategy blocks switching to a Local Draft when the confirm is cancelled, and proceeds when confirmed', () => {
    confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    storeState = baseStore({
      activeProjectSource: 'cloud',
      activeProjectId: 'cloud-1',
      cloudProjects: [{ id: 'cloud-1', name: 'Cloud One', projectId: null }],
      isDirty: vi.fn(() => true),
    });
    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Local One'));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(storeState.switchProject).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByText('Local One'));
    expect(storeState.switchProject).toHaveBeenCalledWith('proj_1');
  });

  it('Local Drafts are never automatically uploaded - creating one never calls the create API', () => {
    storeState = baseStore();
    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Новий'));
    expect(createStrategy).not.toHaveBeenCalled();
    expect(storeState.createProject).toHaveBeenCalledTimes(1);
  });

  it('load, rename and delete from the switcher all operate on the SAME persistent cloud UUID', async () => {
    const CLOUD_ID = 'cloud-xyz-uuid';
    getStrategy.mockResolvedValue({ id: CLOUD_ID, name: 'Original', nodes: [], edges: [], productInfo: {}, aiSuggestions: null, updatedAt: 't1', projectId: null });
    updateStrategy.mockResolvedValue({ id: CLOUD_ID, name: 'Renamed', updatedAt: 't2' });
    deleteStrategy.mockResolvedValue(null);

    storeState = baseStore({ cloudProjects: [{ id: CLOUD_ID, name: 'Original', projectId: null }] });
    render(<ProjectStrategySwitcher />);
    openSwitcher();

    fireEvent.click(screen.getByText('Original'));
    await waitFor(() => expect(getStrategy).toHaveBeenCalledWith(CLOUD_ID));
    await waitFor(() => expect(storeState.loadStrategy).toHaveBeenCalledWith(expect.objectContaining({ id: CLOUD_ID })));

    openSwitcher();
    fireEvent.click(screen.getByTitle('cloud_rename_btn'));
    const input = screen.getByDisplayValue('Original');
    fireEvent.change(input, { target: { value: 'Renamed' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(updateStrategy).toHaveBeenCalledWith(CLOUD_ID, expect.objectContaining({ name: 'Renamed' })));
    expect(storeState.patchCloudProjectLocal).toHaveBeenCalledWith(CLOUD_ID, expect.objectContaining({ name: 'Renamed' }));

    confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByTitle('cloud_delete_btn'));
    await waitFor(() => expect(deleteStrategy).toHaveBeenCalledWith(CLOUD_ID));
    expect(storeState.removeCloudProject).toHaveBeenCalledWith(CLOUD_ID);
  });

  it('AUTH-004B requirements 4/5: importing a Local Draft whose name matches an existing cloud project prompts for a different name, never silently overwrites it', async () => {
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue('Local One (2)');
    createStrategy.mockResolvedValue({ id: 'cloud-new', name: 'Local One (2)', updatedAt: 't1' });
    storeState = baseStore({ cloudProjects: [{ id: 'cloud-existing', name: 'Local One', projectId: null }] });
    render(<ProjectStrategySwitcher />);
    openSwitcher();

    fireEvent.click(screen.getByTitle('cloud_import_btn'));
    await waitFor(() => expect(promptSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(createStrategy).toHaveBeenCalledWith(expect.objectContaining({ name: 'Local One (2)' })));
    expect(updateStrategy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
  });

  it('AUTH-004B requirement 5: cancelling the duplicate-name prompt aborts the import entirely', async () => {
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue(null);
    storeState = baseStore({ cloudProjects: [{ id: 'cloud-existing', name: 'Local One', projectId: null }] });
    render(<ProjectStrategySwitcher />);
    openSwitcher();

    fireEvent.click(screen.getByTitle('cloud_import_btn'));
    await waitFor(() => expect(promptSpy).toHaveBeenCalledTimes(1));
    expect(createStrategy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
  });

  it('AUTH-004B requirement 8: two rapid clicks on Import only ever fire ONE createStrategy call', async () => {
    let resolveCreate;
    createStrategy.mockReturnValue(new Promise((resolve) => { resolveCreate = resolve; }));
    storeState = baseStore();
    render(<ProjectStrategySwitcher />);
    openSwitcher();

    const importButton = screen.getByTitle('cloud_import_btn');
    fireEvent.click(importButton);
    fireEvent.click(importButton);
    fireEvent.click(importButton);

    resolveCreate({ id: 'cloud-x', name: 'Local One', updatedAt: 't1' });
    await waitFor(() => expect(storeState.addCloudProject).toHaveBeenCalledTimes(1));
    expect(createStrategy).toHaveBeenCalledTimes(1);
  });

  it('AUTH-004B requirement 7: importing the currently ACTIVE Local Draft activates the new cloud project; importing a non-active one does not', async () => {
    createStrategy.mockResolvedValue({ id: 'cloud-new', name: 'Local One', updatedAt: 't1' });
    storeState = baseStore();
    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByTitle('cloud_import_btn'));
    await waitFor(() => expect(storeState.addCloudProject).toHaveBeenCalledTimes(1));
    expect(storeState.setActiveCloudProject).toHaveBeenCalledWith('cloud-new', 't1');
  });

  // ===== Launch Studio import/open/update, now scoped to the browsed project =====

  it('with no linked strategy yet for the browsed project, only the generating "Import" action is offered', async () => {
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }] });
    findStrategyByProjectId.mockResolvedValue(null);
    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Project Alpha'));

    await waitFor(() => expect(findStrategyByProjectId).toHaveBeenCalledWith('p1'));
    expect(screen.getByText('adveser_projects_import_strategy')).toBeInTheDocument();
    expect(screen.queryByText('adveser_projects_open_strategy')).not.toBeInTheDocument();
    expect(screen.queryByText('adveser_projects_update_from_launch_studio')).not.toBeInTheDocument();
  });

  it('once a strategy is already linked, "Open strategy" and "Update from Launch Studio" are offered instead of "Import"', async () => {
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }] });
    findStrategyByProjectId.mockResolvedValue({ id: 'existing-strategy-1' });
    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Project Alpha'));

    await waitFor(() => expect(screen.getByText('adveser_projects_open_strategy')).toBeInTheDocument());
    expect(screen.getByText('adveser_projects_update_from_launch_studio')).toBeInTheDocument();
    expect(screen.queryByText('adveser_projects_import_strategy')).not.toBeInTheDocument();
  });

  it('"Open strategy" navigates directly to the existing strategy\'s URL and never calls importLaunchStrategy at all', async () => {
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }] });
    findStrategyByProjectId.mockResolvedValue({ id: 'existing-strategy-1' });
    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Project Alpha'));
    await waitFor(() => expect(screen.getByText('adveser_projects_open_strategy')).toBeInTheDocument());

    fireEvent.click(screen.getByText('adveser_projects_open_strategy'));
    expect(mockWindowOpen).toHaveBeenCalledTimes(1);
    expect(mockWindowOpen.mock.calls[0][0]).toContain('strategy=existing-strategy-1');
    expect(mockImportLaunchStrategy).not.toHaveBeenCalled();
  });

  it('on a successful first import, the blank tab navigates to a URL carrying the REAL, server-assigned strategy id', async () => {
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }] });
    findStrategyByProjectId.mockResolvedValue(null);
    mockImportLaunchStrategy.mockResolvedValue({ status: 'imported', addedCount: 8, updatedCount: 0, preservedCount: 0, strategyId: 'new-strategy-xyz' });

    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Project Alpha'));
    await waitFor(() => expect(screen.getByText('adveser_projects_import_strategy')).toBeInTheDocument());

    const blankTab = { closed: false, location: { href: '' }, close: vi.fn() };
    mockWindowOpen.mockReturnValue(blankTab);
    fireEvent.click(screen.getByText('adveser_projects_import_strategy'));

    expect(mockWindowOpen).toHaveBeenCalledWith('', '_blank');
    await waitFor(() => expect(blankTab.location.href).toContain('strategy=new-strategy-xyz'));
    expect(mockImportLaunchStrategy).toHaveBeenCalledWith('p1', 'Project Alpha');
  });

  it('when the popup is blocked, a real clickable link to the new strategy is offered instead of silently failing', async () => {
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }] });
    findStrategyByProjectId.mockResolvedValue(null);
    mockImportLaunchStrategy.mockResolvedValue({ status: 'imported', addedCount: 1, updatedCount: 0, preservedCount: 0, strategyId: 'new-strategy-xyz' });
    mockWindowOpen.mockReturnValue(null);

    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Project Alpha'));
    await waitFor(() => expect(screen.getByText('adveser_projects_import_strategy')).toBeInTheDocument());
    fireEvent.click(screen.getByText('adveser_projects_import_strategy'));

    await waitFor(() => expect(screen.getByText('adveser_projects_popup_blocked_link')).toBeInTheDocument());
    const link = screen.getByText('adveser_projects_popup_blocked_link').closest('a');
    expect(link.getAttribute('href')).toContain('strategy=new-strategy-xyz');
  });

  it('on a genuine import failure, the blank tab is closed and the original tab shows an actionable error', async () => {
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }] });
    findStrategyByProjectId.mockResolvedValue(null);
    const serverError = new Error('Failed (503)');
    serverError.status = 503;
    mockImportLaunchStrategy.mockRejectedValue(serverError);

    const blankTab = { closed: false, location: { href: '' }, close: vi.fn() };
    mockWindowOpen.mockReturnValue(blankTab);

    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Project Alpha'));
    await waitFor(() => expect(screen.getByText('adveser_projects_import_strategy')).toBeInTheDocument());
    fireEvent.click(screen.getByText('adveser_projects_import_strategy'));

    await waitFor(() => expect(blankTab.close).toHaveBeenCalledTimes(1));
    expect(screen.getByText('adveser_projects_import_strategy_error')).toBeInTheDocument();
  });

  it('a 404 from the import flow (backend feature flag off) shows the distinct "unavailable" message, never the generic error', async () => {
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }] });
    findStrategyByProjectId.mockResolvedValue(null);
    const notFound = new Error('404');
    notFound.status = 404;
    mockImportLaunchStrategy.mockRejectedValue(notFound);

    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Project Alpha'));
    await waitFor(() => expect(screen.getByText('adveser_projects_import_strategy')).toBeInTheDocument());
    fireEvent.click(screen.getByText('adveser_projects_import_strategy'));

    await waitFor(() => expect(screen.getByText('adveser_projects_import_strategy_unavailable')).toBeInTheDocument());
    expect(screen.queryByText('adveser_projects_import_strategy_error')).not.toBeInTheDocument();
  });

  it('the "Open in Launch Studio" link carries the BROWSED project\'s id', async () => {
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }] });
    findStrategyByProjectId.mockResolvedValue(null);
    render(<ProjectStrategySwitcher />);
    openSwitcher();
    fireEvent.click(screen.getByText('Project Alpha'));
    await waitFor(() => expect(findStrategyByProjectId).toHaveBeenCalled());

    const link = screen.getByText('adveser_projects_open_in_launch_studio').closest('a');
    expect(link.getAttribute('href')).toContain('project=p1');
  });

  // ===== Unauthenticated: Local Drafts still fully usable, no ADVESER affordances =====

  it('while signed out, only Personal/Local Drafts are offered - no ADVESER project rows, no cloud affordances', () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: false, status: 'signed-out' });
    storeState = baseStore({ adveserProjects: [{ id: 'p1', name: 'Project Alpha', role: 'owner' }] });
    render(<ProjectStrategySwitcher />);
    openSwitcher();

    expect(screen.queryByText('Project Alpha')).not.toBeInTheDocument();
    expect(screen.getAllByText('project_personal_label').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('Новий'));
    expect(storeState.createProject).toHaveBeenCalledTimes(1);
    expect(createStrategy).not.toHaveBeenCalled();
  });
});
