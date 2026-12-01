import { describe, it, expect, vi } from 'vitest';
import { parseMermaidFile } from '../src/scripts/parser.js';
import { EditStore } from '../src/scripts/edit-store.js';

const SAMPLE_SITEMAP = `%%@file id=SM kind=sitemap title="Site"
%%@node HOME code=HOME type=HOME access=public url=/ order=1
%%@node L001 code=L001 type=L access=public url=/stays order=1
%%@edge HOME>L001 kind=navigation
flowchart TD
  HOME(["HOME · Accueil"])
  L001["L001 · Séjours"]
  HOME --> L001
`;

describe('EditStore — Historique, dirty tracking, commandes et références croisées', () => {
  it('restaure le texte octet-identique après undo/redo et réinitialise dirty', () => {
    const store = new EditStore();
    const ast = parseMermaidFile(SAMPLE_SITEMAP, 'sm.mmd');
    store.registerDiagram(ast, { lastModified: 1000 });

    expect(store.isDirty('sm.mmd')).toBe(false);
    expect(store.canUndo('sm.mmd')).toBe(false);

    const listener = vi.fn();
    const unsub = store.subscribe(listener);

    const res = store.execute('sm.mmd', {
      type: 'updateNode',
      nodeId: 'L001',
      patch: { label: 'Catalogue modifié' },
    });
    expect(res.ok).toBe(true);
    expect(store.isDirty('sm.mmd')).toBe(true);
    expect(store.canUndo('sm.mmd')).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    const undoRes = store.undo('sm.mmd');
    expect(undoRes.ok).toBe(true);
    expect(undoRes.text).toBe(SAMPLE_SITEMAP);
    expect(store.isDirty('sm.mmd')).toBe(false);
    expect(store.canRedo('sm.mmd')).toBe(true);

    const redoRes = store.redo('sm.mmd');
    expect(redoRes.ok).toBe(true);
    expect(redoRes.ast.nodes.L001.label).toBe('Catalogue modifié');
    expect(store.isDirty('sm.mmd')).toBe(true);

    unsub();
  });

  it('addChildNode ajoute nœud + arête atomiquement avec ordre et URL auto', () => {
    const store = new EditStore();
    store.registerDiagram(parseMermaidFile(SAMPLE_SITEMAP, 'sm.mmd'));

    const res = store.addChildNode('sm.mmd', 'L001', { label: 'Détail' });
    expect(res.ok).toBe(true);
    expect(res.nodeId).toBe('C001');
    expect(res.ast.nodes.C001.url).toBe('/stays/c001');
    expect(res.ast.nodes.C001.order).toBe('1');
    expect(res.ast.edges.find((e) => e.src === 'L001' && e.dst === 'C001')).toBeDefined();

    // Un seul undo supprime les deux
    store.undo('sm.mmd');
    expect(store.getAst('sm.mmd').nodes.C001).toBeUndefined();
    expect(store.getAst('sm.mmd').edges.find((e) => e.dst === 'C001')).toBeUndefined();
  });

  it('rejette les arêtes dupliquées et les boucles sur soi', () => {
    const store = new EditStore();
    store.registerDiagram(parseMermaidFile(SAMPLE_SITEMAP, 'sm.mmd'));

    expect(store.execute('sm.mmd', {
      type: 'addEdge',
      edge: { src: 'HOME', dst: 'L001', kind: 'navigation' },
    })).toEqual({ ok: false, reason: 'duplicate_edge' });

    expect(store.execute('sm.mmd', {
      type: 'addEdge',
      edge: { src: 'HOME', dst: 'HOME', kind: 'navigation' },
    })).toEqual({ ok: false, reason: 'self_loop' });
  });

  it('gère createNewDiagram et markSaved', () => {
    const store = new EditStore();
    const res = store.createNewDiagram({
      filename: 'PF-NEW.mmd',
      kind: 'userflow',
      id: 'PF-NEW',
      title: 'Nouveau Flux',
      project: 'ECO',
      uc: 'UC-TEST',
    });
    expect(res.ok).toBe(true);
    expect(store.isDirty('PF-NEW.mmd')).toBe(true);
    expect(store.getDirtyFilenames()).toEqual(['PF-NEW.mmd']);

    store.markSaved('PF-NEW.mmd', { lastModified: 2000 });
    expect(store.isDirty('PF-NEW.mmd')).toBe(false);
    expect(store.getEntry('PF-NEW.mmd').lastModified).toBe(2000);
  });

  it('détecte les références externes dans autres .mmd, metadata.json et fiches écran', () => {
    const store = new EditStore();
    const uf = parseMermaidFile(
      '%%@file id=PF1 kind=userflow\n%%@node N1 code=L001 type=ECR\nflowchart LR\n  N1(["L001"])',
      'pf1.mmd'
    );
    const sm = parseMermaidFile(SAMPLE_SITEMAP, 'sm.mmd');

    const refs = store.findExternalReferences(
      'L001',
      'sm.mmd',
      [sm, uf],
      { L001: { title: 'Séjours' } },
      { L001: '# L001' }
    );

    expect(refs.diagrams).toEqual([{ filename: 'pf1.mmd', title: 'pf1', nodeId: 'N1' }]);
    expect(refs.inMetadata).toBe(true);
    expect(refs.hasScreenSheet).toBe(true);
    expect(refs.total).toBe(3);
  });
});
