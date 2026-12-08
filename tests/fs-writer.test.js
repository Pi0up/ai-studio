import { describe, it, expect, vi } from 'vitest';
import {
  ensureWritePermission,
  checkDiskConflict,
  saveDiagramFile,
} from '../src/scripts/fs-writer.js';

function createMockDirHandle({
  files = {},
  queryPerm = 'granted',
  requestPerm = 'granted',
} = {}) {
  const store = new Map(
    Object.entries(files).map(([name, info]) => [
      name,
      { text: info.text, lastModified: info.lastModified },
    ])
  );

  return {
    store,
    queryPermission: vi.fn(async () => queryPerm),
    requestPermission: vi.fn(async () => requestPerm),
    getFileHandle: vi.fn(async (name, opts = {}) => {
      if (!store.has(name)) {
        if (!opts.create) {
          const err = new Error('Not found');
          err.name = 'NotFoundError';
          throw err;
        }
        store.set(name, { text: '', lastModified: Date.now() });
      }
      return {
        getFile: async () => {
          const entry = store.get(name);
          return {
            lastModified: entry.lastModified,
            text: async () => entry.text,
          };
        },
        createWritable: async () => {
          let buf = '';
          return {
            write: async (data) => {
              buf += data;
            },
            close: async () => {
              const prev = store.get(name)?.lastModified || 0;
              store.set(name, { text: buf, lastModified: prev + 100 });
            },
          };
        },
      };
    }),
  };
}

describe('FS Writer — Persistance disque et gestion des conflits', () => {
  it('écrit directement sur disque via File System Access quand aucune modification externe n a eu lieu', async () => {
    const dir = createMockDirHandle({
      files: { 'sm.mmd': { text: 'OLD', lastModified: 1000 } },
    });

    const res = await saveDiagramFile({
      dirHandle: dir,
      filename: 'sm.mmd',
      text: 'NEW',
      originalText: 'OLD',
      lastModified: 1000,
    });

    expect(res.ok).toBe(true);
    expect(res.mode).toBe('fs');
    expect(dir.store.get('sm.mmd').text).toBe('NEW');
    expect(res.lastModified).toBe(1100);
  });

  it('détecte un conflit si le fichier sur disque a été modifié par un autre outil', async () => {
    const dir = createMockDirHandle({
      files: { 'sm.mmd': { text: 'EXTERNAL_EDIT', lastModified: 2000 } },
    });

    const check = await checkDiskConflict(dir, 'sm.mmd', 1000, 'ORIGINAL');
    expect(check.conflict).toBe(true);
    expect(check.diskText).toBe('EXTERNAL_EDIT');

    const res = await saveDiagramFile({
      dirHandle: dir,
      filename: 'sm.mmd',
      text: 'STUDIO_EDIT',
      originalText: 'ORIGINAL',
      lastModified: 1000,
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('conflict');
    expect(dir.store.get('sm.mmd').text).toBe('EXTERNAL_EDIT');

    const forced = await saveDiagramFile({
      dirHandle: dir,
      filename: 'sm.mmd',
      text: 'STUDIO_EDIT',
      originalText: 'ORIGINAL',
      lastModified: 1000,
      forceOverwrite: true,
    });
    expect(forced.ok).toBe(true);
    expect(dir.store.get('sm.mmd').text).toBe('STUDIO_EDIT');
  });

  it('crée un nouveau fichier sur disque même s il n existait pas encore', async () => {
    const dir = createMockDirHandle({ files: {} });

    const res = await saveDiagramFile({
      dirHandle: dir,
      filename: 'PF-NEW.mmd',
      text: '%%@file id=PF-NEW',
      originalText: '',
      lastModified: null,
    });

    expect(res.ok).toBe(true);
    expect(res.mode).toBe('fs');
    expect(dir.store.get('PF-NEW.mmd').text).toBe('%%@file id=PF-NEW');
  });

  it('bascule sur le téléchargement si la permission est refusée ou si dirHandle est absent', async () => {
    const dir = createMockDirHandle({ queryPerm: 'prompt', requestPerm: 'denied' });
    expect(await ensureWritePermission(dir)).toBe(false);

    const downloadSpy = vi.fn(() => ({ ok: true, mode: 'download' }));
    const res1 = await saveDiagramFile({
      dirHandle: dir,
      filename: 'sm.mmd',
      text: 'DATA',
      downloadFn: downloadSpy,
    });
    expect(res1.mode).toBe('download');
    expect(downloadSpy).toHaveBeenCalledWith('sm.mmd', 'DATA');

    const res2 = await saveDiagramFile({
      dirHandle: null,
      filename: 'sm2.mmd',
      text: 'DATA2',
      downloadFn: downloadSpy,
    });
    expect(res2.mode).toBe('download');
    expect(downloadSpy).toHaveBeenCalledWith('sm2.mmd', 'DATA2');
  });
});
