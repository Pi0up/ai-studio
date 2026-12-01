/**
 * Interactions graphiques sur le canevas SVG en Mode Édition
 * - Boutons "+" (ajout enfant/étape), "×" (suppression), et glisser-déposer de lien
 * - Clic sur un lien pour éditer ses attributs
 */

import { hasSitemapNavCycle } from './validate.js';

export function screenToCanvasPoint(clientX, clientY, viewportRect, panX, panY, scale) {
  const safeScale = scale || 1;
  return {
    x: (clientX - viewportRect.left - panX) / safeScale,
    y: (clientY - viewportRect.top - panY) / safeScale,
  };
}

export function findDropTargetNode(svgX, svgY, positions, excludeNodeId = null, padding = 8) {
  if (!positions) return null;
  for (const [nodeId, pos] of Object.entries(positions)) {
    if (nodeId === excludeNodeId) continue;
    const w = pos.w || 200;
    const h = pos.h || 118;
    if (
      svgX >= pos.x - padding &&
      svgX <= pos.x + w + padding &&
      svgY >= pos.y - padding &&
      svgY <= pos.y + h + padding
    ) {
      return nodeId;
    }
  }
  return null;
}

export function canCreateEdge(ast, srcId, dstId) {
  if (!ast || !srcId || !dstId) {
    return { allowed: false, reason: 'invalid_edge' };
  }
  if (srcId === dstId) {
    return { allowed: false, reason: 'self_loop' };
  }
  if (!ast.nodes?.[srcId] || !ast.nodes?.[dstId]) {
    return { allowed: false, reason: 'unknown_node' };
  }
  if ((ast.edges || []).some((e) => e.src === srcId && e.dst === dstId)) {
    return { allowed: false, reason: 'duplicate_edge' };
  }

  if (ast.meta?.kind === 'sitemap') {
    const hasNavParent = (ast.edges || []).some((e) => e.dst === dstId && e.kind === 'navigation');
    const wouldCycle = hasSitemapNavCycle({
      ...ast,
      edges: [...(ast.edges || []), { src: srcId, dst: dstId, kind: 'navigation' }],
    });
    return {
      allowed: true,
      defaultKind: !hasNavParent && !wouldCycle ? 'navigation' : 'action',
    };
  }

  return { allowed: true, defaultKind: 'nominal' };
}

export class CanvasEditController {
  constructor(dom, panZoom, callbacks = {}) {
    this.dom = dom;
    this.panZoom = panZoom;
    this.callbacks = callbacks;
    this.dragState = null;
    this.suppressNextClick = false;
    this.initEvents();
  }

  consumeSuppressClick() {
    if (!this.suppressNextClick) return false;
    this.suppressNextClick = false;
    return true;
  }

  initEvents() {
    const target = this.dom.renderTarget;
    if (!target) return;

    target.addEventListener('click', (e) => {
      const state = this.callbacks.getState?.();
      if (!state?.editMode || state.activeUseCase) return;

      const addHandle = e.target.closest('.edit-handle-add');
      if (addHandle) {
        e.stopPropagation();
        const nodeId = addHandle.getAttribute('data-id');
        if (nodeId) this.callbacks.onAddChild?.(nodeId);
        return;
      }

      const delHandle = e.target.closest('.edit-handle-delete');
      if (delHandle) {
        e.stopPropagation();
        const nodeId = delHandle.getAttribute('data-id');
        if (nodeId) this.callbacks.onDeleteNode?.(nodeId);
        return;
      }

      const edgeGroup = e.target.closest('.dg-edge-editable');
      if (edgeGroup) {
        e.stopPropagation();
        const src = edgeGroup.getAttribute('data-src');
        const dst = edgeGroup.getAttribute('data-dst');
        if (src && dst) this.callbacks.onSelectEdge?.(src, dst);
      }
    });

    target.addEventListener('mousedown', (e) => {
      const state = this.callbacks.getState?.();
      if (!state?.editMode || state.activeUseCase) return;

      const connHandle = e.target.closest('.edit-handle-connect');
      if (!connHandle) return;

      e.stopPropagation();
      e.preventDefault();

      const srcId = connHandle.getAttribute('data-id');
      const layout = this.callbacks.getLayout?.();
      const ast = this.callbacks.getAst?.();
      const pos = layout?.positions?.[srcId];
      if (!srcId || !pos || !ast) return;

      const isSitemap = ast.meta?.kind === 'sitemap';
      const w = pos.w || 200;
      const h = pos.h || 118;
      const startX = isSitemap ? pos.x + w : pos.x + w / 2;
      const startY = isSitemap ? pos.y + h / 2 : pos.y + h;

      this.panZoom.locked = true;
      this.dragState = {
        srcId,
        startX,
        startY,
        targetId: null,
        lineEl: null,
      };

      const layer = target.querySelector('#edit-rubberband-layer');
      if (layer) {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(startX));
        line.setAttribute('y1', String(startY));
        line.setAttribute('x2', String(startX));
        line.setAttribute('y2', String(startY));
        line.setAttribute('stroke', 'var(--primary)');
        line.setAttribute('stroke-width', '2.5');
        line.setAttribute('stroke-dasharray', '6 4');
        line.setAttribute('pointer-events', 'none');
        layer.appendChild(line);
        this.dragState.lineEl = line;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.dragState) return;
      const layout = this.callbacks.getLayout?.();
      const pt = this.panZoom.clientToSvgCoords(e.clientX, e.clientY);

      if (this.dragState.lineEl) {
        this.dragState.lineEl.setAttribute('x2', String(pt.x));
        this.dragState.lineEl.setAttribute('y2', String(pt.y));
      }

      const targetId = findDropTargetNode(pt.x, pt.y, layout?.positions, this.dragState.srcId);
      if (targetId !== this.dragState.targetId) {
        this.dragState.targetId = targetId;
        target.querySelectorAll('.dg-card').forEach((card) => {
          card.classList.toggle('drop-target', Boolean(targetId && card.getAttribute('data-id') === targetId));
        });
      }
    });

    window.addEventListener('mouseup', () => {
      if (!this.dragState) return;
      const { srcId, targetId, lineEl } = this.dragState;
      this.dragState = null;
      this.panZoom.locked = false;

      if (lineEl) lineEl.remove();
      target.querySelectorAll('.dg-card.drop-target').forEach((card) => card.classList.remove('drop-target'));

      if (targetId) {
        this.suppressNextClick = true;
        setTimeout(() => {
          this.suppressNextClick = false;
        }, 50);
        this.callbacks.onCreateEdge?.(srcId, targetId);
      }
    });
  }
}
