import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { applyNodeChanges, applyEdgeChanges, addEdge } from '@xyflow/react';
import { INITIAL_NODES, INITIAL_EDGES, NODE_TYPES_CONFIG } from '../data/mockData';

const uid = () => `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const pid = () => `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

const BLANK_PRODUCT = { name: '', description: '', audience: '', countries: [], budget: '', goal: 'traffic' };

const snapshotActive = (s) => {
  if (!s.activeProjectId) return s.projects;
  return s.projects.map((p) =>
    p.id === s.activeProjectId
      ? { ...p, nodes: s.nodes, edges: s.edges, productInfo: s.productInfo, aiSuggestions: s.aiSuggestions, canvasBg: s.canvasBg, trafficSources: s.trafficSources, customTrafficSources: s.customTrafficSources, hiddenSourceIds: s.hiddenSourceIds }
      : p
  );
};

// AUTH-004 - the canvas fields a cloud project's "is this saved?" check
// (isDirty, below) and a cloud load/save both snapshot/compare. Kept as
// one small helper so the two always agree on exactly what counts.
const canvasSnapshot = (s) => JSON.stringify({ nodes: s.nodes, edges: s.edges, productInfo: s.productInfo, aiSuggestions: s.aiSuggestions });

// AUTH-004 - shared by clearCloudProjects/removeCloudProject: when the
// cloud project that was active disappears (logout, or its own
// deletion), fall back to the first Local Draft (same "first remaining
// entry" convention deleteProject already uses below), or a blank
// canvas if there are none - never leaves activeProjectSource pointing
// at a cloud project that's no longer in cloudProjects.
const fallbackToLocal = (s) => {
  const fallback = s.projects[0] || null;
  return {
    activeProjectSource: 'local',
    activeProjectId: fallback ? fallback.id : null,
    activeCloudUpdatedAt: null,
    lastSyncedSnapshot: null,
    nodes: fallback?.nodes || INITIAL_NODES,
    edges: fallback?.edges || INITIAL_EDGES,
    productInfo: fallback?.productInfo || { ...BLANK_PRODUCT },
    aiSuggestions: fallback?.aiSuggestions || null,
    canvasBg: fallback?.canvasBg || '#070818',
    trafficSources: fallback?.trafficSources || [],
    customTrafficSources: fallback?.customTrafficSources || [],
    hiddenSourceIds: fallback?.hiddenSourceIds || [],
    selectedNodeId: null,
    showSetup: false,
    activeView: 'map',
    // ADV-005-FIX-3: a Local Draft is always "Personal / No Project" -
    // see the ticket's own wording. Clearing this here is what keeps
    // activeAdveserProjectId from ever surviving a fallback-to-local as
    // a stale pointer at whatever cloud project happened to be active
    // right before the fallback (logout/deletion).
    activeAdveserProjectId: null,
  };
};

// ADV-005-FIX-3: the ONE place that resolves "which ADVESER project owns
// THIS graph" from trusted, already-RLS-scoped data the user already
// owns (a cloud strategy row's own project_id, or explicit caller-
// supplied value) - never from a URL param, so this intentionally
// bypasses setActiveAdveserProject's membership guard (that guard exists
// for a DIFFERENT, genuinely untrusted input: a bare id read from a URL,
// see useAdveserProjectsSync.js). Returns null for a Local Draft or an
// unlinked ("Personal / No Project") cloud strategy, exactly what makes
// "activeAdveserProjectId always follows the loaded strategy, never a
// stale previous one" true by construction at every call site below.
const resolveAdveserProjectIdForStrategy = (s, cloudStrategyId, explicitProjectId) => {
  if (!cloudStrategyId) return null;
  if (explicitProjectId !== undefined) return explicitProjectId ?? null;
  return s.cloudProjects.find((p) => p.id === cloudStrategyId)?.projectId ?? null;
};

// ADV-004: dependencies/sourceDecisionRef/locallyEdited and
// actionPlan.actionItems/plannedTimeframe - see mockData.js's nd() for why
// these default to empty/null rather than undefined. A node created here
// (by the user, via the UI) always has sourceDecisionRef: null - exactly
// what makes it permanently exempt from reconcileImportedGraph's
// reconciliation (src/utils/strategyDecisionMapping.js, driven by
// launchStrategyImportFlow.js), full stop.
const makeNodeData = (nodeType) => ({
  label: `New ${NODE_TYPES_CONFIG[nodeType]?.label || 'Node'}`,
  nodeType,
  status: 'todo',
  priority: 'medium',
  color: NODE_TYPES_CONFIG[nodeType]?.color || '#6366f1',
  description: '',
  context: { why: '', product: '', audience: '', expectedResult: '' },
  actionPlan: { todo: '', tools: '', kpi: '', deadline: '', executionStatus: 'pending', actionItems: [], plannedTimeframe: null },
  comments: [],
  dependencies: [],
  sourceDecisionRef: null,
  locallyEdited: false,
});

export const useStore = create(
  persist(
    (set, get) => ({
      // ── Projects ───────────────────────────────────────────────────────────
      projects: [],
      activeProjectId: null,

      initProjects: () => {
        set((s) => {
          if (s.projects.length === 0) {
            const id = pid();
            return {
              projects: [{
                id,
                name: s.productInfo?.name || 'Проект 1',
                nodes: s.nodes,
                edges: s.edges,
                productInfo: s.productInfo,
                aiSuggestions: null,
                canvasBg: s.canvasBg,
                trafficSources: s.trafficSources,
                createdAt: new Date().toISOString(),
              }],
              activeProjectId: id,
            };
          }
          return {};
        });
      },

      createProject: () => {
        set((s) => {
          const saved = snapshotActive(s);
          const id = pid();
          const name = `Проект ${saved.length + 1}`;
          return {
            projects: [...saved, {
              id, name,
              nodes: INITIAL_NODES,
              edges: INITIAL_EDGES,
              productInfo: { ...BLANK_PRODUCT },
              aiSuggestions: null,
              canvasBg: '#070818',
              trafficSources: [],
              customTrafficSources: [],
              hiddenSourceIds: [],
              createdAt: new Date().toISOString(),
            }],
            activeProjectId: id,
            nodes: INITIAL_NODES,
            edges: INITIAL_EDGES,
            productInfo: { ...BLANK_PRODUCT },
            aiSuggestions: null,
            canvasBg: '#070818',
            trafficSources: [],
            customTrafficSources: [],
            hiddenSourceIds: [],
            selectedNodeId: null,
            showSetup: true,
            // ADV-005-FIX-3 correction: a brand-new Local Draft is always
            // Personal/No Project AND always activeProjectSource:'local' -
            // the latter was a pre-existing gap (createProject never set
            // it, so calling this while a Cloud Strategy was active left
            // activeProjectSource stuck at 'cloud' while activeProjectId
            // pointed at the new, non-cloud draft - getActiveProject()
            // would then look it up in the wrong list). Both fields are
            // part of the same "no graph may be displayed under a
            // conflicting project label" invariant this ticket requires.
            activeProjectSource: 'local',
            activeCloudUpdatedAt: null,
            lastSyncedSnapshot: null,
            cloudSaveStatus: 'idle',
            cloudSaveConflict: null,
            activeAdveserProjectId: null,
          };
        });
      },

      switchProject: (id) => {
        set((s) => {
          if (s.activeProjectId === id) return {};
          const saved = snapshotActive(s);
          const target = saved.find((p) => p.id === id);
          if (!target) return {};
          return {
            projects: saved,
            activeProjectId: id,
            nodes: target.nodes || [],
            edges: target.edges || [],
            productInfo: target.productInfo || { ...BLANK_PRODUCT },
            aiSuggestions: target.aiSuggestions || null,
            canvasBg: target.canvasBg || '#070818',
            trafficSources: target.trafficSources || [],
            customTrafficSources: target.customTrafficSources || [],
            hiddenSourceIds: target.hiddenSourceIds || [],
            selectedNodeId: null,
            showSetup: false,
            activeView: 'map',
            // ADV-005-FIX-3 correction: switchProject (like createProject,
            // see its own comment above) never set activeProjectSource -
            // switching to a Local Draft while a Cloud Strategy was
            // active left activeProjectSource stuck at 'cloud' with
            // activeProjectId now a local proj_... id, the same
            // "graph displayed under a conflicting project label" class
            // of bug this ticket requires eliminating. Also means a Local
            // Draft is always Personal/No Project.
            activeProjectSource: 'local',
            activeCloudUpdatedAt: null,
            lastSyncedSnapshot: null,
            cloudSaveStatus: 'idle',
            cloudSaveConflict: null,
            activeAdveserProjectId: null,
          };
        });
      },

      deleteProject: (id) => {
        set((s) => {
          if (s.projects.length <= 1) return {};
          const remaining = s.projects.filter((p) => p.id !== id);
          if (s.activeProjectId !== id) return { projects: remaining };
          const target = remaining[0];
          return {
            projects: remaining,
            activeProjectId: target.id,
            nodes: target.nodes || [],
            edges: target.edges || [],
            productInfo: target.productInfo || { ...BLANK_PRODUCT },
            aiSuggestions: target.aiSuggestions || null,
            canvasBg: target.canvasBg || '#070818',
            trafficSources: target.trafficSources || [],
            customTrafficSources: target.customTrafficSources || [],
            hiddenSourceIds: target.hiddenSourceIds || [],
            selectedNodeId: null,
            // ADV-005-FIX-3 - see switchProject's own comment above;
            // this fallback also lands on a Local Draft.
            activeAdveserProjectId: null,
          };
        });
      },

      renameProject: (id, name) => {
        set((s) => ({ projects: s.projects.map((p) => (p.id === id ? { ...p, name } : p)) }));
      },

      // ── Cloud Projects (AUTH-004) ────────────────────────────────────────────
      // Fully parallel to the Local Draft state/actions above, never
      // mixing with them: `projects`/`activeProjectId` keep meaning
      // "Local Draft" exactly as before this feature. `activeProjectId`
      // doubles as the active CLOUD project's real Postgres UUID only
      // when activeProjectSource === 'cloud' (resolved by
      // getActiveProject, below) - this avoids a second parallel id
      // field while keeping the two id spaces (ad hoc `proj_...` vs
      // real UUIDs) unambiguous by construction (they never overlap).
      //
      // cloudProjects/lastSyncedSnapshot are deliberately NOT in this
      // store's `partialize` below - they stay in-memory only,
      // re-hydrated fresh from the server on every sign-in (see
      // src/hooks/useCloudProjectsSync.js). That's what makes "never
      // display another account's cached private projects" true by
      // construction rather than by remembering to clear a cache.
      //
      // ADV-004-FIX-3 root-cause fix: activeProjectSource/
      // activeCloudUpdatedAt USED to be excluded here too, on the same
      // reasoning - but `nodes`/`edges`/`activeProjectId` were ALREADY
      // persisted (below), so a plain page reload rehydrated
      // `activeProjectId` as a real cloud UUID while `activeProjectSource`
      // reset to its hard-coded 'local' default - a genuine, reproducible
      // inconsistency (getActiveProject() would look the id up in the
      // wrong list) that a reload's own URL-driven loadStrategy() call
      // only self-corrected AFTER its async fetch resolved, not before.
      // Persisting these two closes that window - it introduces no NEW
      // cross-account exposure beyond what nodes/edges/activeProjectId
      // already carry (a genuinely separate, pre-existing characteristic
      // of this store's local-draft-era design, out of this fix's scope).
      cloudProjects: [],
      activeProjectSource: 'local',
      activeCloudUpdatedAt: null,
      lastSyncedSnapshot: null,
      // ADV-004-FIX-3 - Cloud Auto-Save status, purely for the TopBar
      // indicator (Saving/Saved/Unsaved/Error/Conflict - requirement B).
      // In-memory only, like cloudProjects above - a stale "Saved" from a
      // previous session surviving a reload would be actively misleading.
      cloudSaveStatus: 'idle', // idle | saving | saved | unsaved | error | conflict
      // The server's current row on a 409 (see StrategiesModal.jsx's
      // SaveTab, which already established this exact shape/flow) - lets
      // the indicator offer "Reload Latest"/"Overwrite Anyway" without a
      // second fetch.
      cloudSaveConflict: null,

      getActiveProject: () => {
        const s = get();
        if (s.activeProjectSource === 'cloud') {
          return s.cloudProjects.find((p) => p.id === s.activeProjectId) || null;
        }
        return s.projects.find((p) => p.id === s.activeProjectId) || null;
      },

      // Whether the live canvas differs from what was last loaded/saved
      // for the CURRENT cloud project - compared lazily on demand
      // (before a switch/logout/close) rather than tracked on every
      // node/edge mutation, so this needed no changes to the dozens of
      // existing canvas-mutating actions above. Local Drafts have no
      // separate "saved" state to compare against (the canvas IS their
      // storage, same as always), so this is only meaningful while
      // activeProjectSource === 'cloud'.
      isDirty: () => {
        const s = get();
        if (s.activeProjectSource !== 'cloud' || s.lastSyncedSnapshot == null) return false;
        return canvasSnapshot(s) !== s.lastSyncedSnapshot;
      },

      // Wholesale replace, never merge - called once per sign-in and
      // once per account switch (see useCloudProjectsSync.js). A merge
      // here is exactly the bug that would let a previous account's
      // cached project linger after switching accounts.
      hydrateCloudProjects: (list) => set({ cloudProjects: Array.isArray(list) ? list : [] }),

      // Called on sign-out. Never deletes anything server-side - purely
      // clears this tab's own in-memory list and, if a cloud project was
      // the active one, falls back to a Local Draft so no private cloud
      // content keeps rendering (or keeps getting persisted to
      // localStorage) after the session ends.
      clearCloudProjects: () =>
        set((s) => (s.activeProjectSource !== 'cloud' ? { cloudProjects: [] } : { cloudProjects: [], ...fallbackToLocal(s) })),

      // Called after a successful create or update - the id is either a
      // brand-new UUID (create / "Save as New") or the same one being
      // updated in place ("Save"); either way this is the one place
      // that (re)establishes "this cloud project is now the saved,
      // active one," atomically with a fresh dirty-check baseline.
      setActiveCloudProject: (id, updatedAt) =>
        set((s) => ({
          activeProjectId: id,
          activeProjectSource: 'cloud',
          activeCloudUpdatedAt: updatedAt ?? null,
          lastSyncedSnapshot: canvasSnapshot(s),
        })),

      addCloudProject: (project) => set((s) => ({ cloudProjects: [project, ...s.cloudProjects] })),

      // ADV-004-FIX-3 - driven by useCloudAutoSave.js; a plain setter so
      // the hook (not a component) owns the actual save logic/timing.
      setCloudSaveStatus: (status) => set({ cloudSaveStatus: status }),
      setCloudSaveConflict: (row) => set({ cloudSaveConflict: row }),

      patchCloudProjectLocal: (id, patch) =>
        set((s) => ({ cloudProjects: s.cloudProjects.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),

      removeCloudProject: (id) =>
        set((s) => {
          const cloudProjects = s.cloudProjects.filter((p) => p.id !== id);
          if (s.activeProjectId !== id || s.activeProjectSource !== 'cloud') return { cloudProjects };
          return { cloudProjects, ...fallbackToLocal(s) };
        }),

      // ── ADV-003: ADVESER Projects (adveser_core.projects, shared with
      // Launch Studio) ────────────────────────────────────────────────────
      // A separate, parallel slice from cloudProjects/activeProjectSource/
      // activeProjectId above - an ADVESER Project is NOT a cloud
      // strategy - but no longer a fully independent one. Not in
      // `partialize` below, same reasoning as cloudProjects: re-hydrated
      // fresh per sign-in (see src/hooks/useAdveserProjectsSync.js), never
      // cached across accounts.
      //
      // ADV-005-FIX-3: activeAdveserProjectId's AUTHORITATIVE value now
      // always follows the active strategy - set directly (bypassing the
      // guard below) by loadStrategy/switchProject/createProject/
      // deleteProject/fallbackToLocal, from that strategy's own trusted
      // project_id (or null for a Local Draft/unlinked strategy). The
      // active graph's displayed "Project: ..." context
      // (ProjectStrategySwitcher.jsx) is driven from THIS value, never
      // computed any other way - this is what makes "activeAdveserProjectId
      // must never be presented as the owner of a graph when it points to
      // a different project" true by construction, not by convention.
      // The guarded setter below still exists for the one remaining
      // genuinely untrusted input (a bare project id arriving via a
      // `?project=` URL param, see useAdveserProjectsSync.js) and for the
      // selector's own "browse a project without switching the active
      // graph yet" convenience.
      adveserProjects: [],
      activeAdveserProjectId: null,

      hydrateAdveserProjects: (list) => set({ adveserProjects: Array.isArray(list) ? list : [] }),

      clearAdveserProjects: () => set({ adveserProjects: [], activeAdveserProjectId: null }),

      // The only PUBLIC, user/URL-facing way to set activeAdveserProjectId.
      // Deliberately requires the id to already be present in
      // `adveserProjects` (the server-verified, membership-scoped list) -
      // this is what makes "a project UUID in a URL is never treated as
      // authorization" true by construction: a caller reading an incoming
      // URL param must still look it up in adveserProjects first (see
      // useAdveserProjectsSync.js) and this setter silently refuses an id
      // that isn't actually there, rather than trusting whatever string
      // it's handed. (loadStrategy and the Local Draft actions above set
      // this field too, but directly in their own set() call, from a
      // strategy's own already-trusted project_id - see this slice's own
      // header comment.)
      setActiveAdveserProject: (id) =>
        set((s) => (id != null && !s.adveserProjects.some((p) => p.id === id) ? {} : { activeAdveserProjectId: id })),

      // ── React Flow state ───────────────────────────────────────────────────
      nodes: INITIAL_NODES,
      edges: INITIAL_EDGES,

      onNodesChange: (changes) =>
        set((s) => ({ nodes: applyNodeChanges(changes, s.nodes) })),

      onEdgesChange: (changes) =>
        set((s) => ({ edges: applyEdgeChanges(changes, s.edges) })),

      onConnect: (connection) =>
        set((s) => ({
          edges: addEdge(
            {
              ...connection,
              type: 'custom',
              animated: false,
              data: { edgeStyle: 'sequence', pathType: 'smoothstep' },
            },
            s.edges
          ),
        })),

      // ── Edge CRUD ──────────────────────────────────────────────────────────
      updateEdge: (id, patch) =>
        set((s) => ({
          edges: s.edges.map((e) =>
            e.id === id
              ? {
                  ...e,
                  animated: patch.animated !== undefined ? patch.animated : e.animated,
                  data: { ...(e.data || {}), ...patch },
                }
              : e
          ),
        })),

      deleteEdge: (id) =>
        set((s) => ({
          edges: s.edges.filter((e) => e.id !== id),
        })),

      // ── Node CRUD ──────────────────────────────────────────────────────────
      addNode: (nodeType, position, extraData = {}) => {
        const id = uid();
        const base = makeNodeData(nodeType);
        const node = {
          id,
          type: 'custom',
          position,
          data: {
            ...base,
            ...extraData,
            context: { ...base.context, ...(extraData.context || {}) },
            actionPlan: { ...base.actionPlan, ...(extraData.actionPlan || {}) },
          },
        };
        set((s) => ({ nodes: [...s.nodes, node], selectedNodeId: id }));
        return id;
      },

      // ADV-004: any edit to an import-sourced node (one with a real
      // sourceDecisionRef) through the ordinary editing UI marks it
      // locallyEdited - the one flag reconcileImportedGraph's
      // reconciliation (src/utils/strategyDecisionMapping.js) reads to
      // decide "content is still import-owned" vs "never touch this
      // again automatically." A hand-created node (sourceDecisionRef
      // null) is simply never affected by this - locallyEdited stays
      // false/irrelevant for it, since nothing ever reads it without a
      // sourceDecisionRef to match on in the first place.
      updateNodeData: (id, patch) =>
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === id
              ? { ...n, data: { ...n.data, ...patch, locallyEdited: n.data.sourceDecisionRef ? true : n.data.locallyEdited } }
              : n
          ),
        })),

      updateContext: (id, patch) =>
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === id
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    context: { ...n.data.context, ...patch },
                    locallyEdited: n.data.sourceDecisionRef ? true : n.data.locallyEdited,
                  },
                }
              : n
          ),
        })),

      updateActionPlan: (id, patch) =>
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === id
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    actionPlan: { ...n.data.actionPlan, ...patch },
                    locallyEdited: n.data.sourceDecisionRef ? true : n.data.locallyEdited,
                  },
                }
              : n
          ),
        })),

      deleteNode: (id) =>
        set((s) => ({
          nodes: s.nodes.filter((n) => n.id !== id),
          edges: s.edges.filter((e) => e.source !== id && e.target !== id),
          selectedNodeId: s.selectedNodeId === id ? null : s.selectedNodeId,
        })),

      duplicateNode: (id, copySuffix = ' (copy)') => {
        const src = get().nodes.find((n) => n.id === id);
        if (!src) return;
        const newId = uid();
        const node = {
          id: newId,
          type: src.type,
          position: { x: src.position.x + 40, y: src.position.y + 40 },
          data: {
            ...JSON.parse(JSON.stringify(src.data)),
            label: src.data.label + copySuffix,
            comments: [],
          },
        };
        set((s) => ({ nodes: [...s.nodes, node], selectedNodeId: newId }));
      },

      // ── Comments ───────────────────────────────────────────────────────────
      addComment: (nodeId, text) =>
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    comments: [
                      ...(n.data.comments || []),
                      { id: uid(), text, createdAt: new Date().toISOString(), author: 'You' },
                    ],
                  },
                }
              : n
          ),
        })),

      deleteComment: (nodeId, commentId) =>
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    comments: (n.data.comments || []).filter((c) => c.id !== commentId),
                  },
                }
              : n
          ),
        })),

      // ── UI state ───────────────────────────────────────────────────────────
      selectedNodeId: null,
      setSelectedNode: (id) => set({ selectedNodeId: id }),

      activeView: 'map',
      setActiveView: (v) => set({ activeView: v }),

      rightTab: 'details',
      setRightTab: (t) => set({ rightTab: t }),

      showSetup: true,
      setShowSetup: (v) => set({ showSetup: v }),

      showStrategies: false,
      setShowStrategies: (v) => set({ showStrategies: v }),

      // ── Canvas background ──────────────────────────────────────────────────
      canvasBg: '#070818',
      setCanvasBg: (bg) => set({ canvasBg: bg }),

      // ── Product info ───────────────────────────────────────────────────────
      productInfo: { name: '', description: '', audience: '', countries: [], budget: '', goal: 'traffic' },
      setProductInfo: (patch) =>
        set((s) => ({ productInfo: { ...s.productInfo, ...patch } })),

      // ── Traffic Research ───────────────────────────────────────────────────
      trafficSources: [],
      setTrafficSources: (sources) => set({ trafficSources: sources }),
      trafficQuery: '',
      setTrafficQuery: (q) => set({ trafficQuery: q }),
      trafficFilter: 'all',
      setTrafficFilter: (f) => set({ trafficFilter: f }),

      customTrafficSources: [],
      addCustomSource: (source) =>
        set((s) => ({ customTrafficSources: [...s.customTrafficSources, { ...source, id: `custom_${Date.now()}`, custom: true }] })),
      deleteCustomSource: (id) =>
        set((s) => ({ customTrafficSources: s.customTrafficSources.filter((src) => src.id !== id) })),

      hiddenSourceIds: [],
      hideSource: (id) =>
        set((s) => ({ hiddenSourceIds: s.hiddenSourceIds.includes(id) ? s.hiddenSourceIds : [...s.hiddenSourceIds, id] })),
      restoreAllSources: () => set({ hiddenSourceIds: [] }),

      accountUrls: {},
      setAccountUrl: (id, url) =>
        set((s) => ({ accountUrls: { ...s.accountUrls, [id]: url } })),

      // ── Language ───────────────────────────────────────────────────────────
      language: 'en',
      setLanguage: (lang) => set({ language: lang }),

      // ── AI ─────────────────────────────────────────────────────────────────
      aiSuggestions: null,
      setAiSuggestions: (s) => set({ aiSuggestions: s }),
      isGenerating: false,
      setIsGenerating: (v) => set({ isGenerating: v }),

      // ── Agent (not persisted) ──────────────────────────────────────────────
      agentResults: {},   // { [nodeId]: result }
      agentRunningId: null,
      setAgentResult: (nodeId, result) =>
        set((s) => ({ agentResults: { ...s.agentResults, [nodeId]: result } })),
      setAgentRunningId: (id) => set({ agentRunningId: id }),

      // ── Map generation ─────────────────────────────────────────────────────
      generateMap: (productInfo, aiNodes = null, aiEdges = null) =>
        set((s) => {
          const nodes = aiNodes || INITIAL_NODES;
          const edges = aiEdges || INITIAL_EDGES;
          return {
            productInfo,
            nodes,
            edges,
            selectedNodeId: null,
            showSetup: false,
            projects: s.activeProjectId
              ? s.projects.map((p) =>
                  p.id === s.activeProjectId
                    ? { ...p, name: productInfo.name || p.name, nodes, edges, productInfo }
                    : p
                )
              : s.projects,
          };
        }),

      resetMap: () =>
        set({
          nodes: INITIAL_NODES,
          edges: INITIAL_EDGES,
          selectedNodeId: null,
          aiSuggestions: null,
          trafficSources: [],
        }),

      // AUTH-004: extended to accept the cloud strategy's own id/updatedAt
      // and set them ATOMICALLY with the canvas fields, in this one
      // set() call - this is the fix for the ticket's bug #5 ("loading
      // a cloud strategy updates the canvas but not the active project
      // identity"). `id` omitted keeps this a Local Draft load (used
      // nowhere today, but kept harmless rather than assumed unreachable).
      //
      // ADV-004-FIX-3 (Final Async Save Identity Guard) - also resets
      // cloudSaveStatus/cloudSaveConflict unconditionally. Without this,
      // a conflict surfaced while editing strategy A (cloudSaveConflict =
      // A's server row) would keep showing - and remain clickable via
      // "Reload Latest" - after the user switches to strategy B, and
      // resolving it would call loadStrategy(A's row) and corrupt B's
      // canvas with A's content. Every entry point that changes which
      // strategy is active (ProjectSwitcher, StrategiesModal's Load,
      // useOpenStrategyFromUrl, the import flow) goes through this one
      // action, so clearing it here closes that hole everywhere at once.
      //
      // ADV-005-FIX-3: also accepts the strategy's own `projectId` (its
      // real public.strategies.project_id, already camelCased by
      // services/strategies.js) and resolves activeAdveserProjectId from
      // it ATOMICALLY, in this same set() call - see
      // resolveAdveserProjectIdForStrategy's own comment above for why
      // this is trusted and never gated behind adveserProjects
      // membership. This is the single point of truth that makes "the
      // active strategy record determines its associated ADVESER
      // project" (and "opening a direct strategy URL must restore the
      // correct project... context") true for every caller at once,
      // without each one having to remember to do it itself.
      loadStrategy: ({ id, nodes, edges, productInfo, aiSuggestions, updatedAt, projectId }) =>
        set((s) => ({
          nodes: nodes || [],
          edges: edges || [],
          productInfo: productInfo || {},
          aiSuggestions: aiSuggestions || null,
          selectedNodeId: null,
          showSetup: false,
          activeView: 'map',
          activeProjectId: id ?? null,
          activeProjectSource: id ? 'cloud' : 'local',
          activeCloudUpdatedAt: id ? (updatedAt ?? null) : null,
          lastSyncedSnapshot: JSON.stringify({
            nodes: nodes || [],
            edges: edges || [],
            productInfo: productInfo || {},
            aiSuggestions: aiSuggestions || null,
          }),
          cloudSaveStatus: 'idle',
          cloudSaveConflict: null,
          activeAdveserProjectId: resolveAdveserProjectIdForStrategy(s, id, projectId),
        })),

    }),
    {
      name: 'tsm-store-v1',
      partialize: (s) => ({
        nodes: s.nodes,
        edges: s.edges,
        productInfo: s.productInfo,
        trafficSources: s.trafficSources,
        customTrafficSources: s.customTrafficSources,
        hiddenSourceIds: s.hiddenSourceIds,
        showSetup: s.showSetup,
        language: s.language,
        canvasBg: s.canvasBg,
        projects: s.projects,
        activeProjectId: s.activeProjectId,
        // ADV-004-FIX-3 - see this slice's own header comment above for
        // why these two join activeProjectId/nodes/edges here now.
        activeProjectSource: s.activeProjectSource,
        activeCloudUpdatedAt: s.activeCloudUpdatedAt,
        accountUrls: s.accountUrls,
      }),
    }
  )
);
