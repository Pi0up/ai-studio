import { describe, it, expect } from 'vitest';
import {
  screenToCanvasPoint,
  findDropTargetNode,
  canCreateEdge,
} from '../src/scripts/edit-interactions.js';
import { renderSvgCanvas } from '../src/scripts/svg-renderer.js';
import { parseMermaidFile } from '../src/scripts/parser.js';

describe('Edit Interactions — Géométrie canevas, validation de liens et rendu édition', () => {
  it('convertit les coordonnées écran vers coordonnées SVG en tenant compte du pan & zoom', () => {
    const pt = screenToCanvasPoint(250, 170, { left: 50, top: 20 }, 100, 50, 2);
    expect(pt).toEqual({ x: 50, y: 50 });
  });

  it('détecte la carte cible sous le curseur en excluant le nœud source', () => {
    const positions = {
      A: { x: 100, y: 100, w: 200, h: 118 },
      B: { x: 400, y: 100, w: 200, h: 118 },
    };

    expect(findDropTargetNode(150, 150, positions, 'A')).toBeNull();
    expect(findDropTargetNode(450, 150, positions, 'A')).toBe('B');
    expect(findDropTargetNode(395, 100, positions, 'A', 8)).toBe('B');
    expect(findDropTargetNode(350, 150, positions, 'A')).toBeNull();
  });

  it('valide la création de liens et bascule vers action en sitemap si cycle ou parent existant', () => {
    const smAst = parseMermaidFile(
      '%%@file id=SM kind=sitemap\n%%@edge HOME>L001 kind=navigation\n%%@edge L001>C001 kind=navigation\nflowchart TD\n  HOME(["HOME"])\n  L001["L001"]\n  C001(["C001"])\n  HOME --> L001\n  L001 --> C001',
      'sm.mmd'
    );

    expect(canCreateEdge(smAst, 'HOME', 'HOME')).toEqual({ allowed: false, reason: 'self_loop' });
    expect(canCreateEdge(smAst, 'HOME', 'L001')).toEqual({ allowed: false, reason: 'duplicate_edge' });
    expect(canCreateEdge(smAst, 'HOME', 'UNKNOWN')).toEqual({ allowed: false, reason: 'unknown_node' });

    // C001 > HOME créerait un cycle navigation => bascule sur 'action'
    expect(canCreateEdge(smAst, 'C001', 'HOME')).toEqual({ allowed: true, defaultKind: 'action' });
    // HOME > C001 : C001 a déjà un parent navigation => 'action'
    expect(canCreateEdge(smAst, 'HOME', 'C001')).toEqual({ allowed: true, defaultKind: 'action' });

    const smOrphan = parseMermaidFile(
      '%%@file id=SM2 kind=sitemap\nflowchart TD\n  HOME(["HOME"])\n  L002["L002"]',
      'sm2.mmd'
    );
    expect(canCreateEdge(smOrphan, 'HOME', 'L002')).toEqual({ allowed: true, defaultKind: 'navigation' });

    const ufAst = parseMermaidFile(
      '%%@file id=PF1 kind=userflow\nflowchart LR\n  N1(["A"])\n  N2(["B"])',
      'pf1.mmd'
    );
    expect(canCreateEdge(ufAst, 'N1', 'N2')).toEqual({ allowed: true, defaultKind: 'nominal' });
  });

  it('n ajoute les poignées et zones hit SVG qu en mode édition', () => {
    const ast = parseMermaidFile(
      '%%@file id=SM kind=sitemap\n%%@edge HOME>L001 kind=navigation\nflowchart TD\n  HOME(["HOME"])\n  L001["L001"]\n  HOME --> L001',
      'sm.mmd'
    );
    const layout = {
      width: 800,
      height: 500,
      maxLevel: 1,
      positions: {
        HOME: { x: 100, y: 60, w: 200, h: 118 },
        L001: { x: 100, y: 250, w: 200, h: 118 },
      },
    };
    const baseLayers = { levels: false, renvois: true, numbers: false, avatars: false, tags: false, coverage: false };

    const readOnlySvg = renderSvgCanvas(ast, layout, { editMode: false, layers: baseLayers });
    expect(readOnlySvg).not.toContain('card-edit-handles');
    expect(readOnlySvg).not.toContain('dg-edge-hit');
    expect(readOnlySvg).not.toContain('edit-rubberband-layer');

    const editSvg = renderSvgCanvas(ast, layout, { editMode: true, layers: baseLayers });
    expect(editSvg).toContain('card-edit-handles');
    expect(editSvg).toContain('edit-handle-add');
    expect(editSvg).toContain('edit-handle-connect');
    expect(editSvg).toContain('edit-handle-delete');
    expect(editSvg).toContain('dg-edge-hit');
    expect(editSvg).toContain('edit-rubberband-layer');
  });
});
