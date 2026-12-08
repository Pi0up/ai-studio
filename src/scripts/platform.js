/**
 * Pont d'abstraction plateforme (Web / HTML standalone vs Desktop Tauri v2).
 * N'importe les modules @tauri-apps/api que lorsque l'application tourne dans Tauri.
 */

let testBridge = null;

export function setDesktopBridgeForTesting(bridge) {
  testBridge = bridge;
}

export function resetDesktopBridgeForTesting() {
  testBridge = null;
}

export function isDesktop() {
  if (testBridge) {
    return typeof testBridge.isDesktop === 'function'
      ? Boolean(testBridge.isDesktop())
      : Boolean(testBridge.enabled ?? true);
  }
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

async function invokeDesktop(cmd, args = {}) {
  if (testBridge?.invoke) {
    return testBridge.invoke(cmd, args);
  }
  if (!isDesktop()) {
    throw new Error(`Commande desktop '${cmd}' appelée hors environnement Tauri.`);
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke(cmd, args);
}

export async function pickProjectFolder() {
  if (!isDesktop()) return null;
  return invokeDesktop('pick_project_dir');
}

export async function readProjectFolder(dirPath) {
  if (!isDesktop()) return null;
  return invokeDesktop('read_project_dir', { path: dirPath });
}

export async function readDroppedPaths(paths) {
  if (!isDesktop()) return null;
  return invokeDesktop('read_dropped_paths', { paths });
}

export async function getStartupPath() {
  if (!isDesktop()) return null;
  return invokeDesktop('get_startup_path');
}

export async function saveExportFile({ defaultName, filterName, extensions, dataBase64 }) {
  if (!isDesktop()) return { saved: false };
  return invokeDesktop('save_export_file', {
    defaultName,
    filterName,
    extensions,
    dataBase64,
  });
}

export async function saveProjectDiagram({
  dirPath,
  filename,
  text,
  originalText = '',
  lastModified = null,
  forceOverwrite = false,
}) {
  if (!isDesktop()) {
    throw new Error('saveProjectDiagram réservé à la version desktop.');
  }
  return invokeDesktop('save_project_diagram', {
    dirPath,
    filename,
    text,
    originalText,
    expectedLastModified: lastModified ?? null,
    forceOverwrite: Boolean(forceOverwrite),
  });
}

export async function setWindowTitle(title) {
  if (!isDesktop()) return;
  if (testBridge?.setWindowTitle) {
    return testBridge.setWindowTitle(title);
  }
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setTitle(title);
  } catch (err) {
    console.warn('Impossible de mettre à jour le titre de fenêtre:', err);
  }
}

export async function openExternalUrl(url) {
  if (!url) return;
  if (isDesktop()) {
    return invokeDesktop('open_external_url', { url });
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export async function checkForUpdate() {
  if (!isDesktop()) {
    return { available: false };
  }
  return invokeDesktop('check_for_update');
}

export async function installUpdate(projectPath = null) {
  if (!isDesktop()) {
    throw new Error('Auto-mise à jour disponible uniquement en version desktop.');
  }
  return invokeDesktop('install_update', {
    projectPath: projectPath || null,
  });
}

/**
 * Souscrit aux événements natifs Tauri (menu OS, drag-drop, ouverture fichier/dossier, progression MAJ).
 * @returns {Promise<() => void>} Fonction de désabonnement
 */
export async function subscribeDesktopEvents({
  onMenuAction,
  onFileDrop,
  onOpenPath,
  onUpdateProgress,
} = {}) {
  if (!isDesktop()) {
    return () => {};
  }
  if (testBridge?.subscribeDesktopEvents) {
    return testBridge.subscribeDesktopEvents({
      onMenuAction,
      onFileDrop,
      onOpenPath,
      onUpdateProgress,
    });
  }

  const unlisteners = [];
  const { listen } = await import('@tauri-apps/api/event');

  if (onMenuAction) {
    unlisteners.push(
      await listen('menu-action', (event) => {
        if (event?.payload) onMenuAction(event.payload);
      })
    );
  }

  if (onOpenPath) {
    unlisteners.push(
      await listen('open-project-path', (event) => {
        if (event?.payload) onOpenPath(event.payload);
      })
    );
  }

  if (onUpdateProgress) {
    unlisteners.push(
      await listen('update-progress', (event) => {
        if (event?.payload) onUpdateProgress(event.payload);
      })
    );
  }

  if (onFileDrop) {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview');
    unlisteners.push(
      await getCurrentWebview().onDragDropEvent((event) => {
        const type = event?.payload?.type;
        if (type === 'enter' || type === 'over') {
          document.body?.classList.add('drag-active');
        } else if (type === 'leave') {
          document.body?.classList.remove('drag-active');
        } else if (type === 'drop') {
          document.body?.classList.remove('drag-active');
          const paths = event?.payload?.paths;
          if (Array.isArray(paths) && paths.length > 0) {
            onFileDrop(paths);
          }
        }
      })
    );
  }

  return () => {
    unlisteners.forEach((fn) => {
      try {
        if (typeof fn === 'function') fn();
      } catch (_) {}
    });
  };
}
