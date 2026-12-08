/**
 * Persistance sur disque des fichiers .mmd
 * - Mode principal : File System Access API (Chrome/Edge) avec vérification de permission et détection de conflit
 * - Mode repli : Téléchargement navigateur du fichier .mmd modifié
 */

import { isDesktop, saveProjectDiagram, saveExportFile } from './platform.js';

function utf8ToBase64(str) {
  return btoa(unescape(encodeURIComponent(str)));
}

export async function ensureWritePermission(dirHandle) {
  if (!dirHandle) return false;
  try {
    if (typeof dirHandle.queryPermission === 'function') {
      const current = await dirHandle.queryPermission({ mode: 'readwrite' });
      if (current === 'granted') return true;
    }
    if (typeof dirHandle.requestPermission === 'function') {
      const requested = await dirHandle.requestPermission({ mode: 'readwrite' });
      return requested === 'granted';
    }
    return typeof dirHandle.getFileHandle === 'function';
  } catch (err) {
    return false;
  }
}

export async function checkDiskConflict(dirHandle, filename, expectedLastModified, expectedOriginalText) {
  if (!dirHandle) return { conflict: false, exists: false };
  try {
    const fileHandle = await dirHandle.getFileHandle(filename, { create: false });
    const file = await fileHandle.getFile();
    if (
      expectedLastModified !== null &&
      expectedLastModified !== undefined &&
      file.lastModified !== expectedLastModified
    ) {
      const diskText = await file.text();
      if (diskText !== expectedOriginalText) {
        return {
          conflict: true,
          exists: true,
          diskText,
          diskLastModified: file.lastModified,
        };
      }
    }
    return { conflict: false, exists: true, diskLastModified: file.lastModified };
  } catch (err) {
    if (err?.name === 'NotFoundError') {
      return { conflict: false, exists: false };
    }
    throw err;
  }
}

export async function writeDiagramToDisk(dirHandle, filename, text) {
  const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(text);
  await writable.close();
  const updatedFile = await fileHandle.getFile();
  return {
    ok: true,
    mode: 'fs',
    lastModified: updatedFile?.lastModified ?? Date.now(),
  };
}

export function downloadDiagramFile(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ok: true, mode: 'download' };
}

export async function saveDiagramFile({
  dirHandle = null,
  desktopDirPath = null,
  filename,
  text,
  originalText = '',
  lastModified = null,
  forceOverwrite = false,
  downloadFn = downloadDiagramFile,
} = {}) {
  if (isDesktop()) {
    if (desktopDirPath) {
      return saveProjectDiagram({
        dirPath: desktopDirPath,
        filename,
        text,
        originalText,
        lastModified,
        forceOverwrite,
      });
    }

    const saved = await saveExportFile({
      defaultName: filename,
      filterName: 'Diagramme Mermaid (.mmd)',
      extensions: ['mmd'],
      dataBase64: utf8ToBase64(text),
    });
    if (saved?.saved) {
      return { ok: true, mode: 'fs', lastModified: Date.now() };
    }
    return { ok: false, reason: 'cancelled' };
  }

  if (dirHandle) {
    const granted = await ensureWritePermission(dirHandle);
    if (granted) {
      if (!forceOverwrite && originalText) {
        const check = await checkDiskConflict(dirHandle, filename, lastModified, originalText);
        if (check.conflict) {
          return {
            ok: false,
            reason: 'conflict',
            diskText: check.diskText,
            diskLastModified: check.diskLastModified,
          };
        }
      }
      return writeDiagramToDisk(dirHandle, filename, text);
    }
  }

  return downloadFn(filename, text);
}
