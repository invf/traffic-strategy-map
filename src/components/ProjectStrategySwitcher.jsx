import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown, Cloud, FolderOpen, Layers, Plus, Pencil, Trash2,
  UploadCloud, Loader2, AlertCircle, ExternalLink, Check,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { useAuth } from '../hooks/useAuth';
import { useTranslation } from '../i18n/useTranslation';
import { getStrategy, createStrategy, updateStrategy, deleteStrategy, findStrategyByProjectId } from '../services/strategies';
import { listAdveserProjects } from '../services/adveserProjects';
import { importLaunchStrategy } from '../services/launchStrategyImportFlow';
import { resolveUniqueCloudName } from '../lib/cloudProjectNaming';
import { classifyStrategyType, groupStrategiesByProject, strategiesForProject } from '../utils/strategyContext';

const LAUNCH_STUDIO_URL = import.meta.env.VITE_LAUNCH_STUDIO_URL || 'https://adveser-launch-studio.onrender.com';

function buildStrategyUrl(strategyId) {
  return `${window.location.origin}${window.location.pathname}?strategy=${encodeURIComponent(strategyId)}`;
}

// ADV-005-FIX-3 - replaces the two previously-independent context
// selectors (ProjectSwitcher inside TopBar.jsx, and the standalone
// AdveserProjectsSelector.jsx) with ONE PROJECT -> STRATEGY hierarchy,
// behind a single trigger button. Root cause this fixes (see the
// ticket's own Phase 1 audit): those two controls read genuinely
// uncorrelated state (activeProjectId/activeProjectSource vs.
// activeAdveserProjectId), so switching one never updated the other,
// producing the reported "three competing context selectors" screenshot.
//
// The hierarchy here is strictly one-way: picking a PROJECT row below
// only scopes which Strategies are listed underneath it (local
// `browsingProjectId` state - never touches the store, never changes the
// active graph). The active graph - and therefore the active-context
// label this component's trigger button shows - changes ONLY when the
// user actually picks a Strategy (or creates a new Local Draft) from
// that scoped list. This is what makes "switching projects must never
// display a graph belonging to another project under the selected
// project label" true: merely browsing a project never touches
// activeProjectId/activeAdveserProjectId at all.
//
// The authoritative "which project does the CURRENT graph belong to" is
// always read from the active strategy's own data (cloudProjects entry's
// projectId, or null for a Local Draft) - never from activeAdveserProjectId
// directly, even though useStore.js now also keeps that field in sync
// (see its own header comment) - this double-checks the invariant at the
// one place the user actually sees it, rather than trusting a field
// whose only job used to be "remember the last browsed project."
export default function ProjectStrategySwitcher() {
  const {
    projects, activeProjectId, activeProjectSource, cloudProjects,
    createProject, switchProject, deleteProject, renameProject,
    isDirty, loadStrategy, setActiveCloudProject, removeCloudProject,
    patchCloudProjectLocal, addCloudProject,
    adveserProjects, activeAdveserProjectId, hydrateAdveserProjects,
  } = useStore();
  const { isAuthenticated } = useAuth();
  const t = useTranslation();

  const [open, setOpen] = useState(false);
  const [browsingProjectId, setBrowsingProjectId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [cloudEditingId, setCloudEditingId] = useState(null);
  const [cloudEditName, setCloudEditName] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [cloudError, setCloudError] = useState(null);
  const [linkedStrategyId, setLinkedStrategyId] = useState(null);
  const [importState, setImportState] = useState({ status: 'idle' });
  const ref = useRef(null);
  // AUTH-004B requirement 8 (preserved from the original ProjectSwitcher)
  // - a synchronous guard against a double-click firing two imports for
  // the same draft before `busyId`'s state update has taken effect.
  const importInFlightRef = useRef(new Set());

  const activeCloud = activeProjectSource === 'cloud' ? cloudProjects.find((p) => p.id === activeProjectId) : null;
  const activeLocal = activeProjectSource === 'local' ? projects.find((p) => p.id === activeProjectId) : null;
  // The graph's own, authoritative project linkage - a Local Draft is
  // always null/Personal; a Cloud Strategy's is its own projectId field
  // (null when genuinely unlinked), never activeAdveserProjectId.
  const activeStrategyProjectId = activeCloud ? (activeCloud.projectId ?? null) : null;
  const activeProjectRecord = activeStrategyProjectId ? adveserProjects.find((p) => p.id === activeStrategyProjectId) : null;
  const activeStrategyType = classifyStrategyType({ activeProjectSource, sourceLaunchAnalysisId: activeCloud?.sourceLaunchAnalysisId ?? null });

  const groups = groupStrategiesByProject(projects, cloudProjects);
  const browsing = strategiesForProject(groups, browsingProjectId);
  const browsingProject = browsingProjectId ? adveserProjects.find((p) => p.id === browsingProjectId) : null;

  useEffect(() => {
    if (!open) return;
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
        setEditingId(null);
        setCloudEditingId(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  // Seed the browsing scope from whatever the active graph actually
  // belongs to the moment the dropdown opens - falling back to
  // activeAdveserProjectId only when there IS no active strategy
  // linkage to go by yet (e.g. arrived via Launch Studio's `?project=`
  // navigation hint before ever picking a strategy - preserves that
  // cross-product convenience without ever treating it as graph
  // ownership).
  useEffect(() => {
    if (!open) return;
    setBrowsingProjectId(activeStrategyProjectId ?? activeAdveserProjectId ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // ADV-003-FIX-4 (preserved) - refresh ADVESER project names right when
  // the menu is opened to look at/pick from them.
  useEffect(() => {
    if (!open) return;
    listAdveserProjects().then((list) => hydrateAdveserProjects(list)).catch(() => {});
  }, [open, hydrateAdveserProjects]);

  // ADV-004-FIX-2 (preserved) - whether a cloud strategy already exists
  // for the project currently being BROWSED (not necessarily the active
  // one) - purely to decide Open/Update vs. Import. Never itself a
  // trigger for anything.
  useEffect(() => {
    setLinkedStrategyId(null);
    setImportState({ status: 'idle' });
    if (!open || !browsingProject) return;
    let cancelled = false;
    findStrategyByProjectId(browsingProject.id)
      .then((existing) => { if (!cancelled) setLinkedStrategyId(existing?.id || null); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open, browsingProject?.id]);

  const confirmLeaveIfDirty = () => {
    if (activeProjectSource === 'cloud' && isDirty()) {
      return window.confirm(t('cloud_switch_unsaved_confirm'));
    }
    return true;
  };

  const closeAll = () => { setOpen(false); setEditingId(null); setCloudEditingId(null); };

  const commitRename = (id) => {
    if (editName.trim()) renameProject(id, editName.trim());
    setEditingId(null);
  };

  const startEdit = (p, e) => { e.stopPropagation(); setEditingId(p.id); setEditName(p.name); };

  const handleSwitchLocal = (id) => {
    if (!confirmLeaveIfDirty()) return;
    switchProject(id);
    closeAll();
  };

  const handleSwitchCloud = async (p) => {
    if (p.id === activeProjectId && activeProjectSource === 'cloud') { closeAll(); return; }
    if (!confirmLeaveIfDirty()) return;
    setCloudError(null);
    setBusyId(p.id);
    try {
      const full = await getStrategy(p.id);
      loadStrategy(full);
      closeAll();
    } catch (e) {
      setCloudError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const startCloudEdit = (p, e) => { e.stopPropagation(); setCloudEditingId(p.id); setCloudEditName(p.name); };

  const commitCloudRename = async (p) => {
    const name = cloudEditName.trim();
    setCloudEditingId(null);
    if (!name || name === p.name) return;
    setCloudError(null);
    try {
      await updateStrategy(p.id, { name });
      patchCloudProjectLocal(p.id, { name });
    } catch (e) {
      setCloudError(e.message);
    }
  };

  const handleDeleteCloud = async (p, e) => {
    e.stopPropagation();
    if (!window.confirm(t('cloud_delete_confirm'))) return;
    setCloudError(null);
    setBusyId(p.id);
    try {
      await deleteStrategy(p.id);
      removeCloudProject(p.id);
    } catch (e2) {
      setCloudError(e2.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleImportLocal = async (draft, e) => {
    e.stopPropagation();
    if (importInFlightRef.current.has(draft.id)) return;
    importInFlightRef.current.add(draft.id);

    const live = useStore.getState();
    const isActiveDraft = activeProjectSource === 'local' && activeProjectId === draft.id;
    const source = isActiveDraft
      ? { nodes: live.nodes, edges: live.edges, productInfo: live.productInfo, aiSuggestions: live.aiSuggestions }
      : { nodes: draft.nodes, edges: draft.edges, productInfo: draft.productInfo, aiSuggestions: draft.aiSuggestions };

    const name = resolveUniqueCloudName(draft.name, cloudProjects, { t });
    if (!name) { importInFlightRef.current.delete(draft.id); return; }

    setCloudError(null);
    setBusyId(`import-${draft.id}`);
    try {
      const created = await createStrategy({ name, ...source });
      addCloudProject(created);
      if (isActiveDraft) setActiveCloudProject(created.id, created.updatedAt);
    } catch (err) {
      setCloudError(err.message);
    } finally {
      setBusyId(null);
      importInFlightRef.current.delete(draft.id);
    }
  };

  const handleOpenStrategy = () => {
    if (!linkedStrategyId) return;
    const url = buildStrategyUrl(linkedStrategyId);
    const newTab = window.open(url, '_blank');
    setImportState(newTab ? { status: 'idle' } : { status: 'popup-blocked', openedUrl: url });
  };

  const runImportOrUpdate = async () => {
    if (!browsingProject) return;
    const newTab = window.open('', '_blank');
    setImportState({ status: 'loading' });
    try {
      const result = await importLaunchStrategy(browsingProject.id, browsingProject.name);
      if (result.status === 'no-export') {
        if (newTab && !newTab.closed) newTab.close();
        setImportState({ status: 'no-export' });
        return;
      }
      setLinkedStrategyId(result.strategyId);
      const url = buildStrategyUrl(result.strategyId);
      if (newTab && !newTab.closed) {
        newTab.location.href = url;
        setImportState({ ...result, status: 'done' });
      } else {
        setImportState({ ...result, status: 'done', openedUrl: url });
      }
    } catch (err) {
      if (newTab && !newTab.closed) newTab.close();
      setImportState({ status: err?.status === 404 ? 'unavailable' : 'error' });
    }
  };

  const triggerLabel = activeLocal?.name || activeCloud?.name || t('project_switcher_empty_label');
  const triggerProjectLabel = activeProjectRecord?.name || t('project_personal_label');

  const typeBadgeKey = activeStrategyType === 'launch_studio_import'
    ? 'strategy_type_launch_studio_import'
    : activeStrategyType === 'manual'
      ? 'strategy_type_manual'
      : 'cloud_local_draft_badge';

  return (
    <div className="relative flex-shrink-0" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[12px] font-semibold transition-colors max-w-[320px] ${
          open
            ? 'bg-indigo-600/15 border-indigo-500/40 text-indigo-300'
            : 'bg-white/[0.04] border-white/[0.07] text-slate-100 hover:border-indigo-500/30 hover:text-white'
        }`}
        title={typeBadgeKey ? t(typeBadgeKey) : undefined}
      >
        {activeProjectSource === 'cloud' ? (
          <Cloud size={12} className="text-indigo-400 flex-shrink-0" />
        ) : (
          <FolderOpen size={12} className="text-indigo-400 flex-shrink-0" />
        )}
        <span className="truncate max-w-[110px] text-slate-400 font-medium">{triggerProjectLabel}</span>
        <span className="text-slate-600">/</span>
        <span className="truncate max-w-[130px]">{triggerLabel}</span>
        <ChevronDown size={10} className="text-slate-300 flex-shrink-0 ml-0.5" />
      </button>

      {open && (
        <div className="absolute left-0 top-[calc(100%+6px)] w-80 bg-[#111228] border border-white/10 rounded-xl shadow-2xl z-50 overflow-hidden">
          {cloudError && (
            <div className="flex items-start gap-2 px-3 py-2 bg-red-500/10 border-b border-red-500/20">
              <AlertCircle size={12} className="text-red-400 flex-shrink-0 mt-0.5" />
              <p className="text-[11px] text-red-300 flex-1">{cloudError}</p>
            </div>
          )}

          {/* ── Level 1: Project ───────────────────────────────────────────── */}
          <div className="px-3 py-2 border-b border-white/[0.07]">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{t('adveser_projects_label')}</span>
          </div>
          <div className="max-h-32 overflow-y-auto py-1 border-b border-white/[0.07]">
            <button
              onClick={() => setBrowsingProjectId(null)}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] transition-colors ${
                browsingProjectId === null ? 'bg-indigo-600/20 text-indigo-300 font-semibold' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <FolderOpen size={11} className="flex-shrink-0 opacity-70" />
              <span className="truncate">{t('project_personal_label')}</span>
              {browsingProjectId === null && <Check size={11} className="ml-auto flex-shrink-0" />}
            </button>
            {isAuthenticated && adveserProjects.map((p) => (
              <button
                key={p.id}
                onClick={() => setBrowsingProjectId(p.id)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] transition-colors ${
                  browsingProjectId === p.id ? 'bg-indigo-600/20 text-indigo-300 font-semibold' : 'text-slate-300 hover:bg-white/5'
                }`}
              >
                <Layers size={11} className="flex-shrink-0 opacity-70" />
                <span className="truncate flex-1">{p.name}</span>
                <span className="shrink-0 text-[9px] uppercase tracking-wide text-slate-500">
                  {p.role === 'owner' ? t('adveser_projects_role_owner') : t('adveser_projects_role_collaborator')}
                </span>
                {browsingProjectId === p.id && <Check size={11} className="ml-1 flex-shrink-0" />}
              </button>
            ))}
            {isAuthenticated && adveserProjects.length === 0 && (
              <p className="px-3 py-2 text-[10px] text-slate-500">{t('adveser_projects_empty')}</p>
            )}
          </div>

          {/* ── Level 2: Strategy (scoped to the browsed project) ──────────── */}
          {browsingProjectId === null ? (
            <>
              {isAuthenticated && (
                <>
                  <div className="px-3 py-2 border-b border-white/[0.07] flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{t('cloud_section_cloud')}</span>
                  </div>
                  <div className="max-h-32 overflow-y-auto py-1 border-b border-white/[0.07]">
                    {browsing.cloud.length === 0 ? (
                      <p className="px-3 py-2 text-[11px] text-slate-600">{t('cloud_no_strategies')}</p>
                    ) : (
                      browsing.cloud.map((p) => renderCloudRow(p))
                    )}
                  </div>
                </>
              )}

              <div className="px-3 py-2 border-b border-white/[0.07] flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{t('cloud_section_local')}</span>
                <button
                  onClick={() => { if (confirmLeaveIfDirty()) { createProject(); closeAll(); } }}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold transition-colors"
                >
                  <Plus size={10} />
                  Новий
                </button>
              </div>
              <div className="max-h-48 overflow-y-auto py-1">
                {browsing.local.map((p) => renderLocalRow(p))}
              </div>
            </>
          ) : (
            <>
              <div className="px-3 py-2 border-b border-white/[0.07]">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{t('cloud_section_cloud')}</span>
              </div>
              <div className="max-h-40 overflow-y-auto py-1 border-b border-white/[0.07]">
                {browsing.cloud.length === 0 ? (
                  <p className="px-3 py-2 text-[11px] text-slate-600">{t('cloud_no_strategies')}</p>
                ) : (
                  browsing.cloud.map((p) => renderCloudRow(p))
                )}
              </div>

              {linkedStrategyId ? (
                <>
                  <button
                    type="button"
                    onClick={handleOpenStrategy}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 text-[11px] font-semibold text-amber-300 hover:text-amber-200 border-b border-white/10 transition-colors"
                  >
                    <ExternalLink size={12} />
                    {t('adveser_projects_open_strategy')}
                  </button>
                  <button
                    type="button"
                    onClick={runImportOrUpdate}
                    disabled={importState.status === 'loading'}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 text-[11px] font-semibold text-amber-300 hover:text-amber-200 border-b border-white/10 transition-colors disabled:opacity-50"
                  >
                    <Layers size={12} />
                    {importState.status === 'loading' ? t('adveser_projects_import_strategy_loading') : t('adveser_projects_update_from_launch_studio')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={runImportOrUpdate}
                  disabled={importState.status === 'loading'}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 text-[11px] font-semibold text-amber-300 hover:text-amber-200 border-b border-white/10 transition-colors disabled:opacity-50"
                >
                  <Layers size={12} />
                  {importState.status === 'loading' ? t('adveser_projects_import_strategy_loading') : t('adveser_projects_import_strategy')}
                </button>
              )}

              {importState.status === 'done' && (
                <div className="px-3 py-2 text-[10px] text-emerald-300 border-b border-white/10 space-y-1">
                  <div>
                    {importState.addedCount} {t('adveser_projects_import_added')}, {importState.updatedCount} {t('adveser_projects_import_updated')}
                    {importState.preservedCount > 0 ? `, ${importState.preservedCount} ${t('adveser_projects_import_preserved')}` : ''}
                  </div>
                  {importState.openedUrl && (
                    <a href={importState.openedUrl} target="_blank" rel="noopener noreferrer" className="block text-cyan-300 underline">
                      {t('adveser_projects_popup_blocked_link')}
                    </a>
                  )}
                </div>
              )}
              {importState.status === 'popup-blocked' && (
                <div className="px-3 py-2 text-[10px] text-amber-400 border-b border-white/10 space-y-1">
                  <div>{t('adveser_projects_popup_blocked')}</div>
                  <a href={importState.openedUrl} target="_blank" rel="noopener noreferrer" className="block text-cyan-300 underline">
                    {t('adveser_projects_popup_blocked_link')}
                  </a>
                </div>
              )}
              {importState.status === 'no-export' && (
                <div className="px-3 py-2 text-[10px] text-slate-400 border-b border-white/10">{t('adveser_projects_import_strategy_no_export')}</div>
              )}
              {importState.status === 'error' && (
                <div className="px-3 py-2 text-[10px] text-red-400 border-b border-white/10">{t('adveser_projects_import_strategy_error')}</div>
              )}
              {importState.status === 'unavailable' && (
                <div className="px-3 py-2 text-[10px] text-slate-400 border-b border-white/10">{t('adveser_projects_import_strategy_unavailable')}</div>
              )}

              <a
                href={`${LAUNCH_STUDIO_URL}/?project=${encodeURIComponent(browsingProjectId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-[11px] font-semibold text-amber-300 hover:text-amber-200 transition-colors"
              >
                <ExternalLink size={12} />
                {t('adveser_projects_open_in_launch_studio')}
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );

  // ── Row renderers (closures over the state/handlers above) ───────────────

  function renderCloudRow(p) {
    const isActiveCloud = activeProjectSource === 'cloud' && p.id === activeProjectId;
    return (
      <div
        key={p.id}
        onClick={() => { if (cloudEditingId !== p.id && busyId !== p.id) handleSwitchCloud(p); }}
        className={`group flex items-center gap-2 px-3 py-2 cursor-pointer transition-colors ${
          isActiveCloud ? 'bg-indigo-600/20 text-indigo-300' : 'text-slate-300 hover:bg-white/5'
        }`}
      >
        {busyId === p.id ? (
          <Loader2 size={11} className="animate-spin text-indigo-400 flex-shrink-0" />
        ) : (
          <Cloud size={11} className="text-indigo-400/70 flex-shrink-0" />
        )}
        {cloudEditingId === p.id ? (
          <input
            autoFocus
            value={cloudEditName}
            onChange={(e) => setCloudEditName(e.target.value)}
            onBlur={() => commitCloudRename(p)}
            onKeyDown={(e) => { if (e.key === 'Enter') commitCloudRename(p); if (e.key === 'Escape') setCloudEditingId(null); }}
            onClick={(e) => e.stopPropagation()}
            className="flex-1 bg-white/10 text-white text-[12px] px-2 py-0.5 rounded border border-indigo-500/50 outline-none min-w-0"
          />
        ) : (
          <span className="flex-1 text-[12px] font-medium truncate">{p.name}</span>
        )}
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
          <button onClick={(e) => startCloudEdit(p, e)} className="p-0.5 rounded text-slate-500 hover:text-slate-200 transition-colors" title={t('cloud_rename_btn')}>
            <Pencil size={10} />
          </button>
          <button onClick={(e) => handleDeleteCloud(p, e)} className="p-0.5 rounded text-slate-500 hover:text-red-400 transition-colors" title={t('cloud_delete_btn')}>
            <Trash2 size={10} />
          </button>
        </div>
        {isActiveCloud && cloudEditingId !== p.id && <div className="w-1.5 h-1.5 rounded-full bg-indigo-400 flex-shrink-0" />}
      </div>
    );
  }

  function renderLocalRow(p) {
    const isActiveLocal = activeProjectSource === 'local' && p.id === activeProjectId;
    return (
      <div
        key={p.id}
        onClick={() => { if (editingId !== p.id) handleSwitchLocal(p.id); }}
        className={`group flex items-center gap-2 px-3 py-2 cursor-pointer transition-colors ${
          isActiveLocal ? 'bg-indigo-600/20 text-indigo-300' : 'text-slate-300 hover:bg-white/5'
        }`}
      >
        {editingId === p.id ? (
          <input
            autoFocus
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            onBlur={() => commitRename(p.id)}
            onKeyDown={(e) => { if (e.key === 'Enter') commitRename(p.id); if (e.key === 'Escape') setEditingId(null); }}
            onClick={(e) => e.stopPropagation()}
            className="flex-1 bg-white/10 text-white text-[12px] px-2 py-0.5 rounded border border-indigo-500/50 outline-none min-w-0"
          />
        ) : (
          <span className="flex-1 min-w-0">
            <span className="block text-[12px] font-medium truncate">{p.name}</span>
            {isAuthenticated && (
              <span className="block text-[9px] text-slate-600 uppercase tracking-wide">{t('cloud_local_draft_badge')}</span>
            )}
          </span>
        )}

        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
          {isAuthenticated && (
            <button
              onClick={(e) => handleImportLocal(p, e)}
              disabled={busyId === `import-${p.id}`}
              className="p-0.5 rounded text-slate-500 hover:text-indigo-300 transition-colors disabled:opacity-40"
              title={t('cloud_import_btn')}
            >
              {busyId === `import-${p.id}` ? <Loader2 size={10} className="animate-spin" /> : <UploadCloud size={10} />}
            </button>
          )}
          <button onClick={(e) => startEdit(p, e)} className="p-0.5 rounded text-slate-500 hover:text-slate-200 transition-colors" title="Перейменувати">
            <Pencil size={10} />
          </button>
          {projects.length > 1 && (
            <button
              onClick={(e) => { e.stopPropagation(); deleteProject(p.id); }}
              className="p-0.5 rounded text-slate-500 hover:text-red-400 transition-colors"
              title="Видалити"
            >
              <Trash2 size={10} />
            </button>
          )}
        </div>

        {isActiveLocal && editingId !== p.id && <div className="w-1.5 h-1.5 rounded-full bg-indigo-400 flex-shrink-0" />}
      </div>
    );
  }
}
