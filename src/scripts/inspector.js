/**
 * Panneau d'Inspection Modal Interactif (Spec v1.3 — Points 5, 7, 14)
 * En mode lecture : affiche parent, enfants, URL relative/absolue et navigation croisée.
 * En mode édition : affiche des formulaires guidés par la spec pour nœuds, liens et métadonnées %%@file.
 */

import { SPEC_VOCABULARY } from './validate.js';

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class NodeInspector {
  constructor(dom, panZoomEngine, callbacks = {}) {
    this.dom = dom;
    this.panZoom = panZoomEngine;
    this.callbacks = callbacks;
    this.currentNodeId = null;
    this.currentMode = null;
  }

  show(nodeId, ast, state, urlMap, options = {}) {
    const node = ast.nodes[nodeId];
    if (!node) return;

    const { center = true, focusField = null } = options;
    this.currentNodeId = nodeId;
    this.currentMode = 'node';

    this.dom.inspectorModal.classList.add('active');

    this.dom.svgWrapper.querySelectorAll('.dg-card').forEach((c) => c.classList.remove('selected'));
    this.dom.svgWrapper.querySelectorAll('.dg-edge-editable').forEach((c) => c.classList.remove('selected'));
    const cardEl = this.dom.svgWrapper.querySelector(`[data-id="${nodeId}"]`);
    if (cardEl) cardEl.classList.add('selected');

    if (center) {
      this.panZoom.centerOnNode(nodeId);
    }

    if (state.editMode && ast.meta?.kind !== 'uc') {
      this.renderNodeEditForm(nodeId, node, ast, state, urlMap, focusField);
      return;
    }

    this.renderReadOnlyNode(nodeId, node, ast, state, urlMap);
  }

  renderReadOnlyNode(nodeId, node, ast, state, urlMap) {
    const code = node.code || node.id;
    const meta = state.metadata?.[code] || state.sitemapNodes?.[code] || {};
    const sheet = state.screenSheets?.[code] || state.screenSheets?.[code.replace(/[:@!#]/g, '_')];

    const isUserflow = ast.meta?.kind === 'userflow' || ast.meta?.kind === 'uc';
    const isAtt = node.type === 'ATT';
    const isAct = node.type === 'ACT';
    const isCall = node.type === 'CALL';

    const parentEdge = ast.edges.find((e) => e.dst === nodeId && e.kind === 'navigation');
    const parentNode = parentEdge ? ast.nodes[parentEdge.src] : null;

    const childEdges = ast.edges.filter((e) => e.src === nodeId && e.kind === 'navigation');
    const childNodes = childEdges.map((e) => ast.nodes[e.dst]).filter(Boolean);

    const attachedEdges = ast.edges.filter((e) => e.src === nodeId && e.kind === 'attach');
    const attachedNodes = attachedEdges.map((e) => ast.nodes[e.dst]).filter(Boolean);

    const prevEdges = ast.edges.filter((e) => e.dst === nodeId);
    const prevNodes = prevEdges.map((e) => ({ node: ast.nodes[e.src], edge: e })).filter((x) => Boolean(x.node));

    const nextEdges = ast.edges.filter((e) => e.src === nodeId);
    const nextNodes = nextEdges.map((e) => ({ node: ast.nodes[e.dst], edge: e })).filter((x) => Boolean(x.node));

    const relUrl = urlMap[nodeId]?.relative || urlMap[code]?.relative || node.url || meta.url || '/';
    const absUrl = urlMap[nodeId]?.absolute || urlMap[code]?.absolute || meta.url || node.url || '/';

    let html = `
      <div style="margin-bottom: 14px;">
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px;">
          <span style="font-family: monospace; font-weight: 700; color: var(--primary); font-size: 13px;">${escapeHtml(code)}</span>
          <span class="hover-badge">${escapeHtml(node.type || meta.template || 'ECR')}</span>
        </div>
        <h3 style="font-size: 15px; font-weight: 700; color: var(--text-main); margin-bottom: 6px;">${escapeHtml(node.label || meta.title || code)}</h3>
      </div>
    `;

    if (node.pfId) {
      html += `
        <div style="background: var(--primary-subtle); border: 1px solid rgba(37,99,235,0.25); border-radius: 6px; padding: 8px 10px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px;">
          <div style="min-width:0;">
            <div style="font-size: 10px; font-weight: 700; color: var(--primary); font-family: monospace;">${escapeHtml(node.pfId)}</div>
            <div style="font-size: 11px; color: var(--text-main); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(node.pfTitle || '')}</div>
          </div>
          <button class="btn-tool-sm" id="btn-inspect-open-pf" data-pf="${escapeHtml(node.pfId)}">Isoler</button>
        </div>
      `;
    }

    if (isAtt || node.break === 'yes' || meta.break) {
      const delay = node.delay || meta.delay || 'Non spécifié';
      const persist = node.persist || meta.persist || 'session';
      const resume = node.resume || meta.resume || 'Écran suivant';

      html += `
        <div style="background: rgba(138, 143, 155, 0.08); border: 1px dashed var(--dg-att); border-radius: 6px; padding: 10px 12px; margin-bottom: 14px;">
          <div style="display: flex; align-items: center; gap: 6px; font-weight: 700; font-size: 12px; color: var(--text-main); margin-bottom: 4px;">
            <span class="material-symbols-outlined icon-sm" style="color:var(--dg-att);">schedule</span>
            <span>Attente Asynchrone (R-30 ⏸)</span>
          </div>
          <div style="font-size: 11px; color: var(--text-muted); line-height: 1.4;">
            <div><strong>Délai estimé :</strong> ${escapeHtml(delay)}</div>
            <div><strong>Persistance :</strong> ${escapeHtml(persist)}</div>
            <div><strong>Point de reprise :</strong> ${escapeHtml(resume)}</div>
          </div>
        </div>
      `;
    }

    if (!isAct && !isAtt && !isCall) {
      html += `
        <div style="background: var(--bg-app); border: 1px solid var(--border-color); border-radius: 6px; padding: 10px 12px; margin-bottom: 14px;">
          <div style="font-size: 11px; color: var(--text-muted); margin-bottom: 2px;">URL Relative (carte) :</div>
          <div style="font-family: monospace; font-size: 12px; color: var(--dg-url); font-weight: 600; margin-bottom: 6px;">${escapeHtml(relUrl)}</div>
          <div style="font-size: 11px; color: var(--text-muted); margin-bottom: 2px;">URL Absolue Calculée :</div>
          <div style="font-family: monospace; font-size: 12px; color: var(--primary); font-weight: 600;">${escapeHtml(absUrl)}</div>
        </div>
      `;
    } else if (isAct && (node.ref || meta.ref)) {
      html += `
        <div style="background: var(--bg-app); border: 1px solid var(--border-color); border-radius: 6px; padding: 10px 12px; margin-bottom: 14px;">
          <div style="font-size: 11px; color: var(--text-muted); margin-bottom: 2px;">Action sur Fonctionnalité :</div>
          <div style="font-family: monospace; font-size: 12px; color: var(--primary); font-weight: 700;">${escapeHtml(node.ref || meta.ref)}</div>
        </div>
      `;
    } else if (isCall) {
      const targetPf = node.code || node.ref || node.id;
      html += `
        <div style="background: var(--bg-app); border: 1px solid var(--dg-call); border-radius: 6px; padding: 10px 12px; margin-bottom: 14px; display:flex; align-items:center; justify-content:space-between;">
          <div>
            <div style="font-size: 11px; color: var(--text-muted); margin-bottom: 2px;">Appel de parcours (CALL) :</div>
            <div style="font-family: monospace; font-size: 12px; color: var(--dg-call); font-weight: 700;">${escapeHtml(targetPf)}</div>
          </div>
          <button class="btn-tool-sm" id="btn-inspect-call-pf" data-pf="${escapeHtml(targetPf)}">Ouvrir</button>
        </div>
      `;
    }

    const effAccess = node.access || meta.access;
    const effSubtype = node.subtype || meta.subtype || node.type || 'Standard';

    html += `
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 14px; font-size: 11px;">
        <div style="background: var(--bg-app); padding: 8px; border-radius: 6px; border: 1px solid var(--border-color);">
          <div style="color: var(--text-muted);">Accès</div>
          <div style="font-weight: 600; margin-top: 2px;">${effAccess === 'protected' ? '🔒 Protégé' : '🌐 Public'}</div>
        </div>
        <div style="background: var(--bg-app); padding: 8px; border-radius: 6px; border: 1px solid var(--border-color);">
          <div style="color: var(--text-muted);">Sous-type</div>
          <div style="font-weight: 600; margin-top: 2px;">${escapeHtml(effSubtype)}</div>
        </div>
      </div>
    `;

    const effRoles = node.roles || meta.roles;
    if (effRoles || node.tags) {
      html += `<div style="margin-bottom: 14px;">`;
      if (effRoles) {
        const rs = Array.isArray(effRoles) ? effRoles : [effRoles];
        html += `<div style="font-size: 11px; color: var(--text-muted); margin-bottom: 4px;">Rôles autorisés :</div>
          <div style="margin-bottom: 6px;">${rs.map((r) => `<span class="tag-chip" style="background:#e0e7ff;color:#3730a3;">${escapeHtml(r)}</span>`).join('')}</div>`;
      }
      if (node.tags) {
        const ts = Array.isArray(node.tags) ? node.tags : [node.tags];
        html += `<div style="font-size: 11px; color: var(--text-muted); margin-bottom: 4px;">Tags :</div>
          <div>${ts.map((t) => `<span class="tag-chip" style="background:#dcfce7;color:#166534;">${escapeHtml(t)}</span>`).join('')}</div>`;
      }
      html += `</div>`;
    }

    if (isUserflow) {
      html += `
        <div class="node-nav-group">
          <div class="node-nav-title">
            <span class="material-symbols-outlined icon-sm">alt_route</span>
            Enchaînement du Parcours
          </div>
          <div class="node-nav-list">
      `;

      if (prevNodes.length > 0) {
        prevNodes.forEach(({ node: p, edge }) => {
          const kindLabel = edge.kind === 'variant' ? 'Variante' : (edge.kind === 'diverge' ? 'Divergence' : 'Précédente');
          html += `
            <button class="node-nav-btn" data-nav-id="${escapeHtml(p.id)}">
              <span style="display:flex;align-items:center;gap:6px;">
                <span class="material-symbols-outlined icon-sm" style="color:var(--text-muted);">arrow_back</span>
                <span>${kindLabel} : <strong class="node-nav-code">${escapeHtml(p.code || p.id)}</strong></span>
              </span>
              <span class="node-nav-label">${escapeHtml(p.label || '')}</span>
            </button>
          `;
        });
      } else {
        html += `<div style="font-size: 11px; color: var(--text-muted); padding: 4px 0;">Point d'entrée (début de parcours)</div>`;
      }

      if (nextNodes.length > 0) {
        nextNodes.forEach(({ node: n, edge }) => {
          const kindLabel = edge.kind === 'variant' ? 'Variante' : (edge.kind === 'rejoin' ? 'Rejonction' : 'Suivante');
          html += `
            <button class="node-nav-btn" data-nav-id="${escapeHtml(n.id)}">
              <span style="display:flex;align-items:center;gap:6px;">
                <span class="material-symbols-outlined icon-sm" style="color:var(--primary);">arrow_forward</span>
                <span>${kindLabel} : <strong class="node-nav-code">${escapeHtml(n.code || n.id)}</strong></span>
              </span>
              <span class="node-nav-label">${escapeHtml(n.label || '')}</span>
            </button>
          `;
        });
      } else {
        html += `<div style="font-size: 11px; color: var(--text-muted); padding: 4px 0;">Point de sortie (fin de parcours)</div>`;
      }

      html += `</div></div>`;
    } else {
      html += `
        <div class="node-nav-group">
          <div class="node-nav-title">
            <span class="material-symbols-outlined icon-sm">account_tree</span>
            Hiérarchie & Navigation Directe
          </div>
          <div class="node-nav-list">
      `;

      if (parentNode) {
        html += `
          <button class="node-nav-btn" data-nav-id="${escapeHtml(parentNode.id)}">
            <span style="display:flex;align-items:center;gap:6px;">
              <span class="material-symbols-outlined icon-sm" style="color:var(--primary);">arrow_upward</span>
              <span>Parent : <strong class="node-nav-code">${escapeHtml(parentNode.code || parentNode.id)}</strong></span>
            </span>
            <span class="node-nav-label">${escapeHtml(parentNode.label || '')}</span>
          </button>
        `;
      } else {
        html += `<div style="font-size: 11px; color: var(--text-muted); padding: 4px 0;">Racine (aucun nœud parent)</div>`;
      }

      if (childNodes.length > 0) {
        childNodes.forEach((c) => {
          html += `
            <button class="node-nav-btn" data-nav-id="${escapeHtml(c.id)}">
              <span style="display:flex;align-items:center;gap:6px;">
                <span class="material-symbols-outlined icon-sm" style="color:#10b981;">subdirectory_arrow_right</span>
                <span>Enfant : <strong class="node-nav-code">${escapeHtml(c.code || c.id)}</strong></span>
              </span>
              <span class="node-nav-label">${escapeHtml(c.label || '')}</span>
            </button>
          `;
        });
      }

      if (attachedNodes.length > 0) {
        attachedNodes.forEach((a) => {
          html += `
            <button class="node-nav-btn" data-nav-id="${escapeHtml(a.id)}">
              <span style="display:flex;align-items:center;gap:6px;">
                <span class="material-symbols-outlined icon-sm" style="color:#f59e0b;">attach_file</span>
                <span>Rattaché : <strong class="node-nav-code">${escapeHtml(a.code || a.id)}</strong></span>
              </span>
              <span class="node-nav-label">${escapeHtml(a.label || '')}</span>
            </button>
          `;
        });
      }

      html += `</div></div>`;
    }

    if (meta.ctx_in && Object.keys(meta.ctx_in).length > 0) {
      html += `
        <div style="margin-top: 14px;">
          <div class="node-nav-title">Contexte Requis (ctx_in)</div>
          <pre style="background:var(--bg-app);border:1px solid var(--border-color);border-radius:6px;padding:8px;font-size:11px;overflow-x:auto;">${escapeHtml(JSON.stringify(meta.ctx_in, null, 2))}</pre>
        </div>
      `;
    }
    if (meta.ctx_out && Object.keys(meta.ctx_out).length > 0) {
      html += `
        <div style="margin-top: 10px;">
          <div class="node-nav-title">Contexte Produit (ctx_out)</div>
          <pre style="background:var(--bg-app);border:1px solid var(--border-color);border-radius:6px;padding:8px;font-size:11px;overflow-x:auto;">${escapeHtml(JSON.stringify(meta.ctx_out, null, 2))}</pre>
        </div>
      `;
    }

    html += `
      <div style="margin-top: 18px; border-top: 1px solid var(--border-color); padding-top: 14px; display: flex; flex-direction: column; gap: 8px;">
        <button class="btn-tool" id="btn-see-arbo">
          <span class="material-symbols-outlined icon-sm">account_tree</span>
          Voir dans l'arborescence
        </button>
        <button class="btn-tool" id="btn-see-flows">
          <span class="material-symbols-outlined icon-sm">alt_route</span>
          Voir dans les parcours
        </button>
        ${sheet ? `<button class="btn-tool primary" id="btn-open-sheet"><span class="material-symbols-outlined icon-sm">description</span> Ouvrir la fiche écran</button>` : ''}
      </div>
    `;

    this.dom.inspectorBody.innerHTML = html;

    this.dom.inspectorBody.querySelectorAll('.node-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-nav-id');
        if (targetId) {
          this.show(targetId, ast, state, urlMap);
        }
      });
    });

    const btnOpenPf = this.dom.inspectorBody.querySelector('#btn-inspect-open-pf');
    if (btnOpenPf && this.callbacks.onOpenJourney) {
      btnOpenPf.addEventListener('click', () => this.callbacks.onOpenJourney(btnOpenPf.getAttribute('data-pf')));
    }

    const btnCallPf = this.dom.inspectorBody.querySelector('#btn-inspect-call-pf');
    if (btnCallPf && this.callbacks.onOpenJourney) {
      btnCallPf.addEventListener('click', () => this.callbacks.onOpenJourney(btnCallPf.getAttribute('data-pf')));
    }

    const btnArbo = this.dom.inspectorBody.querySelector('#btn-see-arbo');
    if (btnArbo) btnArbo.addEventListener('click', () => this.callbacks.onSeeInArbo(code));

    const btnFlows = this.dom.inspectorBody.querySelector('#btn-see-flows');
    if (btnFlows) btnFlows.addEventListener('click', () => this.callbacks.onSeeInFlows(code));

    const btnSheet = this.dom.inspectorBody.querySelector('#btn-open-sheet');
    if (btnSheet) btnSheet.addEventListener('click', () => this.callbacks.onOpenSheet(code));
  }

  renderNodeEditForm(nodeId, node, ast, state, urlMap, focusField) {
    const isSitemap = ast.meta?.kind === 'sitemap';
    const filename = ast.filename;
    const code = node.code || node.id;
    const allowedTypes = isSitemap ? SPEC_VOCABULARY.SITEMAP_TYPES : SPEC_VOCABULARY.USERFLOW_TYPES;
    const typeOptions = Array.from(new Set([...(node.type ? [node.type] : []), ...allowedTypes]));
    const edgeKinds = isSitemap ? SPEC_VOCABULARY.SITEMAP_EDGE_KINDS : SPEC_VOCABULARY.USERFLOW_EDGE_KINDS;

    const knownRoles = new Set(['ANONYMOUS', 'USER', 'ADMIN']);
    (state.diagrams || []).forEach((d) => {
      Object.values(d.nodes || {}).forEach((n) => {
        const rs = Array.isArray(n.roles) ? n.roles : (n.roles ? [n.roles] : []);
        rs.forEach((r) => knownRoles.add(r));
      });
    });
    const nodeRoles = Array.isArray(node.roles) ? node.roles : (node.roles ? [node.roles] : []);
    nodeRoles.forEach((r) => knownRoles.add(r));

    const relUrl = urlMap[nodeId]?.relative || node.url || '/';
    const absUrl = urlMap[nodeId]?.absolute || node.url || '/';

    const connectedEdges = ast.edges.filter((e) => e.src === nodeId || e.dst === nodeId);
    const otherNodes = Object.values(ast.nodes).filter((n) => n.id !== nodeId);

    const html = `
      <div class="edit-form">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:2px;">
          <span style="font-family:monospace;font-size:11px;color:var(--text-muted);">ID : ${escapeHtml(nodeId)}</span>
          <span class="hover-badge">${isSitemap ? 'Arborescence' : 'Parcours'}</span>
        </div>

        <label class="edit-field">
          <span>Libellé</span>
          <input type="text" id="inp-node-label" class="edit-input" value="${escapeHtml(node.label || '')}" />
        </label>

        <div class="edit-form-grid">
          <label class="edit-field">
            <span>Code canonique</span>
            <input type="text" id="inp-node-code" class="edit-input" value="${escapeHtml(code)}" />
          </label>
          <label class="edit-field">
            <span>Type</span>
            <select id="inp-node-type" class="edit-input">
              ${typeOptions.map((t) => `<option value="${escapeHtml(t)}" ${node.type === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
            </select>
          </label>
        </div>

        <div class="edit-form-grid">
          <label class="edit-field">
            <span>Accès</span>
            <select id="inp-node-access" class="edit-input">
              <option value="">(défaut)</option>
              ${SPEC_VOCABULARY.ACCESS_VALUES.map((a) => `<option value="${a}" ${node.access === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>
          <label class="edit-field">
            <span>Ordre</span>
            <input type="number" id="inp-node-order" class="edit-input" value="${escapeHtml(node.order || '')}" />
          </label>
        </div>

        ${isSitemap ? `
          <div class="edit-form-grid">
            <label class="edit-field">
              <span>Sous-type</span>
              <input type="text" id="inp-node-subtype" class="edit-input" value="${escapeHtml(node.subtype || '')}" placeholder="ex: datagrid, stepper" />
            </label>
            <label class="edit-field">
              <span>Tags (séparés par virgule)</span>
              <input type="text" id="inp-node-tags" class="edit-input" value="${escapeHtml(Array.isArray(node.tags) ? node.tags.join(', ') : (node.tags || ''))}" />
            </label>
          </div>
          <label class="edit-field">
            <span>URL (segment ou chemin)</span>
            <input type="text" id="inp-node-url" class="edit-input" value="${escapeHtml(node.url || '')}" placeholder="/chemin" />
            <span style="font-size:10px;color:var(--text-muted);font-family:monospace;">Rel: ${escapeHtml(relUrl)} · Abs: ${escapeHtml(absUrl)}</span>
          </label>
          <label class="edit-checkbox-row">
            <input type="checkbox" id="inp-node-dynamic" ${node.dynamic === 'yes' ? 'checked' : ''} />
            <span>Page dynamique (<code>dynamic=yes</code>)</span>
          </label>
        ` : `
          <div class="edit-form-grid">
            <label class="edit-field">
              <span>Référence (<code>ref</code>)</span>
              <input type="text" id="inp-node-ref" class="edit-input" value="${escapeHtml(node.ref || '')}" placeholder="FEAT-xxx / PF-xxx" />
            </label>
            <label class="edit-field">
              <span>Observabilité (<code>obs</code>)</span>
              <select id="inp-node-obs" class="edit-input">
                <option value="">(défaut)</option>
                ${SPEC_VOCABULARY.OBS_VALUES.map((o) => `<option value="${o}" ${node.obs === o ? 'selected' : ''}>${o}</option>`).join('')}
              </select>
            </label>
          </div>

          <div style="border:1px dashed var(--border-color);border-radius:6px;padding:8px;display:flex;flex-direction:column;gap:8px;">
            <label class="edit-checkbox-row">
              <input type="checkbox" id="inp-node-break" ${node.break === 'yes' ? 'checked' : ''} />
              <span>Rupture asynchrone (⏸)</span>
            </label>
            <div class="edit-form-grid">
              <label class="edit-field">
                <span>Délai</span>
                <input type="text" id="inp-node-delay" class="edit-input" value="${escapeHtml(node.delay || '')}" placeholder="ex: 5m, 48h" />
              </label>
              <label class="edit-field">
                <span>Persistance</span>
                <select id="inp-node-persist" class="edit-input">
                  <option value="">(aucune)</option>
                  ${SPEC_VOCABULARY.PERSIST_VALUES.map((p) => `<option value="${p}" ${node.persist === p ? 'selected' : ''}>${p}</option>`).join('')}
                </select>
              </label>
            </div>
            <label class="edit-field">
              <span>Point de reprise (<code>resume</code>)</span>
              <select id="inp-node-resume" class="edit-input">
                <option value="">(aucun)</option>
                ${otherNodes.map((n) => `<option value="${escapeHtml(n.id)}" ${node.resume === n.id ? 'selected' : ''}>${escapeHtml(n.id)} · ${escapeHtml(n.label || n.code || '')}</option>`).join('')}
              </select>
            </label>
          </div>
        `}

        <div class="edit-field">
          <span>Rôles autorisés</span>
          <div class="edit-roles-grid" id="edit-roles-grid">
            ${Array.from(knownRoles).map((r) => `
              <label class="edit-role-chip">
                <input type="checkbox" class="inp-node-role" value="${escapeHtml(r)}" ${nodeRoles.includes(r) ? 'checked' : ''} />
                <span>${escapeHtml(r)}</span>
              </label>
            `).join('')}
          </div>
          <div style="display:flex;gap:6px;margin-top:4px;">
            <input type="text" id="inp-custom-role" class="edit-input" placeholder="Ajouter un rôle..." />
            <button type="button" class="btn-tool-sm" id="btn-add-custom-role">+</button>
          </div>
        </div>

        <div class="node-nav-group">
          <div class="node-nav-title">Liens connectés (${connectedEdges.length})</div>
          ${connectedEdges.length === 0 ? '<div style="font-size:11px;color:var(--text-muted);">Aucun lien</div>' : ''}
          ${connectedEdges.map((e, idx) => `
            <div class="edit-edge-row" data-edge-idx="${idx}" data-src="${escapeHtml(e.src)}" data-dst="${escapeHtml(e.dst)}">
              <div class="edit-edge-row-top">
                <span style="font-family:monospace;">${escapeHtml(e.src)} ➔ ${escapeHtml(e.dst)}</span>
                <button type="button" class="btn-tool-sm btn-del-edge" data-src="${escapeHtml(e.src)}" data-dst="${escapeHtml(e.dst)}" title="Supprimer ce lien">✕</button>
              </div>
              <div class="edit-form-grid">
                <select class="edit-input inp-edge-kind" data-src="${escapeHtml(e.src)}" data-dst="${escapeHtml(e.dst)}">
                  ${edgeKinds.map((k) => `<option value="${k}" ${e.kind === k ? 'selected' : ''}>${k}</option>`).join('')}
                </select>
                <input type="text" class="edit-input inp-edge-label" data-src="${escapeHtml(e.src)}" data-dst="${escapeHtml(e.dst)}" value="${escapeHtml(e.label || '')}" placeholder="Libellé lien" />
              </div>
            </div>
          `).join('')}
        </div>

        <div style="margin-top:10px;border-top:1px solid var(--border-color);padding-top:12px;display:flex;flex-direction:column;gap:8px;">
          <button type="button" class="btn-tool primary" id="btn-edit-add-child">
            <span class="material-symbols-outlined icon-sm">add</span>
            ${isSitemap ? 'Ajouter une page enfant' : 'Ajouter étape suivante'}
          </button>
          <button type="button" class="btn-tool danger" id="btn-edit-delete-node">
            <span class="material-symbols-outlined icon-sm">delete</span>
            Supprimer ce nœud
          </button>
        </div>
      </div>
    `;

    this.dom.inspectorBody.innerHTML = html;

    const emitPatch = (patch) => {
      if (this.callbacks.onUpdateNode) {
        this.callbacks.onUpdateNode(filename, nodeId, patch);
      }
    };

    const bindField = (selector, key, transform = (v) => v) => {
      const el = this.dom.inspectorBody.querySelector(selector);
      if (!el) return;
      el.addEventListener('change', () => {
        const val = el.type === 'checkbox' ? (el.checked ? 'yes' : null) : transform(el.value);
        emitPatch({ [key]: val });
      });
    };

    bindField('#inp-node-label', 'label', (v) => v.trim());
    bindField('#inp-node-type', 'type');
    bindField('#inp-node-access', 'access', (v) => v || null);
    bindField('#inp-node-order', 'order', (v) => (v === '' ? null : String(v)));
    bindField('#inp-node-subtype', 'subtype', (v) => v.trim() || null);
    bindField('#inp-node-url', 'url', (v) => v.trim() || null);
    bindField('#inp-node-dynamic', 'dynamic');
    bindField('#inp-node-tags', 'tags', (v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    bindField('#inp-node-ref', 'ref', (v) => v.trim() || null);
    bindField('#inp-node-obs', 'obs', (v) => v || null);
    bindField('#inp-node-break', 'break');
    bindField('#inp-node-delay', 'delay', (v) => v.trim() || null);
    bindField('#inp-node-persist', 'persist', (v) => v || null);
    bindField('#inp-node-resume', 'resume', (v) => v || null);

    const codeInput = this.dom.inspectorBody.querySelector('#inp-node-code');
    if (codeInput) {
      codeInput.addEventListener('change', () => {
        const nextCode = codeInput.value.trim();
        if (!nextCode || nextCode === code) return;
        if (this.callbacks.onRenameCode) {
          this.callbacks.onRenameCode(filename, nodeId, code, nextCode);
        } else {
          emitPatch({ code: nextCode });
        }
      });
    }

    const collectRoles = () => {
      const checked = Array.from(this.dom.inspectorBody.querySelectorAll('.inp-node-role:checked')).map((cb) => cb.value);
      emitPatch({ roles: checked.length > 0 ? checked : null });
    };
    this.dom.inspectorBody.querySelectorAll('.inp-node-role').forEach((cb) => {
      cb.addEventListener('change', collectRoles);
    });
    const customRoleBtn = this.dom.inspectorBody.querySelector('#btn-add-custom-role');
    const customRoleInp = this.dom.inspectorBody.querySelector('#inp-custom-role');
    if (customRoleBtn && customRoleInp) {
      customRoleBtn.addEventListener('click', () => {
        const role = customRoleInp.value.trim().toUpperCase();
        if (!role) return;
        const merged = Array.from(new Set([...nodeRoles, role]));
        emitPatch({ roles: merged });
      });
    }

    this.dom.inspectorBody.querySelectorAll('.inp-edge-kind').forEach((sel) => {
      sel.addEventListener('change', () => {
        const src = sel.getAttribute('data-src');
        const dst = sel.getAttribute('data-dst');
        this.callbacks.onUpdateEdge?.(filename, src, dst, { kind: sel.value });
      });
    });
    this.dom.inspectorBody.querySelectorAll('.inp-edge-label').forEach((inp) => {
      inp.addEventListener('change', () => {
        const src = inp.getAttribute('data-src');
        const dst = inp.getAttribute('data-dst');
        this.callbacks.onUpdateEdge?.(filename, src, dst, { label: inp.value.trim() });
      });
    });
    this.dom.inspectorBody.querySelectorAll('.btn-del-edge').forEach((btn) => {
      btn.addEventListener('click', () => {
        const src = btn.getAttribute('data-src');
        const dst = btn.getAttribute('data-dst');
        this.callbacks.onDeleteEdge?.(filename, src, dst);
      });
    });

    this.dom.inspectorBody.querySelector('#btn-edit-add-child')?.addEventListener('click', () => {
      this.callbacks.onAddChild?.(filename, nodeId);
    });
    this.dom.inspectorBody.querySelector('#btn-edit-delete-node')?.addEventListener('click', () => {
      this.callbacks.onDeleteNode?.(filename, nodeId);
    });

    if (focusField === 'label') {
      const lbl = this.dom.inspectorBody.querySelector('#inp-node-label');
      if (lbl) {
        lbl.focus();
        lbl.select();
      }
    }
  }

  showEdge(edge, ast) {
    if (!edge) return;
    this.currentMode = 'edge';
    this.currentNodeId = null;

    this.dom.inspectorModal.classList.add('active');
    this.dom.svgWrapper.querySelectorAll('.dg-card').forEach((c) => c.classList.remove('selected'));
    this.dom.svgWrapper.querySelectorAll('.dg-edge-editable').forEach((e) => {
      const match = e.getAttribute('data-src') === edge.src && e.getAttribute('data-dst') === edge.dst;
      e.classList.toggle('selected', match);
    });

    const isSitemap = ast.meta?.kind === 'sitemap';
    const edgeKinds = isSitemap ? SPEC_VOCABULARY.SITEMAP_EDGE_KINDS : SPEC_VOCABULARY.USERFLOW_EDGE_KINDS;
    const filename = ast.filename;

    this.dom.inspectorBody.innerHTML = `
      <div class="edit-form">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
          <strong style="font-family:monospace;font-size:13px;color:var(--primary);">${escapeHtml(edge.src)} ➔ ${escapeHtml(edge.dst)}</strong>
          <span class="hover-badge">Liaison</span>
        </div>

        <label class="edit-field">
          <span>Nature du lien (<code>kind</code>)</span>
          <select id="inp-single-edge-kind" class="edit-input">
            ${edgeKinds.map((k) => `<option value="${k}" ${edge.kind === k ? 'selected' : ''}>${k}</option>`).join('')}
          </select>
        </label>

        <label class="edit-field">
          <span>Libellé</span>
          <input type="text" id="inp-single-edge-label" class="edit-input" value="${escapeHtml(edge.label || '')}" />
        </label>

        <div class="edit-form-grid">
          <label class="edit-field">
            <span>Référence (<code>ref</code>)</span>
            <input type="text" id="inp-single-edge-ref" class="edit-input" value="${escapeHtml(edge.ref || '')}" placeholder="FEAT-xxx" />
          </label>
          <label class="edit-field">
            <span>Déclencheur (<code>trigger</code>)</span>
            <input type="text" id="inp-single-edge-trigger" class="edit-input" value="${escapeHtml(edge.trigger || '')}" placeholder="click, submit..." />
          </label>
        </div>

        <div style="margin-top:12px;border-top:1px solid var(--border-color);padding-top:12px;">
          <button type="button" class="btn-tool danger" id="btn-single-edge-delete" style="width:100%;justify-content:center;">
            <span class="material-symbols-outlined icon-sm">delete</span>
            Supprimer cette liaison
          </button>
        </div>
      </div>
    `;

    const bindEdgeField = (sel, key, transform = (v) => v) => {
      const el = this.dom.inspectorBody.querySelector(sel);
      el?.addEventListener('change', () => {
        this.callbacks.onUpdateEdge?.(filename, edge.src, edge.dst, { [key]: transform(el.value) });
      });
    };

    bindEdgeField('#inp-single-edge-kind', 'kind');
    bindEdgeField('#inp-single-edge-label', 'label', (v) => v.trim());
    bindEdgeField('#inp-single-edge-ref', 'ref', (v) => v.trim() || null);
    bindEdgeField('#inp-single-edge-trigger', 'trigger', (v) => v.trim() || null);

    this.dom.inspectorBody.querySelector('#btn-single-edge-delete')?.addEventListener('click', () => {
      this.callbacks.onDeleteEdge?.(filename, edge.src, edge.dst);
      this.hide();
    });
  }

  showFileMeta(ast) {
    if (!ast) return;
    this.currentMode = 'file';
    this.currentNodeId = null;

    this.dom.inspectorModal.classList.add('active');
    this.dom.svgWrapper.querySelectorAll('.dg-card').forEach((c) => c.classList.remove('selected'));
    this.dom.svgWrapper.querySelectorAll('.dg-edge-editable').forEach((c) => c.classList.remove('selected'));

    const meta = ast.meta || {};
    const isSitemap = meta.kind === 'sitemap';
    const rolesVal = Array.isArray(meta.roles) ? meta.roles.join(', ') : (meta.roles || '');

    this.dom.inspectorBody.innerHTML = `
      <div class="edit-form">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
          <strong style="font-family:monospace;font-size:13px;color:var(--primary);">${escapeHtml(ast.filename)}</strong>
          <span class="hover-badge">%%@file</span>
        </div>

        <label class="edit-field">
          <span>Titre du diagramme</span>
          <input type="text" id="inp-file-title" class="edit-input" value="${escapeHtml(meta.title || '')}" />
        </label>

        <div class="edit-form-grid">
          <label class="edit-field">
            <span>Projet</span>
            <input type="text" id="inp-file-project" class="edit-input" value="${escapeHtml(meta.project || '')}" />
          </label>
          <label class="edit-field">
            <span>Version</span>
            <input type="text" id="inp-file-version" class="edit-input" value="${escapeHtml(meta.version || '')}" />
          </label>
        </div>

        <label class="edit-field">
          <span>Rôles concernés (séparés par virgule)</span>
          <input type="text" id="inp-file-roles" class="edit-input" value="${escapeHtml(rolesVal)}" />
        </label>

        ${isSitemap ? `
          <div class="edit-form-grid">
            <label class="edit-field">
              <span>Vue</span>
              <select id="inp-file-view" class="edit-input">
                <option value="general" ${meta.view === 'general' ? 'selected' : ''}>general</option>
                <option value="detailed" ${meta.view === 'detailed' ? 'selected' : ''}>detailed</option>
                <option value="role" ${meta.view === 'role' ? 'selected' : ''}>role</option>
              </select>
            </label>
            <label class="edit-field">
              <span>Rôle filtré</span>
              <input type="text" id="inp-file-role" class="edit-input" value="${escapeHtml(meta.role || '')}" />
            </label>
          </div>
        ` : `
          <div class="edit-form-grid">
            <label class="edit-field">
              <span>Cas d'usage (<code>uc</code>)</span>
              <input type="text" id="inp-file-uc" class="edit-input" value="${escapeHtml(meta.uc || '')}" />
            </label>
            <label class="edit-field">
              <span>Statut</span>
              <select id="inp-file-statut" class="edit-input">
                ${SPEC_VOCABULARY.STATUT_VALUES.map((s) => `<option value="${s}" ${meta.statut === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </label>
          </div>
          <label class="edit-field">
            <span>Titre UC (<code>uc_title</code>)</span>
            <input type="text" id="inp-file-uc-title" class="edit-input" value="${escapeHtml(meta.uc_title || '')}" />
          </label>
          <div class="edit-form-grid">
            <label class="edit-field">
              <span>Diverge (<code>PF@N</code>)</span>
              <input type="text" id="inp-file-diverge" class="edit-input" value="${escapeHtml(meta.diverge || '')}" />
            </label>
            <label class="edit-field">
              <span>Rejoint (<code>PF@N</code>)</span>
              <input type="text" id="inp-file-rejoint" class="edit-input" value="${escapeHtml(meta.rejoint || '')}" />
            </label>
          </div>
          <label class="edit-field">
            <span>Atterrissage</span>
            <input type="text" id="inp-file-atterrissage" class="edit-input" value="${escapeHtml(meta.atterrissage || '')}" />
          </label>
        `}
      </div>
    `;

    const bindMeta = (sel, key, transform = (v) => v) => {
      const el = this.dom.inspectorBody.querySelector(sel);
      el?.addEventListener('change', () => {
        this.callbacks.onUpdateFileMeta?.(ast.filename, { [key]: transform(el.value) });
      });
    };

    bindMeta('#inp-file-title', 'title', (v) => v.trim());
    bindMeta('#inp-file-project', 'project', (v) => v.trim() || null);
    bindMeta('#inp-file-version', 'version', (v) => v.trim() || null);
    bindMeta('#inp-file-roles', 'roles', (v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    bindMeta('#inp-file-view', 'view');
    bindMeta('#inp-file-role', 'role', (v) => v.trim() || null);
    bindMeta('#inp-file-uc', 'uc', (v) => v.trim() || null);
    bindMeta('#inp-file-statut', 'statut');
    bindMeta('#inp-file-uc-title', 'uc_title', (v) => v.trim() || null);
    bindMeta('#inp-file-diverge', 'diverge', (v) => v.trim() || null);
    bindMeta('#inp-file-rejoint', 'rejoint', (v) => v.trim() || null);
    bindMeta('#inp-file-atterrissage', 'atterrissage', (v) => v.trim() || null);
  }

  hide() {
    this.currentNodeId = null;
    this.currentMode = null;
    this.dom.inspectorModal.classList.remove('active');
    this.dom.svgWrapper.querySelectorAll('.dg-card').forEach((c) => c.classList.remove('selected'));
    this.dom.svgWrapper.querySelectorAll('.dg-edge-editable').forEach((e) => e.classList.remove('selected'));
  }
}
