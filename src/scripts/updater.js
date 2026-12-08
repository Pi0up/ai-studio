/**
 * Contrôleur de mise à jour intégrée (Desktop Tauri uniquement).
 * Affiche un bouton pill discret en haut à droite façon Antigravity lorsque
 * qu'une nouvelle version est disponible sur GitHub Releases.
 */

import * as defaultPlatform from './platform.js';

const STARTUP_CHECK_DELAY_MS = 3000;
const PERIODIC_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 heures

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatBytes(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num < 1024 * 1024) {
    return `${Math.max(1, Math.round(num / 1024))} Ko`;
  }
  return `${(num / (1024 * 1024)).toFixed(1)} Mo`;
}

export function formatReleaseNotesHtml(notes) {
  const raw = (notes || '').trim();
  if (!raw) {
    return '<p class="update-notes-empty">Consultez GitHub Releases pour le détail des changements.</p>';
  }

  const lines = raw.split(/\r?\n/).slice(0, 40);
  const parts = [];
  let inList = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (inList) {
        parts.push('</ul>');
        inList = false;
      }
      continue;
    }

    if (/^#{1,4}\s+/.test(trimmed)) {
      if (inList) {
        parts.push('</ul>');
        inList = false;
      }
      const title = escapeHtml(trimmed.replace(/^#{1,4}\s+/, ''));
      parts.push(`<div class="update-notes-heading">${title}</div>`);
    } else if (/^[-*]\s+/.test(trimmed)) {
      if (!inList) {
        parts.push('<ul class="update-notes-list">');
        inList = true;
      }
      const item = escapeHtml(trimmed.replace(/^[-*]\s+/, ''));
      parts.push(`<li>${item}</li>`);
    } else {
      if (inList) {
        parts.push('</ul>');
        inList = false;
      }
      parts.push(`<p>${escapeHtml(trimmed)}</p>`);
    }
  }

  if (inList) {
    parts.push('</ul>');
  }

  return parts.join('');
}

export class DesktopUpdater {
  constructor({
    dom = {},
    getCurrentProjectPath = () => null,
    showToast = () => {},
    platform = defaultPlatform,
  } = {}) {
    this.dom = dom;
    this.getCurrentProjectPath = getCurrentProjectPath;
    this.showToast = showToast;
    this.platform = platform;

    this.state = 'idle'; // idle | checking | available | downloading | installing | error
    this.updateInfo = null;
    this.isChecking = false;
    this.startupTimer = null;
    this.periodicTimer = null;

    this.bindEvents();
  }

  bindEvents() {
    this.dom.updateBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.togglePopover();
    });

    this.dom.updateCloseBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closePopover();
    });

    this.dom.updateInstallBtn?.addEventListener('click', () => {
      this.installNow();
    });

    this.dom.updateOpenUrlBtn?.addEventListener('click', () => {
      const url = this.updateInfo?.releaseUrl || 'https://github.com/Pi0up/ai-studio/releases/latest';
      this.platform.openExternalUrl(url);
    });

    if (typeof window !== 'undefined' && window.addEventListener) {
      this._outsideClickHandler = (e) => {
        if (!this.dom.updateWidget || !this.dom.updatePopover?.classList.contains('open')) return;
        if (!this.dom.updateWidget.contains(e.target)) {
          this.closePopover();
        }
      };
      window.addEventListener('click', this._outsideClickHandler);
    }
  }

  start() {
    if (!this.platform.isDesktop()) return;
    this.stop();

    this.startupTimer = setTimeout(() => {
      this.checkNow({ interactive: false });
    }, STARTUP_CHECK_DELAY_MS);

    this.periodicTimer = setInterval(() => {
      this.checkNow({ interactive: false });
    }, PERIODIC_CHECK_INTERVAL_MS);
  }

  stop() {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }

  destroy() {
    this.stop();
    if (typeof window !== 'undefined' && this._outsideClickHandler) {
      window.removeEventListener('click', this._outsideClickHandler);
    }
  }

  togglePopover(force) {
    if (!this.dom.updatePopover) return;
    const shouldOpen = typeof force === 'boolean'
      ? force
      : !this.dom.updatePopover.classList.contains('open');
    this.dom.updatePopover.classList.toggle('open', shouldOpen);
  }

  openPopover() {
    this.togglePopover(true);
  }

  closePopover() {
    this.togglePopover(false);
  }

  async checkNow({ interactive = false } = {}) {
    if (!this.platform.isDesktop()) {
      if (interactive) {
        this.showToast('Les mises à jour intégrées sont réservées à la version desktop.', 'info');
      }
      return null;
    }

    if (this.isChecking || this.state === 'downloading' || this.state === 'installing') {
      if (interactive && this.updateInfo) {
        this.openPopover();
      }
      return this.updateInfo;
    }

    this.isChecking = true;
    const prevState = this.state;
    this.state = 'checking';

    try {
      const res = await this.platform.checkForUpdate();
      if (res?.available) {
        this.updateInfo = res;
        this.state = 'available';
        this.renderAvailableState(res);
        if (interactive) {
          this.openPopover();
        }
      } else {
        this.state = 'idle';
        if (this.dom.updateWidget) {
          this.dom.updateWidget.hidden = true;
        }
        if (interactive) {
          const ver = res?.currentVersion ? ` (v${res.currentVersion})` : '';
          this.showToast(`Vous disposez déjà de la dernière version${ver}.`, 'info');
        }
      }
      return res;
    } catch (err) {
      this.state = prevState === 'available' ? 'available' : 'idle';
      if (interactive) {
        this.showToast(`Impossible de vérifier les mises à jour : ${err?.message || err}`, 'error');
      } else {
        console.debug('Vérification de mise à jour ignorée (hors-ligne ou réseau indisponible):', err);
      }
      return null;
    } finally {
      this.isChecking = false;
    }
  }

  renderAvailableState(info) {
    if (!this.dom.updateWidget) return;
    this.dom.updateWidget.hidden = false;

    if (this.dom.updateBtnLabel) {
      this.dom.updateBtnLabel.textContent = `Mise à jour v${info.latestVersion}`;
    }
    if (this.dom.updateBtn) {
      this.dom.updateBtn.title = `Version v${info.latestVersion} disponible — cliquer pour installer`;
      this.dom.updateBtn.disabled = false;
    }
    if (this.dom.updateVersionRange) {
      this.dom.updateVersionRange.textContent = `v${info.currentVersion} → v${info.latestVersion}`;
    }
    if (this.dom.updateSizeLabel) {
      this.dom.updateSizeLabel.textContent = formatBytes(info.size);
    }
    if (this.dom.updateNotes) {
      this.dom.updateNotes.innerHTML = formatReleaseNotesHtml(info.notes);
    }
    if (this.dom.updateProgress) {
      this.dom.updateProgress.hidden = true;
    }
    if (this.dom.updateError) {
      this.dom.updateError.hidden = true;
      this.dom.updateError.textContent = '';
    }
    if (this.dom.updateInstallBtn) {
      this.dom.updateInstallBtn.disabled = false;
      this.dom.updateInstallBtn.textContent = '';
      this.dom.updateInstallBtn.innerHTML =
        '<span class="material-symbols-outlined icon-sm">download</span> Installer et redémarrer';
    }
  }

  handleProgress(progress = {}) {
    if (this.state !== 'downloading' && this.state !== 'installing') return;
    const pct = Math.max(0, Math.min(100, Math.round(Number(progress.percent) || 0)));

    if (this.dom.updateBtnLabel) {
      this.dom.updateBtnLabel.textContent = pct >= 100
        ? 'Installation…'
        : `Téléchargement… ${pct}%`;
    }
    if (this.dom.updateProgress) {
      this.dom.updateProgress.hidden = false;
    }
    if (this.dom.updateProgressFill) {
      this.dom.updateProgressFill.style.width = `${pct}%`;
    }
    if (this.dom.updateProgressText) {
      const dl = formatBytes(progress.downloaded);
      const tot = formatBytes(progress.total);
      this.dom.updateProgressText.textContent = tot
        ? `Téléchargement : ${dl} / ${tot} (${pct}%)`
        : `Téléchargement : ${pct}%`;
    }

    if (pct >= 100) {
      this.state = 'installing';
      if (this.dom.updateProgressText) {
        this.dom.updateProgressText.textContent = 'Vérification SHA-256 et installation…';
      }
    }
  }

  async installNow() {
    if (!this.platform.isDesktop() || !this.updateInfo) return;
    if (this.state === 'downloading' || this.state === 'installing') return;

    this.state = 'downloading';
    if (this.dom.updateError) {
      this.dom.updateError.hidden = true;
      this.dom.updateError.textContent = '';
    }
    if (this.dom.updateProgress) {
      this.dom.updateProgress.hidden = false;
    }
    if (this.dom.updateProgressFill) {
      this.dom.updateProgressFill.style.width = '0%';
    }
    if (this.dom.updateProgressText) {
      this.dom.updateProgressText.textContent = 'Préparation du téléchargement…';
    }
    if (this.dom.updateBtnLabel) {
      this.dom.updateBtnLabel.textContent = 'Téléchargement… 0%';
    }
    if (this.dom.updateInstallBtn) {
      this.dom.updateInstallBtn.disabled = true;
    }

    try {
      await this.platform.installUpdate(this.getCurrentProjectPath());
    } catch (err) {
      this.state = 'error';
      const msg = err?.message || String(err);
      if (this.dom.updateError) {
        this.dom.updateError.hidden = false;
        this.dom.updateError.textContent = msg;
      }
      if (this.dom.updateProgress) {
        this.dom.updateProgress.hidden = true;
      }
      if (this.dom.updateBtnLabel) {
        this.dom.updateBtnLabel.textContent = `Mise à jour v${this.updateInfo.latestVersion}`;
      }
      if (this.dom.updateInstallBtn) {
        this.dom.updateInstallBtn.disabled = false;
        this.dom.updateInstallBtn.innerHTML =
          '<span class="material-symbols-outlined icon-sm">refresh</span> Réessayer';
      }
    }
  }
}
