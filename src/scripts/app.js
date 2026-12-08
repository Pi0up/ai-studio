/**
 * Information Architecture Studio — Orchestrateur Principal (Spec v1.3)
 */

import './offline-assets.js';
import { loadMermaid } from './offline-assets.js';
import { parseMermaidFile } from './parser.js';
import { computeHierarchyUrls } from './url-resolver.js';
import { layoutSitemap } from './layout-sitemap.js';
import { layoutUserflow, filterUserflowAst, layoutUseCase, sortJourneysForUc } from './layout-userflow.js';
import { renderSvgCanvas } from './svg-renderer.js';
import { PanZoomEngine } from './pan-zoom.js';
import { NodeInspector } from './inspector.js';
import { HoverCardManager } from './hover-card.js';
import { setupExportMenu, triggerExport } from './export-menu.js';
import { WindowSplitter } from './window-splitter.js';
import { parseMetadata, CURRENT_TEMPLATE_VERSION } from './metadata-parser.js';
import {
  isDesktop,
  openExternalUrl,
  pickProjectFolder,
  readProjectFolder,
  readDroppedPaths,
  getStartupPath,
  setWindowTitle,
  subscribeDesktopEvents,
} from './platform.js';
import { DesktopUpdater } from './updater.js';
import { EditStore } from './edit-store.js';
import { saveDiagramFile } from './fs-writer.js';
import { validateDiagram } from './validate.js';
import { CanvasEditController, canCreateEdge } from './edit-interactions.js';

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
export const APP_LICENSE = typeof __APP_LICENSE__ !== 'undefined' ? __APP_LICENSE__ : 'GPL-3.0';
export const GITHUB_REPO_URL = 'https://github.com/Pi0up/ai-studio';
export const GITHUB_LICENSE_URL = `${GITHUB_REPO_URL}/blob/main/LICENSE`;

export function getReleaseUrl(version = APP_VERSION) {
  return `${GITHUB_REPO_URL}/releases/tag/v${version}`;
}

/**
 * Initialise le pied de barre latérale (liens GitHub, licence, badge version)
 * pour le Web/Standalone et pour l'application Desktop Tauri.
 */
export function initSidebarFooter({
  dom = {},
  body = typeof document !== 'undefined' ? document.body : null,
  isDesktopMode = false,
  version = APP_VERSION,
  license = APP_LICENSE,
  onOpenExternalUrl = openExternalUrl,
  onCheckUpdates = null,
} = {}) {
  const releaseUrl = getReleaseUrl(version);

  if (dom.sidebarGithubLink) {
    dom.sidebarGithubLink.href = GITHUB_REPO_URL;
  }
  if (dom.sidebarLicenseLink) {
    dom.sidebarLicenseLink.href = GITHUB_LICENSE_URL;
    dom.sidebarLicenseLink.textContent = license;
    dom.sidebarLicenseLink.title = `Licence ${license}`;
  }
  if (dom.sidebarAppVersion) {
    dom.sidebarAppVersion.textContent = `v${version}`;
    dom.sidebarAppVersion.href = releaseUrl;
    dom.sidebarAppVersion.title = isDesktopMode
      ? `v${version} — Cliquer pour vérifier les mises à jour`
      : `Version v${version} — Voir la release sur GitHub`;
  }

  if (!isDesktopMode) {
    return;
  }

  body?.classList?.add('is-desktop');

  [dom.sidebarGithubLink, dom.sidebarLicenseLink].forEach((link) => {
    if (!link) return;
    link.addEventListener('click', (e) => {
      e?.preventDefault?.();
      onOpenExternalUrl(link.href);
    });
  });

  if (dom.sidebarAppVersion) {
    dom.sidebarAppVersion.setAttribute?.('role', 'button');
    dom.sidebarAppVersion.classList?.add('clickable');
    dom.sidebarAppVersion.addEventListener('click', (e) => {
      e?.preventDefault?.();
      if (typeof onCheckUpdates === 'function') {
        onCheckUpdates();
      }
    });
  }
}

class IaStudioApp {
  constructor() {
    this.activeDirHandle = null;
    this.activeDesktopDirPath = null;
    this.cachedFileList = null;
    this.currentLayout = null;
    this.currentRenderAst = null;
    this.currentUrlMap = {};
    this.desktopUnsubscribe = null;
    this.updater = null;
    this.editStore = new EditStore();

    this.state = {
      diagrams: [],
      useCases: {},
      useCasesMeta: {},
      collapsedUcs: new Set(),
      activeDiagram: null,
      activeUseCase: null,
      metadata: {},
      sitemapNodes: {},
      sitemapUrls: {},
      metadataHeader: null,
      templateVersion: CURRENT_TEMPLATE_VERSION,
      screenSheets: {},
      globalIndex: {},
      diagnostics: [],
      activeCategory: 'all',
      selectedRole: 'ALL',
      searchQuery: '',
      selectedNodeCode: null,
      selectedEdge: null,
      editMode: false,
      previousFlowRef: null,

      layers: {
        levels: true,
        renvois: true,
        numbers: false,
        avatars: false,
        tags: true,
        coverage: false,
        actions: true,
        attentes: true,
        mermaid: false,
      },
    };

    this.dom = {
      sidebar: document.getElementById('sidebar'),
      sidebarSplitter: document.getElementById('sidebar-splitter'),
      canvasViewport: document.getElementById('canvas-viewport'),
      emptyState: document.getElementById('empty-state'),
      emptyStateText: document.getElementById('empty-state-text'),
      btnWelcomeOpen: document.getElementById('btn-welcome-open'),
      sidebarFooter: document.getElementById('sidebar-footer'),
      sidebarGithubLink: document.getElementById('sidebar-github-link'),
      sidebarLicenseLink: document.getElementById('sidebar-license-link'),
      sidebarAppVersion: document.getElementById('sidebar-app-version'),
      btnTheme: document.getElementById('btn-theme'),
      svgWrapper: document.getElementById('svg-canvas-wrapper'),
      renderTarget: document.getElementById('render-target'),
      diagramList: document.getElementById('diagram-list'),
      activeTitle: document.getElementById('active-title'),
      activeBadge: document.getElementById('active-kind-badge'),
      hoverCard: document.getElementById('hover-card'),
      backBtn: document.getElementById('back-to-flow-btn'),
      inspectorModal: document.getElementById('inspector-modal'),
      inspectorBody: document.getElementById('inspector-body'),
      roleFilter: document.getElementById('role-filter'),
      searchInput: document.getElementById('search-input'),
      fallbackInput: document.getElementById('fallback-input'),
      legendPanel: document.getElementById('legend-panel'),
      legendContent: document.getElementById('legend-content'),
      diagModal: document.getElementById('diag-modal'),
      diagModalContent: document.getElementById('modal-diag-content'),
      diagBadge: document.getElementById('diag-badge'),
      sheetModal: document.getElementById('sheet-modal'),
      sheetModalTitle: document.getElementById('modal-sheet-title'),
      sheetModalContent: document.getElementById('modal-sheet-content'),
      variantContextBar: document.getElementById('variant-context-bar'),
      varParentName: document.getElementById('var-parent-name'),
      varDivergePill: document.getElementById('var-diverge-pill'),
      varRejoinPill: document.getElementById('var-rejoin-pill'),
      btnJumpNominal: document.getElementById('btn-jump-nominal'),
      btnJumpUc: document.getElementById('btn-jump-uc'),
      updateWidget: document.getElementById('update-widget'),
      updateBtn: document.getElementById('btn-update-app'),
      updateBtnLabel: document.getElementById('update-btn-label'),
      updatePopover: document.getElementById('update-popover'),
      updateCloseBtn: document.getElementById('btn-close-update'),
      updateVersionRange: document.getElementById('update-version-range'),
      updateSizeLabel: document.getElementById('update-size-label'),
      updateNotes: document.getElementById('update-notes'),
      updateProgress: document.getElementById('update-progress'),
      updateProgressFill: document.getElementById('update-progress-fill'),
      updateProgressText: document.getElementById('update-progress-text'),
      updateError: document.getElementById('update-error'),
      updateInstallBtn: document.getElementById('btn-install-update'),
      updateOpenUrlBtn: document.getElementById('btn-open-release-url'),
      dirtyIndicator: document.getElementById('dirty-indicator'),
      btnEditMode: document.getElementById('btn-edit-mode'),
      editToolbarGroup: document.getElementById('edit-toolbar-group'),
      btnUndo: document.getElementById('btn-undo'),
      btnRedo: document.getElementById('btn-redo'),
      btnEditMeta: document.getElementById('btn-edit-meta'),
      btnNewDiagram: document.getElementById('btn-new-diagram'),
      btnSaveDiagram: document.getElementById('btn-save-diagram'),
      btnSaveAll: document.getElementById('btn-save-all'),
      confirmModal: document.getElementById('confirm-modal'),
      confirmModalTitle: document.getElementById('confirm-modal-title'),
      confirmModalBody: document.getElementById('confirm-modal-body'),
      confirmModalActions: document.getElementById('confirm-modal-actions'),
      newDiagramModal: document.getElementById('new-diagram-modal'),
      newDiagramForm: document.getElementById('new-diagram-form'),
    };

    this.initTheme();
    initSidebarFooter({
      dom: this.dom,
      isDesktopMode: isDesktop(),
      version: APP_VERSION,
      license: APP_LICENSE,
      onOpenExternalUrl: openExternalUrl,
      onCheckUpdates: () => this.updater?.checkNow({ interactive: true }),
    });
    this.panZoom = new PanZoomEngine(this.dom.canvasViewport, this.dom.svgWrapper);
    if (this.dom.sidebar && this.dom.sidebarSplitter) {
      this.windowSplitter = new WindowSplitter(this.dom.sidebar, this.dom.sidebarSplitter);
    }

    this.inspector = new NodeInspector(this.dom, this.panZoom, {
      onSeeInArbo: (code) => this.resolveSeeInArbo(code),
      onSeeInFlows: (code) => this.resolveSeeInUserflows(code),
      onOpenSheet: (code) => this.openSheet(code),
      onOpenJourney: (pfId) => this.openJourneyById(pfId),
      onUpdateNode: (filename, nodeId, patch) => {
        this.editStore.execute(filename, { type: 'updateNode', nodeId, patch }, `Modifier ${nodeId}`);
      },
      onRenameCode: (filename, nodeId, oldCode, nextCode) => {
        this.renameNodeCodeWithConfirmation(filename, nodeId, oldCode, nextCode);
      },
      onDeleteNode: (filename, nodeId) => {
        this.deleteNodeWithConfirmation(filename, nodeId);
      },
      onAddChild: (filename, parentId) => {
        this.addChildAndFocus(filename, parentId);
      },
      onUpdateEdge: (filename, src, dst, patch) => {
        this.editStore.execute(filename, { type: 'updateEdge', src, dst, patch }, `Modifier lien ${src}>${dst}`);
      },
      onDeleteEdge: (filename, src, dst) => {
        this.editStore.execute(filename, { type: 'removeEdge', src, dst }, `Supprimer lien ${src}>${dst}`);
      },
      onUpdateFileMeta: (filename, patch) => {
        this.editStore.execute(filename, { type: 'updateMeta', patch }, `Métadonnées ${filename}`);
      },
    });

    this.hoverCard = new HoverCardManager(this.dom.hoverCard, {
      onSeeInArbo: (code) => this.resolveSeeInArbo(code),
      onSeeInFlows: (code) => this.resolveSeeInUserflows(code),
      onOpenSheet: (code) => this.openSheet(code),
    });

    this.canvasEditor = new CanvasEditController(this.dom, this.panZoom, {
      getState: () => this.state,
      getAst: () => this.state.activeDiagram,
      getLayout: () => this.currentLayout,
      onAddChild: (nodeId) => {
        const fn = this.state.activeDiagram?.filename;
        if (fn) this.addChildAndFocus(fn, nodeId);
      },
      onDeleteNode: (nodeId) => {
        const fn = this.state.activeDiagram?.filename;
        if (fn) this.deleteNodeWithConfirmation(fn, nodeId);
      },
      onSelectEdge: (src, dst) => {
        const diag = this.state.activeDiagram;
        const edge = diag?.edges?.find((ed) => ed.src === src && ed.dst === dst);
        if (edge) {
          this.state.selectedEdge = { src, dst };
          this.hoverCard.hide();
          this.inspector.showEdge(edge, diag);
        }
      },
      onCreateEdge: (srcId, dstId) => {
        const diag = this.state.activeDiagram;
        if (!diag) return;
        const check = canCreateEdge(diag, srcId, dstId);
        if (!check.allowed) {
          const msg =
            check.reason === 'duplicate_edge'
              ? 'Cette liaison existe déjà.'
              : check.reason === 'self_loop'
              ? 'Impossible de relier un nœud à lui-même.'
              : 'Liaison impossible.';
          this.showToast(msg, 'error');
          return;
        }
        const res = this.editStore.execute(
          diag.filename,
          { type: 'addEdge', edge: { src: srcId, dst: dstId, kind: check.defaultKind } },
          `Relier ${srcId}>${dstId}`
        );
        if (res.ok) {
          this.showToast(`Liaison ${srcId} ➔ ${dstId} ajoutée (${check.defaultKind}).`);
        }
      },
    });

    this.initEventListeners();
    setupExportMenu(
      this.dom,
      () => this.state.activeDiagram || this.state.activeUseCase,
      (msg, type) => this.showToast(msg, type)
    );
    this.editStore.subscribe((evt) => this.handleEditStoreEvent(evt));

    if (isDesktop()) {
      this.initDesktopIntegration();
    }

    // Chargement initial des données
    this.initData();
  }

  initTheme() {
    const saved = localStorage.getItem('ia_theme');
    if (saved) {
      document.body.dataset.theme = saved;
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      document.body.dataset.theme = 'dark';
    } else {
      document.body.dataset.theme = 'light';
    }

    this.applyThemeIcon(document.body.dataset.theme);
    this.dom.btnTheme?.addEventListener('click', () => this.toggleTheme());
  }

  applyThemeIcon(theme) {
    const btn = this.dom.btnTheme || document.getElementById('btn-theme');
    if (!btn) return;
    const isDark = theme === 'dark';
    const icon = btn.querySelector('.material-symbols-outlined');
    if (icon) {
      icon.textContent = isDark ? 'light_mode' : 'dark_mode';
    }
    const label = isDark ? 'Passer en thème clair' : 'Passer en thème sombre';
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }

  toggleTheme() {
    const current = document.body.dataset.theme;
    const next = current === 'dark' ? 'light' : 'dark';
    document.body.dataset.theme = next;
    localStorage.setItem('ia_theme', next);
    this.applyThemeIcon(next);
    if (this.state.activeDiagram || this.state.activeUseCase) this.render({ preserveViewport: true });
  }

  initEventListeners() {
    // Sélection de dossier (File System Access ou Fallback)
    document.getElementById('btn-open-folder')?.addEventListener('click', () => this.triggerFolderPicker());
    this.dom.btnWelcomeOpen?.addEventListener('click', () => this.triggerFolderPicker());

    this.dom.fallbackInput?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files);
      if (files.length > 0) {
        this.cachedFileList = files;
        this.activeDirHandle = null;
        await this.loadFromFileList(files);
      }
    });

    // Bouton Actualiser / Refresh
    document.getElementById('btn-refresh')?.addEventListener('click', async () => {
      if (this.activeDesktopDirPath) {
        const ok = await this.loadFromDesktopPath(this.activeDesktopDirPath);
        if (ok) this.showToast('Dossier actualisé');
      } else if (this.activeDirHandle) {
        await this.loadFromDirectoryHandle(this.activeDirHandle);
      } else if (this.cachedFileList) {
        await this.loadFromFileList(this.cachedFileList);
      } else {
        await this.initData();
      }
    });

    // Délégation unique des clics sur le canevas SVG (Cartes et En-têtes de pistes UC)
    this.dom.renderTarget?.addEventListener('click', (e) => {
      if (
        this.canvasEditor?.consumeSuppressClick() ||
        e.target.closest('.edit-handle') ||
        e.target.closest('.dg-edge-editable')
      ) {
        return;
      }

      const trackHeader = e.target.closest('.uc-track-header-group');
      if (trackHeader) {
        e.stopPropagation();
        const pfId = trackHeader.getAttribute('data-pf-id');
        if (pfId) this.openJourneyById(pfId);
        return;
      }

      const cardEl = e.target.closest('.dg-card');
      if (cardEl && this.currentRenderAst) {
        e.stopPropagation();
        const nid = cardEl.getAttribute('data-id');
        this.hoverCard.hide();
        this.inspector.show(nid, this.currentRenderAst, this.state, this.currentUrlMap);
      }
    });

    // Support du Glisser-Déposer (Drag & Drop Web ; en desktop Tauri onDragDropEvent prend le relais)
    if (!isDesktop()) {
      window.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        document.body.classList.add('drag-active');
      });

      window.addEventListener('dragleave', (e) => {
        if (e.relatedTarget === null || e.clientX === 0 || e.clientY === 0) {
          document.body.classList.remove('drag-active');
        }
      });

      window.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        document.body.classList.remove('drag-active');

        if (e.dataTransfer && e.dataTransfer.items) {
          const items = Array.from(e.dataTransfer.items);
          const item = items[0];
          if (item && item.getAsFileSystemHandle) {
            try {
              const handle = await item.getAsFileSystemHandle();
              if (handle && handle.kind === 'directory') {
                this.activeDirHandle = handle;
                this.cachedFileList = null;
                await this.loadFromDirectoryHandle(handle);
                return;
              }
            } catch (err) {
              console.warn('Erreur drop directory handle:', err);
            }
          }
        }
        if (e.dataTransfer && e.dataTransfer.files) {
          const files = Array.from(e.dataTransfer.files);
          if (files.length > 0) {
            await this.handleDroppedFiles(files);
          }
        }
      });
    }

    // Filtres Catégories
    document.querySelectorAll('.filter-pills .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-pills .pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.state.activeCategory = btn.getAttribute('data-filter');
        this.updateSidebar();
      });
    });

    // Filtre Rôle
    this.dom.roleFilter?.addEventListener('change', () => {
      this.state.selectedRole = this.dom.roleFilter.value;
      if (this.state.activeDiagram || this.state.activeUseCase) this.render({ preserveViewport: true });
    });

    // Recherche
    this.dom.searchInput?.addEventListener('input', (e) => {
      this.state.searchQuery = e.target.value.trim();
      this.updateSidebar();
    });

    // Calques Flottants
    const layersBtn = document.getElementById('btn-layers-float');
    const layersDropdown = document.getElementById('layers-dropdown-float');
    if (layersBtn && layersDropdown) {
      layersBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        layersDropdown.classList.toggle('open');
      });
      window.addEventListener('click', () => layersDropdown.classList.remove('open'));
    }

    const layerMap = [
      ['layer-levels', 'levels'],
      ['layer-renvois', 'renvois'],
      ['layer-numbers', 'numbers'],
      ['layer-avatars', 'avatars'],
      ['layer-tags', 'tags'],
      ['layer-coverage', 'coverage'],
      ['layer-actions', 'actions'],
      ['layer-attentes', 'attentes'],
      ['layer-mermaid', 'mermaid'],
    ];
    layerMap.forEach(([elId, prop]) => {
      document.getElementById(elId)?.addEventListener('change', (e) => {
        this.state.layers[prop] = e.target.checked;
        if (this.state.activeDiagram || this.state.activeUseCase) this.render();
      });
    });

    // Contrôles Flottants Zoom
    document.getElementById('btn-zoom-in')?.addEventListener('click', () => this.panZoom.zoomIn());
    document.getElementById('btn-zoom-out')?.addEventListener('click', () => this.panZoom.zoomOut());
    document.getElementById('btn-zoom-reset')?.addEventListener('click', () => this.panZoom.reset());
    document.getElementById('btn-zoom-fit')?.addEventListener('click', () => {
      if (this.currentLayout?.bounds) {
        this.panZoom.fitToBounds(this.currentLayout.bounds);
      } else {
        const svg = this.dom.svgWrapper.querySelector('svg');
        if (svg) {
          const w = parseFloat(svg.getAttribute('data-width')) || 1200;
          const h = parseFloat(svg.getAttribute('data-height')) || 800;
          this.panZoom.fitToView(w, h);
        }
      }
    });

    // Bouton Légende Flottant
    document.getElementById('btn-legend-float')?.addEventListener('click', () => {
      this.dom.legendPanel.classList.toggle('active');
    });
    document.getElementById('btn-close-legend')?.addEventListener('click', () => {
      this.dom.legendPanel.classList.remove('active');
    });

    // Bouton Diagnostics Flottant
    document.getElementById('btn-diag-float')?.addEventListener('click', () => {
      this.showDiagnosticsModal();
    });
    document.getElementById('btn-close-diag')?.addEventListener('click', () => {
      this.dom.diagModal.classList.remove('active');
    });

    // Bouton Retour au Parcours / Cas d'Usage
    this.dom.backBtn?.addEventListener('click', () => {
      if (this.state.previousFlowRef) {
        const prev = this.state.previousFlowRef;
        if (prev.useCase) {
          this.switchUseCase(prev.useCase);
        } else if (prev.diagram) {
          this.switchDiagram(prev.diagram);
        }
        this.panZoom.scale = prev.scale;
        this.panZoom.panX = prev.panX;
        this.panZoom.panY = prev.panY;
        this.panZoom.applyTransform();
        this.dom.backBtn.style.display = 'none';
        this.state.previousFlowRef = null;
      }
    });

    // Fermeture Inspecteur Modal
    document.getElementById('btn-close-inspector')?.addEventListener('click', () => {
      this.inspector.hide();
    });

    // Fermeture Fiche Écran Modal
    document.getElementById('btn-close-sheet')?.addEventListener('click', () => {
      this.dom.sheetModal.classList.remove('active');
    });

    // Masquer Sidebar
    document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
      this.dom.sidebar.classList.toggle('collapsed');
    });

    // Contrôles d'édition (.mmd)
    this.dom.btnEditMode?.addEventListener('click', () => this.toggleEditMode());
    this.dom.btnUndo?.addEventListener('click', () => {
      const fn = this.state.activeDiagram?.filename;
      if (fn) this.editStore.undo(fn);
    });
    this.dom.btnRedo?.addEventListener('click', () => {
      const fn = this.state.activeDiagram?.filename;
      if (fn) this.editStore.redo(fn);
    });
    this.dom.btnEditMeta?.addEventListener('click', () => this.openFileMetaInspector());
    this.dom.btnNewDiagram?.addEventListener('click', () => this.openNewDiagramModal());
    this.dom.btnSaveDiagram?.addEventListener('click', () => {
      const fn = this.state.activeDiagram?.filename;
      if (fn) this.saveDiagram(fn);
    });
    this.dom.btnSaveAll?.addEventListener('click', () => this.saveAllDirtyDiagrams());

    document.getElementById('btn-close-new-diagram')?.addEventListener('click', () => {
      this.dom.newDiagramModal?.classList.remove('active');
    });
    document.getElementById('btn-cancel-new-diagram')?.addEventListener('click', () => {
      this.dom.newDiagramModal?.classList.remove('active');
    });
    document.getElementById('new-diag-kind')?.addEventListener('change', (e) => {
      const ufFields = document.getElementById('new-diag-uf-fields');
      if (ufFields) ufFields.style.display = e.target.value === 'userflow' ? 'grid' : 'none';
    });
    this.dom.newDiagramForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submitNewDiagramForm();
    });

    // Raccourcis clavier globaux (Ctrl+S, Ctrl+Z, Ctrl+Y, Suppr)
    window.addEventListener('keydown', (e) => {
      const tag = e.target?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
      const fn = this.state.activeDiagram?.filename;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (fn && this.editStore.isDirty(fn)) {
          e.preventDefault();
          this.saveDiagram(fn);
        }
        return;
      }

      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (!fn || !this.state.editMode) return;
        e.preventDefault();
        if (e.shiftKey) this.editStore.redo(fn);
        else this.editStore.undo(fn);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (!fn || !this.state.editMode) return;
        e.preventDefault();
        this.editStore.redo(fn);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && this.state.editMode && fn) {
        if (this.inspector.currentNodeId && this.inspector.currentMode === 'node') {
          e.preventDefault();
          this.deleteNodeWithConfirmation(fn, this.inspector.currentNodeId);
        } else if (this.state.selectedEdge && this.inspector.currentMode === 'edge') {
          e.preventDefault();
          const { src, dst } = this.state.selectedEdge;
          this.editStore.execute(fn, { type: 'removeEdge', src, dst }, `Supprimer lien ${src}>${dst}`);
          this.state.selectedEdge = null;
          this.inspector.hide();
        }
      }
    });

    window.addEventListener('beforeunload', (e) => {
      if (this.editStore.hasAnyDirty()) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  initDesktopIntegration() {
    this.updater = new DesktopUpdater({
      dom: this.dom,
      getCurrentProjectPath: () => this.activeDesktopDirPath,
      showToast: (msg, type) => this.showToast(msg, type),
    });
    this.updater.start();

    subscribeDesktopEvents({
      onMenuAction: (action) => this.handleDesktopMenuAction(action),
      onFileDrop: async (paths) => {
        try {
          const payload = await readDroppedPaths(paths);
          if (payload) {
            this.applyDesktopPayload(payload, { replace: Boolean(payload.dirPath) });
          }
        } catch (err) {
          this.showToast(`Erreur lecture fichiers déposés : ${err?.message || err}`, 'error');
        }
      },
      onOpenPath: async (dirPath) => {
        await this.loadFromDesktopPath(dirPath);
      },
      onUpdateProgress: (progress) => {
        this.updater?.handleProgress(progress);
      },
    }).then((unsub) => {
      this.desktopUnsubscribe = unsub;
    });
  }

  async handleDesktopMenuAction(action) {
    const activeItem = this.state.activeDiagram || this.state.activeUseCase;
    switch (action) {
      case 'open-folder':
        await this.triggerFolderPicker();
        break;
      case 'new-diagram':
        this.openNewDiagramModal();
        break;
      case 'save-diagram': {
        const fn = this.state.activeDiagram?.filename;
        if (fn && this.editStore.isDirty(fn)) {
          await this.saveDiagram(fn);
        }
        break;
      }
      case 'refresh':
        document.getElementById('btn-refresh')?.click();
        break;
      case 'export-svg':
        await triggerExport('svg', this.dom, activeItem, (msg, type) => this.showToast(msg, type));
        break;
      case 'export-png':
        await triggerExport('png', this.dom, activeItem, (msg, type) => this.showToast(msg, type));
        break;
      case 'export-hd':
        await triggerExport('hd', this.dom, activeItem, (msg, type) => this.showToast(msg, type));
        break;
      case 'print':
        await triggerExport('print', this.dom, activeItem);
        break;
      case 'zoom-in':
        this.panZoom.zoomIn();
        break;
      case 'zoom-out':
        this.panZoom.zoomOut();
        break;
      case 'zoom-fit':
        document.getElementById('btn-zoom-fit')?.click();
        break;
      case 'zoom-reset':
        this.panZoom.reset();
        break;
      case 'toggle-theme':
        this.toggleTheme();
        break;
      case 'toggle-sidebar':
        this.dom.sidebar?.classList.toggle('collapsed');
        break;
      case 'check-updates':
        await this.updater?.checkNow({ interactive: true });
        break;
      default:
        break;
    }
  }

  applyDesktopPayload(payload, { replace = true, silent = false } = {}) {
    if (!payload) return false;

    if (replace) {
      this.editStore.clear();
      this.state.diagrams = [];
      this.state.screenSheets = {};
      this.state.metadata = {};
      this.state.useCasesMeta = {};
      this.state.metadataHeader = null;
      this.activeDirHandle = null;
      this.cachedFileList = null;
    }

    let metadataUpdated = false;

    for (const metaFile of payload.metadataFiles || []) {
      try {
        const parsed = parseMetadata(metaFile.content);
        if (replace) {
          this.applyParsedMetadata(parsed);
        } else {
          this.state.metadata = { ...this.state.metadata, ...parsed.entities };
          this.state.useCasesMeta = { ...this.state.useCasesMeta, ...parsed.useCases };
          this.state.metadataHeader = parsed.header;
          this.state.templateVersion = parsed.templateVersion;
          if (parsed.diagnostics?.length > 0) {
            this.state.diagnostics.push(...parsed.diagnostics);
          }
        }
        if (parsed.raw?.diagrams && typeof parsed.raw.diagrams === 'object' && !Array.isArray(parsed.raw.diagrams)) {
          for (const [diagName, diagContent] of Object.entries(parsed.raw.diagrams)) {
            if (typeof diagContent === 'string') {
              const fname = diagName.endsWith('.mmd') ? diagName : `${diagName}.mmd`;
              this.state.diagrams = this.state.diagrams.filter((d) => d.filename !== fname);
              const ast = parseMermaidFile(diagContent, fname);
              this.state.diagrams.push(ast);
              this.editStore.registerDiagram(ast, { lastModified: null });
            }
          }
        }
        metadataUpdated = true;
      } catch (err) {
        if (!silent) {
          this.showToast(`Erreur lecture ${metaFile.filename} : ${err?.message || err}`, 'error');
        }
      }
    }

    for (const diagFile of payload.diagrams || []) {
      try {
        this.state.diagrams = this.state.diagrams.filter((d) => d.filename !== diagFile.filename);
        const ast = parseMermaidFile(diagFile.content, diagFile.filename);
        this.state.diagrams.push(ast);
        this.editStore.registerDiagram(ast, { lastModified: diagFile.lastModified ?? null });
      } catch (err) {
        console.warn('Erreur parsing .mmd:', err);
      }
    }

    for (const sheetFile of payload.screenSheets || []) {
      if (sheetFile.code) {
        this.state.screenSheets[sheetFile.code] = sheetFile.content;
      }
    }

    if (payload.dirPath) {
      this.activeDesktopDirPath = payload.dirPath;
      try {
        localStorage.setItem('ia_last_dir_path', payload.dirPath);
      } catch (_) {}
      const label = payload.dirName || payload.dirPath.split(/[\\/]/).filter(Boolean).pop();
      if (label) {
        setWindowTitle(`Information Architecture Studio — ${label}`);
      }
    }

    if (this.state.diagrams.length > 0) {
      this.onDataReady();
      this.updateEditToolbar();
      return true;
    }

    if (metadataUpdated || this.state.metadataHeader || Object.keys(this.state.metadata).length > 0) {
      this.updateEmptyStateWithMetadata();
      this.updateEditToolbar();
      return true;
    }

    if (!silent) {
      this.showEmptyState();
    }
    this.updateEditToolbar();
    return false;
  }

  async loadFromDesktopPath(dirPath, { silent = false } = {}) {
    if (!dirPath) return false;
    try {
      const payload = await readProjectFolder(dirPath);
      return this.applyDesktopPayload(payload, { replace: true, silent });
    } catch (err) {
      if (!silent) {
        this.showToast(`Impossible d'ouvrir le dossier : ${err?.message || err}`, 'error');
      }
      return false;
    }
  }

  async triggerFolderPicker() {
    if (isDesktop()) {
      try {
        const picked = await pickProjectFolder();
        if (picked?.path) {
          return await this.loadFromDesktopPath(picked.path);
        }
      } catch (err) {
        this.showToast(`Erreur sélection de dossier : ${err?.message || err}`, 'error');
      }
      return false;
    }

    if (window.showDirectoryPicker) {
      try {
        let dirHandle;
        try {
          dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
        } catch (permErr) {
          if (permErr?.name === 'AbortError') throw permErr;
          dirHandle = await window.showDirectoryPicker();
        }
        this.activeDirHandle = dirHandle;
        this.cachedFileList = null;
        await this.loadFromDirectoryHandle(dirHandle);
        return true;
      } catch (err) {
        if (err.name === 'AbortError') return false;
        try {
          this.dom.fallbackInput?.click();
        } catch (e) {}
      }
    } else {
      try {
        this.dom.fallbackInput?.click();
      } catch (e) {}
    }
    return false;
  }

  applyParsedMetadata(parsedMeta) {
    this.state.metadata = parsedMeta.entities || {};
    this.state.useCasesMeta = parsedMeta.useCases || {};
    this.state.metadataHeader = parsedMeta.header;
    this.state.templateVersion = parsedMeta.templateVersion;
    if (parsedMeta.diagnostics?.length > 0) {
      this.state.diagnostics.push(...parsedMeta.diagnostics);
    }
  }

  async initData() {
    this.editStore.clear();
    this.state.diagrams = [];
    this.state.screenSheets = {};
    this.state.metadata = {};
    this.state.useCasesMeta = {};
    this.state.metadataHeader = null;

    if (isDesktop()) {
      try {
        const startupPath = await getStartupPath();
        if (startupPath) {
          const loaded = await this.loadFromDesktopPath(startupPath);
          if (loaded) return;
        }
      } catch (_) {}

      try {
        const lastPath = localStorage.getItem('ia_last_dir_path');
        if (lastPath) {
          const loaded = await this.loadFromDesktopPath(lastPath, { silent: true });
          if (loaded) return;
          localStorage.removeItem('ia_last_dir_path');
        }
      } catch (_) {}

      this.showEmptyState();
      return;
    }

    let metadataLoaded = false;
    let rawJson = null;
    try {
      const metaResp = await fetch('./metadata.json');
      if (metaResp.ok) {
        rawJson = await metaResp.json();
        const parsedMeta = parseMetadata(rawJson);
        this.applyParsedMetadata(parsedMeta);
        metadataLoaded = true;
      }
    } catch (e) {
      metadataLoaded = false;
    }

    if (metadataLoaded) {
      // 1. Découverte et chargement parallèle si servi sous serveur web local
      try {
        const dirResp = await fetch('./');
        if (dirResp.ok) {
          const html = await dirResp.text();
          const mmdRegex = /href=["']([^"']+\.mmd)["']/gi;
          let match;
          const discovered = new Set();
          while ((match = mmdRegex.exec(html)) !== null) {
            const clean = match[1].split('?')[0].split('#')[0];
            if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
              discovered.add(clean);
            }
          }

          const loaded = await Promise.all(
            Array.from(discovered).map(async (fname) => {
              try {
                const fResp = await fetch(`./${fname}`);
                if (fResp.ok) {
                  const text = await fResp.text();
                  if (text.includes('flowchart') || text.includes('graph')) {
                    const ast = parseMermaidFile(text, fname);
                    this.editStore.registerDiagram(ast, { lastModified: null });
                    return ast;
                  }
                }
              } catch (err) {}
              return null;
            })
          );
          this.state.diagrams.push(...loaded.filter(Boolean));
        }
      } catch (e) {}

      // 2. Découverte par sondage parallèle des diagrammes déclarés ou standards
      if (this.state.diagrams.length === 0) {
        const declared = Array.isArray(rawJson?._diagrams)
          ? rawJson._diagrams
          : (Array.isArray(rawJson?.diagrams) ? rawJson.diagrams : []);
        const candidates = Array.from(
          new Set([
            ...declared,
            'sitemap.mmd',
            'sitemap-overview.mmd',
            'sitemap-detailed.mmd',
          ])
        );

        const loaded = await Promise.all(
          candidates.map(async (fname) => {
            try {
              const fResp = await fetch(`./${fname}`);
              if (fResp.ok) {
                const text = await fResp.text();
                if (text.includes('flowchart') || text.includes('graph')) {
                  const ast = parseMermaidFile(text, fname);
                  this.editStore.registerDiagram(ast, { lastModified: null });
                  return ast;
                }
              }
            } catch (e) {}
            return null;
          })
        );
        this.state.diagrams.push(...loaded.filter(Boolean));
      }

      // 3. Chargement parallèle des fiches d'écran référencées
      const codes = Object.keys(this.state.metadata).filter((c) => !c.startsWith('_'));
      await Promise.all(
        codes.map(async (code) => {
          const safeCode = code.replace(/[:@!#]/g, '_');
          try {
            const sResp = await fetch(`./screen-sheets/screen-${safeCode}.md`);
            if (sResp.ok) {
              const text = await sResp.text();
              if (!text.trim().startsWith('<!DOCTYPE')) {
                this.state.screenSheets[code] = text;
              }
            }
          } catch (e) {}
        })
      );

      if (this.state.diagrams.length > 0) {
        this.onDataReady();
        return;
      }
    }

    this.showEmptyState();
  }

  showEmptyState() {
    if (this.dom.emptyState) this.dom.emptyState.style.display = 'flex';
    if (this.dom.svgWrapper) this.dom.svgWrapper.style.display = 'none';
    if (this.dom.activeTitle) this.dom.activeTitle.textContent = 'Aucun diagramme chargé';
    if (this.dom.activeBadge) this.dom.activeBadge.style.display = 'none';
    if (this.dom.emptyStateText) {
      this.dom.emptyStateText.innerHTML = `
        Sélectionnez le dossier contenant vos fichiers <code>.mmd</code> et <code>metadata.json</code> (ou glissez-déposez le dossier ou votre <code>metadata.json</code> ici) pour explorer l'arborescence et les parcours.
      `;
    }
    this.updateSidebar();
  }

  updateEmptyStateWithMetadata() {
    if (!this.dom.emptyState) return;
    this.dom.emptyState.style.display = 'flex';
    if (this.dom.svgWrapper) this.dom.svgWrapper.style.display = 'none';
    if (this.dom.activeTitle) this.dom.activeTitle.textContent = 'Diagrammes en attente';
    if (this.dom.activeBadge) this.dom.activeBadge.style.display = 'none';

    const count = Object.keys(this.state.metadata).length;
    const header = this.state.metadataHeader;
    const format = header?.format || 'ia-metadata';
    const version = header?.version || '1.0.0';
    const tplVersion = header?.template_version || this.state.templateVersion || CURRENT_TEMPLATE_VERSION;
    const project = header?.project ? ` · ${header.project}` : '';

    if (this.dom.emptyStateText) {
      this.dom.emptyStateText.innerHTML = `
        <div style="color:var(--primary);font-weight:600;margin-bottom:8px;display:flex;align-items:center;justify-content:center;gap:6px;">
          <span class="material-symbols-outlined" style="font-size:20px;">task_alt</span>
          Fichier metadata.json chargé (${count} entités${project})
        </div>
        <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">
          Format : <code>${format}</code> · Version : <code>v${version}</code> · Templates : <code>v${tplVersion}</code>
        </div>
        <div>
          Glissez-déposez maintenant vos fichiers <code>.mmd</code> sur cette fenêtre ou cliquez sur le bouton ci-dessous pour ouvrir le dossier.
        </div>
      `;
    }
    this.updateSidebar();
  }

  showToast(msg, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
      <span class="material-symbols-outlined icon-sm">${type === 'error' ? 'error' : 'check_circle'}</span>
      <span>${msg}</span>
    `;
    container.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('fade-out');
      setTimeout(() => toast.remove(), 300);
    }, 3500);
  }

  async handleDroppedFiles(files) {
    const jsonFiles = files.filter((f) => f.name.endsWith('.json'));
    const mmdFiles = files.filter((f) => f.name.endsWith('.mmd'));
    const mdFiles = files.filter((f) => f.name.endsWith('.md'));

    let metadataUpdated = false;

    for (const file of jsonFiles) {
      try {
        const text = await file.text();
        const parsed = parseMetadata(text);
        if (parsed && (Object.keys(parsed.entities).length > 0 || parsed.header || Object.keys(parsed.useCases).length > 0)) {
          this.state.metadata = { ...this.state.metadata, ...parsed.entities };
          this.state.useCasesMeta = { ...this.state.useCasesMeta, ...parsed.useCases };
          this.state.metadataHeader = parsed.header;
          this.state.templateVersion = parsed.templateVersion;
          if (parsed.diagnostics.length > 0) {
            this.state.diagnostics.push(...parsed.diagnostics);
          }

          if (parsed.raw?.diagrams && typeof parsed.raw.diagrams === 'object' && !Array.isArray(parsed.raw.diagrams)) {
            for (const [diagName, diagContent] of Object.entries(parsed.raw.diagrams)) {
              if (typeof diagContent === 'string') {
                const fname = diagName.endsWith('.mmd') ? diagName : `${diagName}.mmd`;
                this.state.diagrams = this.state.diagrams.filter((d) => d.filename !== fname);
                const ast = parseMermaidFile(diagContent, fname);
                this.state.diagrams.push(ast);
                this.editStore.registerDiagram(ast, { lastModified: null });
              }
            }
          }

          metadataUpdated = true;
          const count = Object.keys(parsed.entities).length;
          const verInfo = parsed.header?.version ? ` (v${parsed.header.version})` : '';
          this.showToast(`Métadonnées chargées : ${count} entités${verInfo}`);
        }
      } catch (err) {
        this.showToast(`Erreur lecture ${file.name} : ${err.message}`, 'error');
      }
    }

    await Promise.all(
      mmdFiles.map(async (file) => {
        try {
          const text = await file.text();
          this.state.diagrams = this.state.diagrams.filter((d) => d.filename !== file.name);
          const ast = parseMermaidFile(text, file.name);
          this.state.diagrams.push(ast);
          this.editStore.registerDiagram(ast, { lastModified: file.lastModified ?? null });
        } catch (err) {
          console.warn('Erreur parsing .mmd:', err);
        }
      })
    );

    await Promise.all(
      mdFiles.map(async (file) => {
        try {
          const text = await file.text();
          const code = file.name.replace(/^screen-/, '').replace(/\.md$/, '');
          this.state.screenSheets[code] = text;
        } catch (err) {}
      })
    );

    if (this.state.diagrams.length > 0) {
      this.cachedFileList = files;
      this.onDataReady();
    } else if (metadataUpdated || this.state.metadataHeader || Object.keys(this.state.metadata).length > 0) {
      this.updateEmptyStateWithMetadata();
    } else {
      this.showEmptyState();
    }
  }

  async loadFromDirectoryHandle(dirHandle) {
    this.editStore.clear();
    this.state.diagrams = [];
    this.state.screenSheets = {};
    this.state.metadata = {};
    this.state.useCasesMeta = {};
    this.state.metadataHeader = null;

    const tasks = [];
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file' && entry.name.endsWith('.mmd')) {
        tasks.push(
          entry.getFile().then(async (f) => {
            const text = await f.text();
            const ast = parseMermaidFile(text, entry.name);
            this.state.diagrams.push(ast);
            this.editStore.registerDiagram(ast, { lastModified: f.lastModified ?? null });
          })
        );
      } else if (entry.kind === 'file' && (entry.name === 'metadata.json' || entry.name.endsWith('.metadata.json'))) {
        tasks.push(
          entry.getFile().then((f) => f.text()).then((text) => {
            const parsed = parseMetadata(text);
            this.applyParsedMetadata(parsed);
          })
        );
      } else if (entry.kind === 'directory' && entry.name === 'screen-sheets') {
        tasks.push(
          (async () => {
            const sheetTasks = [];
            for await (const sheetEntry of entry.values()) {
              if (sheetEntry.kind === 'file' && sheetEntry.name.endsWith('.md')) {
                sheetTasks.push(
                  sheetEntry.getFile().then((sf) => sf.text()).then((text) => {
                    const code = sheetEntry.name.replace(/^screen-/, '').replace(/\.md$/, '');
                    this.state.screenSheets[code] = text;
                  })
                );
              }
            }
            await Promise.all(sheetTasks);
          })()
        );
      }
    }

    await Promise.all(tasks);

    if (this.state.diagrams.length > 0) {
      this.onDataReady();
    } else {
      this.showEmptyState();
    }
  }

  async loadFromFileList(files) {
    this.editStore.clear();
    this.state.diagrams = [];
    this.state.screenSheets = {};
    this.state.metadata = {};
    this.state.useCasesMeta = {};
    this.state.metadataHeader = null;

    await Promise.all(
      files.map(async (file) => {
        if (file.name.endsWith('.mmd')) {
          const text = await file.text();
          const ast = parseMermaidFile(text, file.name);
          this.state.diagrams.push(ast);
          this.editStore.registerDiagram(ast, { lastModified: file.lastModified ?? null });
        } else if (file.name === 'metadata.json' || file.name.endsWith('.metadata.json')) {
          const parsed = parseMetadata(await file.text());
          this.applyParsedMetadata(parsed);
        } else if (file.name.endsWith('.md') && (file.webkitRelativePath?.includes('screen-sheets') || file.name.startsWith('screen-'))) {
          const code = file.name.replace(/^screen-/, '').replace(/\.md$/, '');
          this.state.screenSheets[code] = await file.text();
        }
      })
    );

    if (this.state.diagrams.length > 0) {
      this.onDataReady();
    } else {
      this.showEmptyState();
    }
  }

  sortDiagramsDeterministically() {
    const viewOrder = { general: 0, detailed: 1, role: 2 };
    this.state.diagrams.sort((a, b) => {
      if (a.meta.kind !== b.meta.kind) {
        return a.meta.kind === 'sitemap' ? -1 : 1;
      }
      if (a.meta.kind === 'sitemap') {
        const va = viewOrder[a.meta.view] ?? 9;
        const vb = viewOrder[b.meta.view] ?? 9;
        if (va !== vb) return va - vb;
      }
      return (a.meta.id || a.filename).localeCompare(b.meta.id || b.filename);
    });
  }

  onDataReady() {
    if (this.dom.emptyState) this.dom.emptyState.style.display = 'none';
    if (this.dom.svgWrapper) this.dom.svgWrapper.style.display = 'inline-block';
    if (this.dom.activeBadge) this.dom.activeBadge.style.display = 'inline-block';

    this.sortDiagramsDeterministically();
    this.buildGlobalIndex();
    this.updateSidebar();
    this.updateRoleOptions();

    const sitemaps = this.state.diagrams.filter((d) => d.meta.kind === 'sitemap');
    const ucs = Object.values(this.state.useCases);
    if (sitemaps.length > 0) {
      this.switchDiagram(sitemaps[0]);
    } else if (ucs.length > 0) {
      this.switchUseCase(ucs[0]);
    } else if (this.state.diagrams.length > 0) {
      this.switchDiagram(this.state.diagrams[0]);
    }
  }

  buildGlobalIndex() {
    this.state.globalIndex = {};
    this.state.sitemapNodes = {};
    this.state.sitemapUrls = {};
    this.state.useCases = {};
    this.state.diagnostics = [];

    const sitemaps = this.state.diagrams.filter((d) => d.meta.kind === 'sitemap');
    const userflows = this.state.diagrams.filter((d) => d.meta.kind === 'userflow' && d.meta.view !== 'uc');
    const legacyUcDiagrams = this.state.diagrams.filter((d) => d.meta.kind === 'userflow' && d.meta.view === 'uc');

    // 1. Indexation du référentiel canonique des pages depuis les arborescences
    const orderedSitemaps = [...sitemaps].sort((a, b) => (a.meta.view === 'detailed' ? -1 : (b.meta.view === 'detailed' ? 1 : 0)));
    orderedSitemaps.forEach((sm) => {
      const smUrls = computeHierarchyUrls(sm);
      Object.values(sm.nodes).forEach((n) => {
        const code = n.code || n.id;
        if (!this.state.sitemapNodes[code]) {
          this.state.sitemapNodes[code] = n;
        }
        if (!this.state.sitemapUrls[code] && smUrls[n.id]) {
          this.state.sitemapUrls[code] = smUrls[n.id];
        }
      });
    });

    // 2. Construction des dossiers de Cas d'Usage (UC) regroupant leurs Parcours (PF-*)
    Object.entries(this.state.useCasesMeta).forEach(([ucId, ucMeta]) => {
      this.state.useCases[ucId] = {
        id: ucId,
        title: ucMeta.title || ucMeta.nom || ucId,
        obj: Array.isArray(ucMeta.objectifs) ? ucMeta.objectifs.join(', ') : (ucMeta.obj || ucMeta.objectif || ''),
        roles: ucMeta.roles || [],
        confiance: ucMeta.confiance || '',
        validation: ucMeta.validation || '',
        journeys: [],
      };
    });

    legacyUcDiagrams.forEach((ucDiag) => {
      const ucId = ucDiag.meta.uc || ucDiag.meta.id;
      if (!this.state.useCases[ucId]) {
        this.state.useCases[ucId] = {
          id: ucId,
          title: ucDiag.meta.title || ucId,
          obj: ucDiag.meta.obj || '',
          roles: ucDiag.meta.roles || [],
          confiance: ucDiag.meta.confiance || '',
          validation: ucDiag.meta.validation || '',
          journeys: [],
        };
      }
    });

    userflows.forEach((pfDiag) => {
      const ucId = pfDiag.meta.uc || 'UC-DEFAULT';
      if (!this.state.useCases[ucId]) {
        this.state.useCases[ucId] = {
          id: ucId,
          title: pfDiag.meta.uc_title || this.state.useCasesMeta[ucId]?.title || ucId,
          obj: pfDiag.meta.obj || '',
          roles: [],
          confiance: pfDiag.meta.confiance || '',
          validation: pfDiag.meta.validation || '',
          journeys: [],
        };
      }
      const uc = this.state.useCases[ucId];
      if (pfDiag.meta.uc_title && uc.title === ucId) {
        uc.title = pfDiag.meta.uc_title;
      }
      if (pfDiag.meta.obj && !uc.obj) {
        uc.obj = pfDiag.meta.obj;
      }
      if (pfDiag.meta.roles) {
        const rs = Array.isArray(pfDiag.meta.roles) ? pfDiag.meta.roles : [pfDiag.meta.roles];
        rs.forEach((r) => {
          if (!uc.roles.includes(r)) uc.roles.push(r);
        });
      }
      uc.journeys.push(pfDiag);
    });

    // Tri canonique des parcours dans chaque UC (nominaux en haut, puis variantes, puis segments)
    Object.keys(this.state.useCases).forEach((ucId) => {
      const uc = this.state.useCases[ucId];
      uc.journeys = sortJourneysForUc(uc.journeys);
      if (uc.journeys.length === 0) {
        // Repli si un fichier legacy view=uc existe sans parcours PF séparés
        const fallback = legacyUcDiagrams.find((d) => (d.meta.uc || d.meta.id) === ucId);
        if (fallback) uc.journeys = [fallback];
        else delete this.state.useCases[ucId];
      }
    });

    // 3. Index global des codes pour la navigation croisée (Arborescence <-> Parcours)
    [...sitemaps, ...userflows].forEach((diag) => {
      Object.values(diag.nodes).forEach((n) => {
        const code = n.code || n.id;
        if (!this.state.globalIndex[code]) {
          this.state.globalIndex[code] = [];
        }
        this.state.globalIndex[code].push({
          diagramId: diag.meta.id,
          diagramKind: diag.meta.kind,
          diagramTitle: diag.meta.title || diag.filename,
          ucId: diag.meta.uc || null,
          nodeId: n.id,
          code,
          label: n.label || code,
        });
      });
    });

    // 4. Contrôles structurels (validation guidée par la spec)
    this.state.diagrams.forEach((diag) => {
      const { diagnostics } = validateDiagram(diag, { sitemapNodes: this.state.sitemapNodes });
      this.state.diagnostics.push(...diagnostics);
    });

    if (this.dom.diagBadge) {
      if (this.state.diagnostics.length > 0) {
        this.dom.diagBadge.style.display = 'inline-block';
        this.dom.diagBadge.textContent = this.state.diagnostics.length;
      } else {
        this.dom.diagBadge.style.display = 'none';
      }
    }
  }

  switchDiagram(diag) {
    this.state.activeDiagram = diag;
    this.state.activeUseCase = null;
    this.state.selectedEdge = null;
    this.inspector.hide();
    this.render();
    this.highlightActiveSidebarItem();
    this.updateEditToolbar();
  }

  switchUseCase(uc) {
    this.state.activeUseCase = uc;
    this.state.activeDiagram = null;
    this.state.selectedEdge = null;
    this.inspector.hide();
    this.render();
    this.highlightActiveSidebarItem();
    this.updateEditToolbar();
  }

  openJourneyById(pfId) {
    if (!pfId) return;
    const target = this.state.diagrams.find(
      (d) => d.meta.id === pfId || d.filename.replace(/\.mmd$/, '') === pfId || d.meta.id.startsWith(pfId)
    );
    if (target) {
      this.switchDiagram(target);
    }
  }

  highlightActiveSidebarItem() {
    if (!this.dom.diagramList) return;
    const activeDiagId = this.state.activeDiagram?.meta?.id || null;
    const activeUcId = this.state.activeUseCase?.id || null;

    this.dom.diagramList.querySelectorAll('.diagram-item, .uc-journey-item').forEach((el) => {
      el.classList.toggle('active', Boolean(activeDiagId && el.getAttribute('data-id') === activeDiagId));
    });

    this.dom.diagramList.querySelectorAll('.uc-folder').forEach((el) => {
      el.classList.toggle('active', Boolean(activeUcId && el.getAttribute('data-uc-id') === activeUcId));
    });
  }

  async renderMermaidRaw(rawText) {
    this.dom.renderTarget.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'mermaid';
    container.textContent = rawText || '';
    this.dom.renderTarget.appendChild(container);

    try {
      const theme = document.body.dataset.theme === 'dark' ? 'dark' : 'default';
      const mermaid = await loadMermaid(theme);
      if (!mermaid) {
        container.textContent = 'Moteur Mermaid indisponible hors-ligne.';
        return;
      }
      if (typeof mermaid.run === 'function') {
        await mermaid.run({ nodes: [container] });
      } else if (typeof mermaid.init === 'function') {
        mermaid.init(undefined, [container]);
      }
    } catch (err) {
      console.warn('Erreur rendu Mermaid brut:', err);
      this.showToast(`Erreur rendu Mermaid : ${err?.message || err}`, 'error');
    }
  }

  render(options = {}) {
    const isUcView = Boolean(this.state.activeUseCase);
    const diag = this.state.activeDiagram;
    const uc = this.state.activeUseCase;

    if (!diag && !uc) return;

    if (isUcView) {
      this.dom.activeTitle.textContent = `${uc.id} · ${uc.title}`;
      this.dom.activeBadge.textContent = `UC (${uc.journeys.length} PARCOURS)`;
      this.dom.activeBadge.className = 'item-badge badge-uc';
    } else {
      this.dom.activeTitle.textContent = diag.meta.title || diag.filename;
      this.dom.activeBadge.textContent = (diag.meta.kind || 'sitemap').toUpperCase();
      this.dom.activeBadge.className = `item-badge ${diag.meta.kind === 'sitemap' ? 'badge-sitemap' : 'badge-userflow'}`;
    }

    if (this.state.layers.mermaid) {
      const rawText = isUcView
        ? uc.journeys.map((j) => j.rawMermaid).join('\n\n')
        : diag.rawMermaid;
      this.renderMermaidRaw(rawText);
      return;
    }

    let layout;
    let renderAst;
    let urlMap = { ...this.state.sitemapUrls };

    if (isUcView) {
      const res = layoutUseCase(uc, this.state.layers);
      renderAst = res.compositeAst;
      layout = res.layout;
    } else if (diag.meta.kind === 'sitemap') {
      renderAst = diag;
      urlMap = { ...urlMap, ...computeHierarchyUrls(diag) };
      layout = layoutSitemap(diag);
    } else {
      renderAst = filterUserflowAst(diag, this.state.layers);
      urlMap = { ...urlMap, ...computeHierarchyUrls(diag) };
      layout = layoutUserflow(renderAst);
    }

    this.currentLayout = layout;
    this.currentRenderAst = renderAst;
    this.currentUrlMap = urlMap;

    const svgString = renderSvgCanvas(renderAst, layout, this.state, urlMap);
    this.dom.renderTarget.innerHTML = svgString;

    if (options.preserveViewport) {
      this.panZoom.applyTransform();
    } else if (layout.bounds) {
      this.panZoom.fitToBounds(layout.bounds);
    }

    // Délégation de la carte de survol
    this.hoverCard.attach(
      this.dom.renderTarget,
      (nid) => renderAst.nodes[nid],
      (code) => this.state.metadata[code] || this.state.sitemapNodes[code] || {},
      (code) => Boolean(this.state.screenSheets[code] || this.state.screenSheets[code?.replace(/[:@!#]/g, '_')]),
      (nid) => {
        const node = renderAst.nodes[nid];
        const code = node?.code || nid;
        return urlMap[nid]?.relative || urlMap[code]?.relative || node?.url || '/';
      }
    );

    // Gestion du Bandeau de Variante contextualisée (uniquement lorsqu'un parcours variante est isolé)
    const isVariant = !isUcView && diag.meta.kind === 'userflow' && (diag.meta.statut === 'variante' || Boolean(diag.meta.diverge));
    if (isVariant && this.dom.variantContextBar) {
      this.dom.variantContextBar.style.display = 'flex';

      const divergeRaw = diag.meta.diverge || '';
      const rejoinRaw = diag.meta.rejoint || '';

      const [parentNomId, divergeStep] = divergeRaw.split('@');
      const [, rejoinStep] = rejoinRaw.split('@');

      this.dom.varParentName.textContent = parentNomId || 'Nominal';
      this.dom.varDivergePill.textContent = divergeStep ? `Divergence @${divergeStep}` : 'Divergence';

      if (rejoinStep) {
        this.dom.varRejoinPill.style.display = 'inline-block';
        this.dom.varRejoinPill.textContent = `Rejonction @${rejoinStep}`;
      } else {
        this.dom.varRejoinPill.style.display = 'none';
      }

      this.dom.btnJumpNominal.onclick = () => {
        const nominalDiag = this.state.diagrams.find(
          (d) =>
            d.meta.id === parentNomId ||
            d.meta.id.startsWith(parentNomId || '__none__') ||
            (d.meta.uc === diag.meta.uc && d.meta.statut === 'nominal')
        );
        if (nominalDiag) this.switchDiagram(nominalDiag);
        else this.showToast(`Parcours nominal ${parentNomId || ''} introuvable.`, 'error');
      };

      this.dom.btnJumpUc.onclick = () => {
        const targetUc = this.state.useCases[diag.meta.uc];
        if (targetUc) {
          this.switchUseCase(targetUc);
        } else {
          this.showToast(`Cas d'usage ${diag.meta.uc || ''} introuvable.`, 'error');
        }
      };
    } else if (this.dom.variantContextBar) {
      this.dom.variantContextBar.style.display = 'none';
    }

    this.updateLegend(isUcView ? { meta: { kind: 'userflow' } } : diag);
  }

  resolveSeeInArbo(code) {
    const sitemaps = this.state.diagrams.filter((d) => d.meta.kind === 'sitemap');
    if (sitemaps.length === 0) return this.showToast('Aucune arborescence disponible.', 'error');

    const targetSitemap = sitemaps.find((s) => s.meta.view === 'detailed') || sitemaps[0];
    let targetId = null;

    const candidates = [code];
    if (code.includes(':')) candidates.push(code.split(':')[0]);
    if (code.includes('@')) candidates.push(code.split('@')[0]);
    if (code.includes('!')) candidates.push(code.split('!')[0]);
    if (code.includes('#')) candidates.push(code.split('#')[0]);

    for (const cand of candidates) {
      for (const [nid, node] of Object.entries(targetSitemap.nodes)) {
        if ((node.code || nid) === cand) {
          targetId = nid;
          break;
        }
      }
      if (targetId) break;
    }

    if (targetSitemap && targetId) {
      this.state.previousFlowRef = {
        diagram: this.state.activeDiagram,
        useCase: this.state.activeUseCase,
        scale: this.panZoom.scale,
        panX: this.panZoom.panX,
        panY: this.panZoom.panY,
      };
      this.dom.backBtn.style.display = 'inline-flex';

      this.switchDiagram(targetSitemap);
      this.inspector.show(targetId, this.currentRenderAst, this.state, this.currentUrlMap);
    } else {
      this.showToast(`Code [${code}] introuvable dans l'arborescence.`, 'error');
    }
  }

  resolveSeeInUserflows(code) {
    const occs = (this.state.globalIndex[code] || []).filter((o) => o.diagramKind === 'userflow');
    if (occs.length === 0) return this.showToast(`Aucun parcours ne traverse l'écran [${code}].`, 'error');

    const targetOcc = occs[0];
    if (targetOcc.ucId && this.state.useCases[targetOcc.ucId]) {
      const targetUc = this.state.useCases[targetOcc.ucId];
      this.switchUseCase(targetUc);
      const compositeNodeId = `${targetOcc.diagramId}__${targetOcc.nodeId}`;
      if (this.currentRenderAst?.nodes[compositeNodeId]) {
        this.inspector.show(compositeNodeId, this.currentRenderAst, this.state, this.currentUrlMap);
        return;
      }
    }

    const targetFlow = this.state.diagrams.find((d) => d.meta.id === targetOcc.diagramId);
    if (targetFlow) {
      this.switchDiagram(targetFlow);
      this.inspector.show(targetOcc.nodeId, this.currentRenderAst, this.state, this.currentUrlMap);
    }
  }

  openSheet(code) {
    const safeCode = code ? code.replace(/[:@!#]/g, '_') : '';
    const content = this.state.screenSheets[code] || this.state.screenSheets[safeCode] || `# Fiche Écran : ${code}\n\nAucun contenu disponible.`;
    this.dom.sheetModalTitle.textContent = `Fiche Écran : ${code}`;
    this.dom.sheetModalContent.innerHTML = `<pre style="background:var(--bg-app);border:1px solid var(--border-color);border-radius:8px;padding:16px;font-family:monospace;font-size:12px;overflow-x:auto;white-space:pre-wrap;">${content}</pre>`;
    this.dom.sheetModal.classList.add('active');
  }

  showDiagnosticsModal() {
    const headerInfo = this.state.metadataHeader
      ? `
      <div style="padding:10px;border-left:4px solid var(--primary);background:var(--bg-app);margin-bottom:12px;border-radius:0 6px 6px 0;font-size:12px;">
        <strong>MÉTADONNÉES</strong> : Format <code>${this.state.metadataHeader.format}</code> · Version <code>v${this.state.metadataHeader.version}</code> · Templates <code>v${this.state.metadataHeader.template_version}</code>
      </div>
    `
      : '';

    if (this.state.diagnostics.length === 0) {
      this.dom.diagModalContent.innerHTML = `${headerInfo}<p style="color:#10b981;font-weight:600;">✓ Aucun problème structurel détecté.</p>`;
    } else {
      this.dom.diagModalContent.innerHTML =
        headerInfo +
        this.state.diagnostics
          .map(
            (d) => `
        <div style="padding:10px;border-left:4px solid ${d.level === 'error' ? '#ef4444' : '#f59e0b'};background:var(--bg-app);margin-bottom:8px;border-radius:0 6px 6px 0;">
          <strong>${d.level.toUpperCase()}</strong> : ${d.msg}
        </div>
      `
          )
          .join('');
    }
    this.dom.diagModal.classList.add('active');
  }

  matchesSearch(diag, q) {
    if (!q) return true;
    const matchTitle = (diag.meta.title || diag.filename).toLowerCase().includes(q);
    const matchId = (diag.meta.id || '').toLowerCase().includes(q);
    const matchNode = Object.values(diag.nodes).some(
      (n) => (n.code || n.id).toLowerCase().includes(q) || (n.label || '').toLowerCase().includes(q)
    );
    return matchTitle || matchId || matchNode;
  }

  updateSidebar() {
    if (!this.dom.diagramList) return;
    this.dom.diagramList.innerHTML = '';

    const q = this.state.searchQuery.toLowerCase();
    const showSitemaps = this.state.activeCategory === 'all' || this.state.activeCategory === 'sitemap';
    const showUserflows = this.state.activeCategory === 'all' || this.state.activeCategory === 'userflow';

    // 1. Section Arborescences (Sitemaps)
    if (showSitemaps) {
      const sitemaps = this.state.diagrams.filter((d) => d.meta.kind === 'sitemap' && this.matchesSearch(d, q));
      if (sitemaps.length > 0) {
        const secLabel = document.createElement('div');
        secLabel.className = 'sidebar-section-label';
        secLabel.textContent = 'Arborescences';
        this.dom.diagramList.appendChild(secLabel);

        sitemaps.forEach((diag) => {
          const isDirty = this.editStore.isDirty(diag.filename);
          const item = document.createElement('div');
          item.className = `diagram-item ${this.state.activeDiagram === diag ? 'active' : ''}`;
          item.setAttribute('data-id', diag.meta.id);
          item.innerHTML = `
            <div class="item-header">
              <span class="item-title">${isDirty ? '<span class="dirty-dot" title="Non enregistré"></span>' : ''}${diag.meta.title || diag.filename}</span>
              <span class="item-badge badge-sitemap">${diag.meta.view || 'sitemap'}</span>
            </div>
            <div class="item-desc">${Object.keys(diag.nodes).length} nœuds${diag.meta.role ? ` · ${diag.meta.role}` : ''}</div>
          `;
          item.addEventListener('click', () => this.switchDiagram(diag));
          this.dom.diagramList.appendChild(item);
        });
      }
    }

    // 2. Section Cas d'Usage (Dossiers de Parcours)
    if (showUserflows) {
      const ucs = Object.values(this.state.useCases);
      const matchingUcs = ucs.filter((uc) => {
        if (!q) return true;
        if (uc.id.toLowerCase().includes(q) || (uc.title || '').toLowerCase().includes(q)) return true;
        return uc.journeys.some((j) => this.matchesSearch(j, q));
      });

      if (matchingUcs.length > 0) {
        const secLabel = document.createElement('div');
        secLabel.className = 'sidebar-section-label';
        secLabel.textContent = "Cas d'Usage & Parcours";
        this.dom.diagramList.appendChild(secLabel);

        matchingUcs.forEach((uc) => {
          const isCollapsed = this.state.collapsedUcs.has(uc.id) && !q;
          const isUcActive = this.state.activeUseCase?.id === uc.id;

          const folder = document.createElement('div');
          folder.className = `uc-folder ${isUcActive ? 'active' : ''} ${isCollapsed ? 'collapsed' : ''}`;
          folder.setAttribute('data-uc-id', uc.id);

          const header = document.createElement('div');
          header.className = 'uc-folder-header';
          header.innerHTML = `
            <div class="uc-folder-left">
              <button class="uc-chevron-btn" type="button" title="Plier / Déplier les parcours">
                <span class="material-symbols-outlined icon-sm">${isCollapsed ? 'chevron_right' : 'expand_more'}</span>
              </button>
              <span class="material-symbols-outlined icon-sm" style="color:var(--primary);">${isCollapsed ? 'folder' : 'folder_open'}</span>
              <div class="uc-folder-info">
                <div class="uc-folder-title" title="${uc.title}">${uc.title}</div>
                <div class="uc-folder-sub">${uc.id}${uc.obj ? ` · ${uc.obj}` : ''}</div>
              </div>
            </div>
            <span class="item-badge badge-uc" title="Ouvrir tous les parcours du cas d'usage">${uc.journeys.length} PF</span>
          `;

          // Clic sur le chevron : plier/déplier uniquement la liste dans le panneau latéral
          const chevronBtn = header.querySelector('.uc-chevron-btn');
          chevronBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (this.state.collapsedUcs.has(uc.id)) {
              this.state.collapsedUcs.delete(uc.id);
            } else {
              this.state.collapsedUcs.add(uc.id);
            }
            this.updateSidebar();
          });

          // Clic sur l'en-tête du dossier UC : ouvre le canevas empilant tous les parcours de l'UC
          header.addEventListener('click', () => {
            this.switchUseCase(uc);
          });

          const childrenContainer = document.createElement('div');
          childrenContainer.className = 'uc-folder-children';

          const visibleJourneys = q
            ? uc.journeys.filter((j) => this.matchesSearch(j, q) || uc.id.toLowerCase().includes(q) || (uc.title || '').toLowerCase().includes(q))
            : uc.journeys;

          visibleJourneys.forEach((pfDiag) => {
            const st = (pfDiag.meta.statut || (pfDiag.meta.view === 'expanded' ? 'expanded' : 'nominal')).toLowerCase();
            let badgeClass = 'badge-nominal';
            let badgeLabel = st;
            if (st === 'variante' || st === 'variant') {
              badgeClass = 'badge-variante';
              badgeLabel = 'variante';
            } else if (st === 'segment') {
              badgeClass = 'badge-segment';
              badgeLabel = 'segment';
            }

            const pfItem = document.createElement('div');
            const isDirty = this.editStore.isDirty(pfDiag.filename);
            pfItem.className = `uc-journey-item ${this.state.activeDiagram === pfDiag ? 'active' : ''}`;
            pfItem.setAttribute('data-id', pfDiag.meta.id);

            const stepCount = Object.keys(pfDiag.nodes).length;
            const branchInfo = pfDiag.meta.diverge ? ` · div @${pfDiag.meta.diverge.split('@')[1] || pfDiag.meta.diverge}` : '';

            pfItem.innerHTML = `
              <div class="item-header">
                <span class="item-title" title="${pfDiag.meta.title || pfDiag.filename}">${isDirty ? '<span class="dirty-dot" title="Non enregistré"></span>' : ''}${pfDiag.meta.title || pfDiag.filename}</span>
                <span class="item-badge ${badgeClass}">${badgeLabel}</span>
              </div>
              <div class="item-desc">${pfDiag.meta.id} · ${stepCount} étapes${branchInfo}</div>
            `;

            pfItem.addEventListener('click', (e) => {
              e.stopPropagation();
              this.switchDiagram(pfDiag);
            });

            childrenContainer.appendChild(pfItem);
          });

          folder.appendChild(header);
          folder.appendChild(childrenContainer);
          this.dom.diagramList.appendChild(folder);
        });
      }
    }
  }

  updateRoleOptions() {
    if (!this.dom.roleFilter) return;
    const rolesSet = new Set(['ALL']);
    this.state.diagrams.forEach((diag) => {
      Object.values(diag.nodes).forEach((n) => {
        if (n.roles) {
          const rs = Array.isArray(n.roles) ? n.roles : [n.roles];
          rs.forEach((r) => rolesSet.add(r));
        }
      });
    });

    this.dom.roleFilter.innerHTML = '';
    rolesSet.forEach((r) => {
      const opt = document.createElement('option');
      opt.value = r;
      opt.textContent = r === 'ALL' ? 'Tous les rôles' : r;
      this.dom.roleFilter.appendChild(opt);
    });
  }

  updateLegend(diag) {
    if (!this.dom.legendContent) return;
    const isSitemap = diag ? diag.meta.kind === 'sitemap' : true;

    const html = `
      <div class="legend-section">
        <div class="legend-section-title">Composants & Cartes</div>
        <div class="legend-items-grid">
          <div class="legend-item">
            <div class="legend-swatch card-home"></div>
            <div class="legend-label"><strong>Homepage</strong> (bordure 3px bleue)</div>
          </div>
          <div class="legend-item">
            <div class="legend-swatch card-standard"></div>
            <div class="legend-label"><strong>Page standard</strong> (cadre blanc 1px)</div>
          </div>
          <div class="legend-item">
            <div class="legend-swatch card-state"></div>
            <div class="legend-label"><strong>État / Variante</strong> (fond bleu-gris)</div>
          </div>
          <div class="legend-item">
            <div class="legend-swatch card-accent"></div>
            <div class="legend-label"><strong>Accentuation</strong> (fond lavande)</div>
          </div>
          <div class="legend-item">
            <div class="legend-swatch card-call"></div>
            <div class="legend-label"><strong>Appel de parcours (CALL)</strong> (cadre violet)</div>
          </div>
          <div class="legend-item">
            <div class="legend-swatch card-ext"></div>
            <div class="legend-label"><strong>Événement externe (EXT)</strong> (cadre orange)</div>
          </div>
          <div class="legend-item">
            <div class="legend-swatch card-act">
              <span class="material-symbols-outlined" style="font-size:14px;color:var(--primary);">ads_click</span>
            </div>
            <div class="legend-label"><strong>Action (ACT)</strong> (interaction utilisateur)</div>
          </div>
          <div class="legend-item">
            <div class="legend-swatch card-att">
              <span class="material-symbols-outlined" style="font-size:14px;color:var(--dg-att);">schedule</span>
            </div>
            <div class="legend-label"><strong>Attente (ATT)</strong> (événement asynchrone)</div>
          </div>
          <div class="legend-item">
            <div class="legend-swatch card-dynamic"></div>
            <div class="legend-label"><strong>Page dynamique</strong> (pile superposée)</div>
          </div>
        </div>
      </div>

      <div class="legend-section">
        <div class="legend-section-title">Liaisons & Lignes</div>
        <div class="legend-items-list">
          <div class="legend-item">
            <div class="legend-line-swatch line-nominal"></div>
            <div class="legend-label">
              <strong>Trait continu sombre</strong><br>
              <span class="legend-desc">${isSitemap ? 'Hiérarchie parent ➔ enfant direct' : 'Flux nominal / transition séquentielle principale'}</span>
            </div>
          </div>
          <div class="legend-item">
            <div class="legend-line-swatch line-variant"></div>
            <div class="legend-label">
              <strong>Trait pointillé gris</strong><br>
              <span class="legend-desc">${isSitemap ? 'Renvois fonctionnels, modales (!), ancres (#), modules (M)' : 'Variante, dérivation (diverge) ou rejonction'}</span>
            </div>
          </div>
          <div class="legend-item">
            <div class="legend-line-swatch line-call"></div>
            <div class="legend-label">
              <strong>Trait violet</strong><br>
              <span class="legend-desc">Liaison issue d'un parcours réutilisable (CALL)</span>
            </div>
          </div>
          <div class="legend-item">
            <div class="legend-line-swatch line-ext"></div>
            <div class="legend-label">
              <strong>Trait orange</strong><br>
              <span class="legend-desc">Liaison issue d'un événement externe ou asynchrone (EXT)</span>
            </div>
          </div>
        </div>
      </div>

      <div class="legend-section">
        <div class="legend-section-title">Bulles & Statuts</div>
        <div class="legend-items-grid">
          <div class="legend-item">
            <div class="legend-bubble bubble-lock">
              <span class="material-symbols-outlined" style="font-size:12px;color:#fff;">lock</span>
            </div>
            <div class="legend-label">Page protégée (authentification requise)</div>
          </div>
          <div class="legend-item">
            <div class="legend-bubble bubble-device">
              <span class="material-symbols-outlined" style="font-size:12px;color:#2b3a55;">smartphone</span>
            </div>
            <div class="legend-label">Spécifique mobile / device</div>
          </div>
          <div class="legend-item">
            <div class="legend-bubble bubble-a11y">
              <span class="material-symbols-outlined" style="font-size:12px;color:#2b3a55;">accessibility_new</span>
            </div>
            <div class="legend-label">Accessibilité (a11y)</div>
          </div>
          <div class="legend-item">
            <div class="legend-bubble bubble-entry">
              <span class="material-symbols-outlined" style="font-size:12px;color:#2b3a55;">login</span>
            </div>
            <div class="legend-label">Point d'entrée principal</div>
          </div>
          <div class="legend-item">
            <div class="legend-bubble bubble-order">01</div>
            <div class="legend-label">Numéro d'ordre (arborescence)</div>
          </div>
          <div class="legend-item">
            <div class="legend-bubble bubble-pause">⏸</div>
            <div class="legend-label">Rupture déclarée de flux</div>
          </div>
        </div>
      </div>
    `;
    this.dom.legendContent.innerHTML = html;
  }

  toggleEditMode() {
    this.state.editMode = !this.state.editMode;
    if (this.state.editMode) {
      // S'assurer que l'édition porte sur le graphe complet (non contracté et hors vue Mermaid brute)
      let layerReset = false;
      if (this.state.layers.mermaid) {
        this.state.layers.mermaid = false;
        const cb = document.getElementById('layer-mermaid');
        if (cb) cb.checked = false;
        layerReset = true;
      }
      if (!this.state.layers.actions) {
        this.state.layers.actions = true;
        const cb = document.getElementById('layer-actions');
        if (cb) cb.checked = true;
        layerReset = true;
      }
      if (!this.state.layers.attentes) {
        this.state.layers.attentes = true;
        const cb = document.getElementById('layer-attentes');
        if (cb) cb.checked = true;
        layerReset = true;
      }
      if (this.state.activeUseCase) {
        this.showToast("Mode édition activé : isolez un parcours (UC) pour modifier son graphe.");
      }
      if (layerReset && (this.state.activeDiagram || this.state.activeUseCase)) {
        this.render({ preserveViewport: true });
      }
    }

    this.updateEditToolbar();
    if (this.state.activeDiagram || this.state.activeUseCase) {
      this.render({ preserveViewport: true });
      if (this.inspector.currentMode === 'node' && this.inspector.currentNodeId && this.currentRenderAst?.nodes[this.inspector.currentNodeId]) {
        this.inspector.show(this.inspector.currentNodeId, this.currentRenderAst, this.state, this.currentUrlMap, { center: false });
      }
    }
  }

  updateEditToolbar() {
    const fn = this.state.activeDiagram?.filename || null;
    const isDirty = fn ? this.editStore.isDirty(fn) : false;
    const dirtyFiles = this.editStore.getDirtyFilenames();
    const isUcView = Boolean(this.state.activeUseCase);

    if (this.dom.btnEditMode) {
      this.dom.btnEditMode.classList.toggle('edit-active', this.state.editMode);
    }
    if (this.dom.editToolbarGroup) {
      this.dom.editToolbarGroup.style.display = this.state.editMode || dirtyFiles.length > 0 ? 'inline-flex' : 'none';
    }
    if (this.dom.dirtyIndicator) {
      this.dom.dirtyIndicator.style.display = isDirty ? 'inline-flex' : 'none';
    }
    if (this.dom.btnUndo) {
      this.dom.btnUndo.disabled = !this.state.editMode || isUcView || !fn || !this.editStore.canUndo(fn);
    }
    if (this.dom.btnRedo) {
      this.dom.btnRedo.disabled = !this.state.editMode || isUcView || !fn || !this.editStore.canRedo(fn);
    }
    if (this.dom.btnEditMeta) {
      this.dom.btnEditMeta.disabled = !this.state.editMode || isUcView || !fn;
    }
    if (this.dom.btnSaveDiagram) {
      this.dom.btnSaveDiagram.disabled = !fn || !isDirty;
    }
    if (this.dom.btnSaveAll) {
      this.dom.btnSaveAll.style.display = dirtyFiles.length > 1 ? 'inline-flex' : 'none';
      this.dom.btnSaveAll.textContent = `Tout enregistrer (${dirtyFiles.length})`;
    }
  }

  handleEditStoreEvent(evt) {
    if (evt.type === 'change' || evt.type === 'undo' || evt.type === 'redo' || evt.type === 'reload') {
      const idx = this.state.diagrams.findIndex((d) => d.filename === evt.filename);
      if (idx >= 0) {
        this.state.diagrams[idx] = evt.ast;
      } else {
        this.state.diagrams.push(evt.ast);
      }
      if (this.state.activeDiagram?.filename === evt.filename) {
        this.state.activeDiagram = evt.ast;
      }
      this.buildGlobalIndex();
      this.updateRoleOptions();
      this.updateSidebar();
      this.updateEditToolbar();

      if (this.state.activeDiagram?.filename === evt.filename) {
        this.render({ preserveViewport: true });
        if (this.inspector.currentMode === 'node' && this.inspector.currentNodeId) {
          if (evt.ast.nodes[this.inspector.currentNodeId]) {
            this.inspector.show(this.inspector.currentNodeId, this.currentRenderAst, this.state, this.currentUrlMap, { center: false });
          } else {
            this.inspector.hide();
          }
        } else if (this.inspector.currentMode === 'edge' && this.state.selectedEdge) {
          const { src, dst } = this.state.selectedEdge;
          const nextEdge = evt.ast.edges.find((e) => e.src === src && e.dst === dst);
          if (nextEdge) {
            this.inspector.showEdge(nextEdge, evt.ast);
          } else {
            this.state.selectedEdge = null;
            this.inspector.hide();
          }
        } else if (this.inspector.currentMode === 'file') {
          this.inspector.showFileMeta(evt.ast);
        }
      }
    } else if (evt.type === 'create') {
      if (!this.state.diagrams.some((d) => d.filename === evt.filename)) {
        this.state.diagrams.push(evt.ast);
      }
      this.sortDiagramsDeterministically();
      this.buildGlobalIndex();
      this.updateRoleOptions();
      this.updateSidebar();
      this.updateEditToolbar();
    } else if (evt.type === 'save' || evt.type === 'clear') {
      this.updateSidebar();
      this.updateEditToolbar();
    }
  }

  showConfirmModal({ title = 'Confirmation', html = '', buttons = [] } = {}) {
    return new Promise((resolve) => {
      const modal = this.dom.confirmModal;
      if (!modal) {
        resolve('cancel');
        return;
      }

      if (this.dom.confirmModalTitle) {
        this.dom.confirmModalTitle.innerHTML = `<span class="material-symbols-outlined icon-sm" style="color:#f59e0b;">warning</span> ${title}`;
      }
      if (this.dom.confirmModalBody) {
        this.dom.confirmModalBody.innerHTML = html;
      }
      if (this.dom.confirmModalActions) {
        this.dom.confirmModalActions.innerHTML = '';
        buttons.forEach((btn) => {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = `btn-tool ${btn.variant || ''}`;
          el.textContent = btn.label;
          el.addEventListener('click', () => {
            modal.classList.remove('active');
            resolve(btn.value);
          });
          this.dom.confirmModalActions.appendChild(el);
        });
      }

      const closeBtn = document.getElementById('btn-close-confirm');
      if (closeBtn) {
        closeBtn.onclick = () => {
          modal.classList.remove('active');
          resolve('cancel');
        };
      }

      modal.classList.add('active');
    });
  }

  async saveDiagram(filename, { forceOverwrite = false } = {}) {
    const entry = this.editStore.getEntry(filename);
    if (!entry) return false;

    const { errors } = validateDiagram(entry.ast, { sitemapNodes: this.state.sitemapNodes });
    if (errors.length > 0) {
      this.showToast(`Enregistrement bloqué : ${errors.length} erreur(s) structurelle(s).`, 'error');
      this.showDiagnosticsModal();
      return false;
    }

    try {
      const res = await saveDiagramFile({
        dirHandle: this.activeDirHandle,
        desktopDirPath: this.activeDesktopDirPath,
        filename,
        text: entry.currentText,
        originalText: entry.originalText,
        lastModified: entry.lastModified,
        forceOverwrite,
      });

      if (!res.ok && res.reason === 'cancelled') {
        return false;
      }

      if (!res.ok && res.reason === 'conflict') {
        const choice = await this.showConfirmModal({
          title: `Conflit sur disque : ${filename}`,
          html: `
            <p>Le fichier <code>${filename}</code> a été modifié sur disque par un autre outil depuis son chargement.</p>
            <p style="margin-top:8px;color:var(--text-muted);">Voulez-vous écraser la version du disque avec vos modifications, ou recharger le fichier depuis le disque ?</p>
          `,
          buttons: [
            { label: 'Annuler', value: 'cancel' },
            { label: 'Recharger du disque', value: 'reload' },
            { label: 'Écraser', value: 'overwrite', variant: 'danger' },
          ],
        });

        if (choice === 'overwrite') {
          return this.saveDiagram(filename, { forceOverwrite: true });
        }
        if (choice === 'reload') {
          this.editStore.reloadDiagram(filename, res.diskText, res.diskLastModified);
          this.showToast(`Fichier ${filename} rechargé depuis le disque.`);
        }
        return false;
      }

      this.editStore.markSaved(filename, { lastModified: res.lastModified });
      if (res.mode === 'fs') {
        this.showToast(`Enregistré sur disque : ${filename}`);
      } else {
        this.showToast(`Téléchargé (${filename}) — remplacez le fichier dans votre dossier.`);
      }
      return true;
    } catch (err) {
      this.showToast(`Erreur lors de l'enregistrement de ${filename} : ${err.message}`, 'error');
      return false;
    }
  }

  async saveAllDirtyDiagrams() {
    const dirtyFiles = this.editStore.getDirtyFilenames();
    let saved = 0;
    for (const fn of dirtyFiles) {
      const ok = await this.saveDiagram(fn);
      if (ok) saved++;
    }
    if (saved > 0 && dirtyFiles.length > 1) {
      this.showToast(`${saved}/${dirtyFiles.length} fichier(s) enregistré(s).`);
    }
  }

  openNewDiagramModal() {
    const modal = this.dom.newDiagramModal;
    if (!modal) return;
    const projectInput = document.getElementById('new-diag-project');
    if (projectInput && this.state.metadataHeader?.project) {
      projectInput.value = this.state.metadataHeader.project;
    }
    modal.classList.add('active');
  }

  submitNewDiagramForm() {
    const kind = document.getElementById('new-diag-kind')?.value || 'userflow';
    const rawId = (document.getElementById('new-diag-id')?.value || '').trim().replace(/\.mmd$/, '');
    const title = (document.getElementById('new-diag-title')?.value || '').trim();
    const project = (document.getElementById('new-diag-project')?.value || 'PROJECT').trim();
    const uc = (document.getElementById('new-diag-uc')?.value || 'UC-DEFAULT').trim();
    const statut = document.getElementById('new-diag-statut')?.value || 'nominal';

    if (!rawId || !title) {
      this.showToast('Identifiant et titre requis.', 'error');
      return;
    }

    const filename = `${rawId}.mmd`;
    const res = this.editStore.createNewDiagram({
      filename,
      kind,
      id: rawId,
      title,
      project,
      uc,
      statut,
    });

    if (!res.ok) {
      this.showToast(`Impossible de créer ${filename} (${res.reason}).`, 'error');
      return;
    }

    this.dom.newDiagramModal?.classList.remove('active');
    this.dom.newDiagramForm?.reset();
    if (!this.state.editMode) this.state.editMode = true;
    this.switchDiagram(res.ast);
    this.showToast(`Diagramme ${filename} créé.`);
  }

  openFileMetaInspector() {
    const diag = this.state.activeDiagram;
    if (!diag || !this.state.editMode) return;
    if (typeof this.inspector.showFileMeta === 'function') {
      this.inspector.showFileMeta(diag, this.state);
    } else {
      this.showToast('Édition des métadonnées disponible à l’étape suivante.');
    }
  }

  async confirmExternalReferencesIfNeeded(code, filename, actionDesc, confirmLabel) {
    const refs = this.editStore.findExternalReferences(
      code,
      filename,
      this.state.diagrams,
      this.state.metadata,
      this.state.screenSheets
    );

    if (refs.total === 0) return true;

    const items = [
      ...refs.diagrams.map((d) => `<li>Diagramme <code>${d.filename}</code> (nœud <code>${d.nodeId}</code>)</li>`),
      ...(refs.inMetadata ? ['<li>Entrée dans <code>metadata.json</code></li>'] : []),
      ...(refs.hasScreenSheet ? [`<li>Fiche écran <code>screen-${code.replace(/[:@!#]/g, '_')}.md</code></li>`] : []),
    ].join('');

    const choice = await this.showConfirmModal({
      title: `Références détectées pour [${code}]`,
      html: `
        <p>${actionDesc} laissera des références externes non modifiées :</p>
        <ul class="confirm-ref-list">${items}</ul>
      `,
      buttons: [
        { label: 'Annuler', value: 'cancel' },
        { label: confirmLabel, value: 'confirm', variant: 'danger' },
      ],
    });
    return choice === 'confirm';
  }

  async renameNodeCodeWithConfirmation(filename, nodeId, oldCode, nextCode) {
    const ok = await this.confirmExternalReferencesIfNeeded(
      oldCode,
      filename,
      `Renommer <strong>${oldCode}</strong> en <strong>${nextCode}</strong>`,
      'Renommer quand même'
    );
    if (!ok) {
      // Restaure la valeur affichée dans l'inspecteur
      if (this.currentRenderAst) {
        this.inspector.show(nodeId, this.currentRenderAst, this.state, this.currentUrlMap, { center: false });
      }
      return;
    }
    this.editStore.execute(filename, { type: 'updateNode', nodeId, patch: { code: nextCode } }, `Renommer ${oldCode} → ${nextCode}`);
  }

  addChildAndFocus(filename, parentId) {
    const res = this.editStore.addChildNode(filename, parentId);
    if (!res.ok) {
      this.showToast(`Impossible d'ajouter le nœud (${res.reason}).`, 'error');
      return;
    }
    if (this.currentRenderAst?.nodes?.[res.nodeId]) {
      this.inspector.show(res.nodeId, this.currentRenderAst, this.state, this.currentUrlMap, {
        center: false,
        focusField: 'label',
      });
    }
  }

  async deleteNodeWithConfirmation(filename, nodeId) {
    const ast = this.editStore.getAst(filename);
    const node = ast?.nodes?.[nodeId];
    if (!node) return;
    const code = node.code || nodeId;

    const ok = await this.confirmExternalReferencesIfNeeded(
      code,
      filename,
      `Supprimer <strong>${code}</strong>`,
      'Supprimer quand même'
    );
    if (!ok) return;

    const res = this.editStore.execute(filename, { type: 'removeNode', nodeId }, `Supprimer ${code}`);
    if (res.ok) {
      this.inspector.hide();
      this.showToast(`Nœud ${code} supprimé.`);
    }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    window.iaStudio = new IaStudioApp();
  });
}
