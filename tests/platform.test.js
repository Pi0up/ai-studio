import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  isDesktop,
  pickProjectFolder,
  readProjectFolder,
  saveExportFile,
  getStartupPath,
  saveProjectDiagram,
  setDesktopBridgeForTesting,
  resetDesktopBridgeForTesting,
} from '../src/scripts/platform.js';
import { DesktopUpdater, formatBytes, formatReleaseNotesHtml } from '../src/scripts/updater.js';
import {
  initSidebarFooter,
  GITHUB_REPO_URL,
  GITHUB_LICENSE_URL,
  getReleaseUrl,
} from '../src/scripts/app.js';
import { syncDesktopVersion } from '../scripts/sync-desktop-version.mjs';
import { buildUpdateManifest } from '../scripts/generate-update-manifest.mjs';

function createFakeDom() {
  const makeEl = () => {
    const classes = new Set();
    const listeners = {};
    return {
      hidden: false,
      disabled: false,
      textContent: '',
      innerHTML: '',
      title: '',
      style: {},
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
        toggle: (c, force) => {
          const next = typeof force === 'boolean' ? force : !classes.has(c);
          if (next) classes.add(c);
          else classes.delete(c);
          return next;
        },
      },
      addEventListener: (evt, fn) => {
        listeners[evt] = listeners[evt] || [];
        listeners[evt].push(fn);
      },
      click: () => {
        (listeners.click || []).forEach((fn) => fn({ stopPropagation: () => {} }));
      },
      contains: () => false,
    };
  };

  return {
    updateWidget: Object.assign(makeEl(), { hidden: true }),
    updateBtn: makeEl(),
    updateBtnLabel: makeEl(),
    updatePopover: makeEl(),
    updateCloseBtn: makeEl(),
    updateVersionRange: makeEl(),
    updateSizeLabel: makeEl(),
    updateNotes: makeEl(),
    updateProgress: Object.assign(makeEl(), { hidden: true }),
    updateProgressFill: makeEl(),
    updateProgressText: makeEl(),
    updateError: Object.assign(makeEl(), { hidden: true }),
    updateInstallBtn: makeEl(),
    updateOpenUrlBtn: makeEl(),
  };
}

describe('Platform Bridge (Web vs Desktop Tauri)', () => {
  beforeEach(() => {
    resetDesktopBridgeForTesting();
    delete globalThis.window;
  });

  afterEach(() => {
    resetDesktopBridgeForTesting();
    delete globalThis.window;
  });

  it('détecte false hors environnement Tauri et true quand __TAURI_INTERNALS__ est présent', () => {
    expect(isDesktop()).toBe(false);
    globalThis.window = { __TAURI_INTERNALS__: {} };
    expect(isDesktop()).toBe(true);
  });

  it('délègue les appels natifs au pont Tauri lorsqu’il est actif', async () => {
    const calls = [];
    setDesktopBridgeForTesting({
      enabled: true,
      invoke: async (cmd, args) => {
        calls.push({ cmd, args });
        if (cmd === 'pick_project_dir') return { path: 'C:/proj', name: 'proj' };
        if (cmd === 'read_project_dir') return { dirPath: args.path, diagrams: [], metadataFiles: [], screenSheets: [] };
        if (cmd === 'get_startup_path') return 'C:/startup';
        if (cmd === 'save_export_file') return { saved: true, path: 'C:/out.svg' };
        if (cmd === 'save_project_diagram') return { ok: true, mode: 'fs', lastModified: 1234 };
        return null;
      },
    });

    expect(isDesktop()).toBe(true);
    expect(await pickProjectFolder()).toEqual({ path: 'C:/proj', name: 'proj' });
    expect((await readProjectFolder('C:/proj')).dirPath).toBe('C:/proj');
    expect(await getStartupPath()).toBe('C:/startup');
    expect(
      await saveExportFile({
        defaultName: 'test.svg',
        filterName: 'SVG',
        extensions: ['svg'],
        dataBase64: 'PHN2Zz48L3N2Zz4=',
      })
    ).toEqual({ saved: true, path: 'C:/out.svg' });
    expect(
      await saveProjectDiagram({
        dirPath: 'C:/proj',
        filename: 'sitemap.mmd',
        text: 'flowchart TD',
        originalText: 'OLD',
        lastModified: 1000,
        forceOverwrite: false,
      })
    ).toEqual({ ok: true, mode: 'fs', lastModified: 1234 });
    expect(calls.map((c) => c.cmd)).toEqual([
      'pick_project_dir',
      'read_project_dir',
      'get_startup_path',
      'save_export_file',
      'save_project_diagram',
    ]);
  });
});

describe('DesktopUpdater (UI & cycle de mise à jour)', () => {
  it('formate correctement les tailles et les notes Markdown sans injection HTML', () => {
    expect(formatBytes(0)).toBe('');
    expect(formatBytes(512 * 1024)).toBe('512 Ko');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10.0 Mo');

    const html = formatReleaseNotesHtml('### Nouveautés\n- <script>alert(1)</script>\nParagraphe');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('update-notes-heading');
    expect(html).toContain('update-notes-list');
  });

  it('reste masqué quand à jour et notifie uniquement en vérification manuelle', async () => {
    const dom = createFakeDom();
    const toasts = [];
    const updater = new DesktopUpdater({
      dom,
      showToast: (msg, type) => toasts.push({ msg, type }),
      platform: {
        isDesktop: () => true,
        checkForUpdate: async () => ({ available: false, currentVersion: '1.3.0' }),
        installUpdate: async () => {},
        openExternalUrl: async () => {},
      },
    });

    await updater.checkNow({ interactive: false });
    expect(dom.updateWidget.hidden).toBe(true);
    expect(toasts).toHaveLength(0);

    await updater.checkNow({ interactive: true });
    expect(dom.updateWidget.hidden).toBe(true);
    expect(toasts[0].msg).toContain('1.3.0');
  });

  it('ignore silencieusement les erreurs réseau en arrière-plan', async () => {
    const dom = createFakeDom();
    const toasts = [];
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

    const updater = new DesktopUpdater({
      dom,
      showToast: (msg, type) => toasts.push({ msg, type }),
      platform: {
        isDesktop: () => true,
        checkForUpdate: async () => {
          throw new Error('offline');
        },
        installUpdate: async () => {},
        openExternalUrl: async () => {},
      },
    });

    await updater.checkNow({ interactive: false });
    expect(dom.updateWidget.hidden).toBe(true);
    expect(toasts).toHaveLength(0);

    await updater.checkNow({ interactive: true });
    expect(toasts).toHaveLength(1);
    expect(toasts[0].type).toBe('error');

    debugSpy.mockRestore();
  });

  it('affiche le bouton en haut à droite, suit la progression et gère les erreurs d’installation', async () => {
    const dom = createFakeDom();
    const updater = new DesktopUpdater({
      dom,
      getCurrentProjectPath: () => 'C:/workspace/eco-stays',
      platform: {
        isDesktop: () => true,
        checkForUpdate: async () => ({
          available: true,
          currentVersion: '1.3.0',
          latestVersion: '1.4.0',
          notes: '- Export natif',
          size: 10485760,
          releaseUrl: 'https://github.com/Pi0up/ai-studio/releases/tag/v1.4.0',
        }),
        installUpdate: async () => {
          updater.handleProgress({ downloaded: 5242880, total: 10485760, percent: 50 });
          expect(dom.updateBtnLabel.textContent).toBe('Téléchargement… 50%');
          expect(dom.updateProgressFill.style.width).toBe('50%');
          throw new Error('Droits insuffisants');
        },
        openExternalUrl: async () => {},
      },
    });

    await updater.checkNow({ interactive: false });
    expect(dom.updateWidget.hidden).toBe(false);
    expect(dom.updateBtnLabel.textContent).toBe('Mise à jour v1.4.0');
    expect(dom.updateVersionRange.textContent).toBe('v1.3.0 → v1.4.0');
    expect(dom.updateSizeLabel.textContent).toBe('10.0 Mo');

    await updater.installNow();
    expect(dom.updateError.hidden).toBe(false);
    expect(dom.updateError.textContent).toContain('Droits insuffisants');
    expect(dom.updateInstallBtn.disabled).toBe(false);
  });
});

describe('Scripts Desktop (sync-desktop-version & generate-update-manifest)', () => {
  it('synchronise package.json -> tauri.conf.json, Cargo.toml et Cargo.lock', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-studio-sync-'));
    fs.mkdirSync(path.join(tmpRoot, 'src-tauri'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'package.json'), JSON.stringify({ version: '1.4.0' }));
    fs.writeFileSync(
      path.join(tmpRoot, 'src-tauri', 'tauri.conf.json'),
      JSON.stringify({ version: '1.3.0', productName: 'Test' })
    );
    fs.writeFileSync(
      path.join(tmpRoot, 'src-tauri', 'Cargo.toml'),
      '[package]\nname = "information-architecture-studio"\nversion = "1.3.0"\n\n[dependencies]\nserde = "1"\n'
    );
    fs.writeFileSync(
      path.join(tmpRoot, 'src-tauri', 'Cargo.lock'),
      '[[package]]\nname = "information-architecture-studio"\nversion = "1.3.0"\n'
    );

    const synced = syncDesktopVersion({ rootDir: tmpRoot });
    expect(synced).toBe('1.4.0');

    const conf = JSON.parse(fs.readFileSync(path.join(tmpRoot, 'src-tauri', 'tauri.conf.json'), 'utf8'));
    expect(conf.version).toBe('1.4.0');

    const cargo = fs.readFileSync(path.join(tmpRoot, 'src-tauri', 'Cargo.toml'), 'utf8');
    expect(cargo).toContain('version = "1.4.0"');

    const lock = fs.readFileSync(path.join(tmpRoot, 'src-tauri', 'Cargo.lock'), 'utf8');
    expect(lock).toContain('version = "1.4.0"');

    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('construit un manifeste latest.json valide pour toutes les plateformes', () => {
    const manifest = buildUpdateManifest({
      version: '1.4.0',
      repo: 'Pi0up/ai-studio',
      tag: 'v1.4.0',
      notes: '## Features\n- Desktop app',
      pubDate: '2026-12-07T16:00:00Z',
      platformEntries: [
        {
          platform: 'windows-x86_64',
          filename: 'Information-Architecture-Studio-v1.4.0-windows-x64.exe',
          sha256: 'ABCDEF0123456789'.repeat(4),
          size: 12000000,
        },
        {
          platform: 'darwin-aarch64',
          filename: 'Information-Architecture-Studio-v1.4.0-macos-arm64.app.zip',
          sha256: '1234567890ABCDEF'.repeat(4),
          size: 11000000,
        },
      ],
    });

    expect(manifest.version).toBe('1.4.0');
    expect(manifest.pub_date).toBe('2026-12-07T16:00:00Z');
    expect(manifest.platforms['windows-x86_64'].url).toBe(
      'https://github.com/Pi0up/ai-studio/releases/download/v1.4.0/Information-Architecture-Studio-v1.4.0-windows-x64.exe'
    );
    expect(manifest.platforms['windows-x86_64'].sha256).toBe('abcdef0123456789'.repeat(4));
    expect(manifest.platforms['darwin-aarch64'].size).toBe(11000000);
  });
});

function createFooterMockDom() {
  const makeEl = () => {
    const classes = new Set();
    const attrs = {};
    const listeners = {};
    return {
      href: '',
      textContent: '',
      title: '',
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => {
        attrs[k] = v;
      },
      getAttribute: (k) => attrs[k],
      addEventListener: (evt, fn) => {
        listeners[evt] = listeners[evt] || [];
        listeners[evt].push(fn);
      },
      triggerClick: () => {
        const event = {
          defaultPrevented: false,
          preventDefault() {
            this.defaultPrevented = true;
          },
        };
        (listeners.click || []).forEach((fn) => fn(event));
        return event;
      },
    };
  };

  return {
    body: makeEl(),
    dom: {
      sidebarGithubLink: makeEl(),
      sidebarLicenseLink: makeEl(),
      sidebarAppVersion: makeEl(),
    },
  };
}

describe('Sidebar Footer (Web vs Desktop Tauri)', () => {
  it('configure les liens web standards sans masquer le header en mode Web', () => {
    const { body, dom } = createFooterMockDom();
    const onOpenExternalUrl = vi.fn();
    const onCheckUpdates = vi.fn();

    initSidebarFooter({
      dom,
      body,
      isDesktopMode: false,
      version: '1.5.0',
      license: 'GPL-3.0',
      onOpenExternalUrl,
      onCheckUpdates,
    });

    expect(body.classList.contains('is-desktop')).toBe(false);
    expect(dom.sidebarGithubLink.href).toBe(GITHUB_REPO_URL);
    expect(dom.sidebarLicenseLink.href).toBe(GITHUB_LICENSE_URL);
    expect(dom.sidebarLicenseLink.textContent).toBe('GPL-3.0');
    expect(dom.sidebarAppVersion.textContent).toBe('v1.5.0');
    expect(dom.sidebarAppVersion.href).toBe(getReleaseUrl('1.5.0'));

    expect(dom.sidebarGithubLink.triggerClick().defaultPrevented).toBe(false);
    expect(dom.sidebarLicenseLink.triggerClick().defaultPrevented).toBe(false);
    expect(dom.sidebarAppVersion.triggerClick().defaultPrevented).toBe(false);
    expect(onOpenExternalUrl).not.toHaveBeenCalled();
    expect(onCheckUpdates).not.toHaveBeenCalled();
  });

  it('ajoute is-desktop et intercepte GitHub, Licence et Version en mode Desktop Tauri', () => {
    const { body, dom } = createFooterMockDom();
    const onOpenExternalUrl = vi.fn();
    const onCheckUpdates = vi.fn();

    initSidebarFooter({
      dom,
      body,
      isDesktopMode: true,
      version: '1.5.0',
      license: 'GPL-3.0',
      onOpenExternalUrl,
      onCheckUpdates,
    });

    expect(body.classList.contains('is-desktop')).toBe(true);
    expect(dom.sidebarAppVersion.getAttribute('role')).toBe('button');

    const ghEvt = dom.sidebarGithubLink.triggerClick();
    expect(ghEvt.defaultPrevented).toBe(true);
    expect(onOpenExternalUrl).toHaveBeenCalledWith(GITHUB_REPO_URL);

    const licEvt = dom.sidebarLicenseLink.triggerClick();
    expect(licEvt.defaultPrevented).toBe(true);
    expect(onOpenExternalUrl).toHaveBeenCalledWith(GITHUB_LICENSE_URL);

    const verEvt = dom.sidebarAppVersion.triggerClick();
    expect(verEvt.defaultPrevented).toBe(true);
    expect(onCheckUpdates).toHaveBeenCalledTimes(1);
  });
});
