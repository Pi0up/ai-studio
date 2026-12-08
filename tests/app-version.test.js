import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  APP_VERSION,
  APP_LICENSE,
  GITHUB_REPO_URL,
  GITHUB_LICENSE_URL,
  getReleaseUrl,
} from '../src/scripts/app.js';

describe('App Version, License & Sidebar Footer', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));

  it('fournit une version d application valide qui respecte SemVer', () => {
    expect(APP_VERSION).toBeDefined();
    expect(typeof APP_VERSION).toBe('string');
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('correspond à la version et à la licence déclarées dans package.json par défaut', () => {
    expect(APP_VERSION).toBe(pkg.version);
    expect(pkg.license).toBe('GPL-3.0');
    expect(APP_LICENSE).toBe(pkg.license);
    expect(getReleaseUrl(pkg.version)).toBe(`${GITHUB_REPO_URL}/releases/tag/v${pkg.version}`);
    expect(GITHUB_LICENSE_URL).toBe(`${GITHUB_REPO_URL}/blob/main/LICENSE`);
  });

  it('déplace la version et le bouton thème hors du header vers le footer de la sidebar', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../src/index.html'), 'utf8');

    const headerMatch = html.match(/<div class="sidebar-header">([\s\S]*?)<\/div>\s*<div class="folder-controls">/);
    expect(headerMatch).toBeTruthy();
    expect(headerMatch[1]).not.toContain('id="sidebar-app-version"');
    expect(headerMatch[1]).not.toContain('id="btn-theme"');
    expect(headerMatch[1]).not.toContain('id="sidebar-meta-badge"');

    const footerMatch = html.match(/<footer class="sidebar-footer" id="sidebar-footer">([\s\S]*?)<\/footer>/);
    expect(footerMatch).toBeTruthy();
    const footerHtml = footerMatch[1];

    const versionIds = footerHtml.match(/id="sidebar-app-version"/g) || [];
    expect(versionIds.length).toBe(1);
    expect(footerHtml).toContain('id="sidebar-github-link"');
    expect(footerHtml).toContain(`href="${GITHUB_REPO_URL}"`);
    expect(footerHtml).toContain('<svg class="github-icon"');
    expect(footerHtml).toContain('id="sidebar-license-link"');
    expect(footerHtml).toContain(`href="${GITHUB_LICENSE_URL}"`);
    expect(footerHtml).toContain('__APP_LICENSE__');
    expect(footerHtml).toContain('releases/tag/v__APP_VERSION__');
    expect(footerHtml).toContain('id="btn-theme"');
  });

  it('masque le header de la sidebar en mode Desktop Tauri via CSS', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../src/styles/layout.css'), 'utf8');
    expect(css).toMatch(/body\.is-desktop\s+\.sidebar-header\s*\{[\s\S]*?display:\s*none;/);
    expect(css).toContain('.sidebar-footer');
  });

  it('génère un bundle dist avec la version et la licence injectées dans le footer', () => {
    const distPath = path.resolve(__dirname, '../dist/index.html');
    if (fs.existsSync(distPath)) {
      const html = fs.readFileSync(distPath, 'utf8');
      expect(html).toContain(`v${pkg.version}`);
      expect(html).toContain(pkg.license);
      expect(html).toContain('id="sidebar-footer"');
      expect(html).toContain('id="sidebar-app-version"');
      expect(html).not.toContain('__APP_VERSION__');
      expect(html).not.toContain('__APP_LICENSE__');
      expect(html).not.toContain('id="sidebar-meta-badge"');
    }
  });
});
