import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  formatKvValue,
  patchDirectiveLine,
  patchMermaidText,
  rewriteEdgeLineForRemoval,
  rewriteEdgeLineForUpdate,
  createNewDiagramTemplate,
} from '../src/scripts/mmd-patcher.js';
import { parseMermaidFile } from '../src/scripts/parser.js';

describe('MMD Patcher — Édition chirurgicale des fichiers .mmd', () => {
  it('formate et quote les valeurs de directives %%@', () => {
    expect(formatKvValue('simple')).toBe('simple');
    expect(formatKvValue('hello world')).toBe('"hello world"');
    expect(formatKvValue(['ADMIN', 'HOTE'])).toBe('ADMIN,HOTE');
    expect(formatKvValue('')).toBe('""');
    expect(formatKvValue('a=b')).toBe('"a=b"');
  });

  it('met à jour une ligne directive %%@node en préservant l ordre des clés non touchées', () => {
    const line = '%%@node L001 code=L001 type=L access=public roles=ANONYMOUS,VOYAGEUR url=/stays order=3';
    const patched = patchDirectiveLine(line, '%%@node', 'L001', {
      access: 'protected',
      order: '4',
      tags: ['MVP', 'SP1'],
    });
    expect(patched).toBe(
      '%%@node L001 code=L001 type=L access=protected roles=ANONYMOUS,VOYAGEUR url=/stays order=4 tags=MVP,SP1'
    );

    const removed = patchDirectiveLine(patched, '%%@node', 'L001', { tags: null });
    expect(removed).not.toContain('tags=');
  });

  it('préserve commentaires libres, lignes vides, indentation et CRLF lors des patchs', () => {
    const raw = [
      '%% Commentaire libre en tête',
      '%%@file id=SM kind=sitemap title="Mon Site"',
      '',
      '%%@node HOME code=HOME type=HOME url=/ order=1',
      '%%@edge HOME>L001 kind=navigation',
      'flowchart TD',
      '    %% Commentaire dans flowchart',
      '    HOME(["HOME · Accueil"])',
      '    L001["L001 · Catalogue"]',
      '',
      '    HOME --> L001',
    ].join('\r\n');

    const { text: afterAdd, ast } = patchMermaidText(raw, 'sm.mmd', {
      type: 'addNode',
      node: { id: 'C001', code: 'C001', type: 'C', label: 'Fiche Produit', url: '/produit', order: 1 },
    });

    expect(afterAdd.includes('\r\n')).toBe(true);
    expect(afterAdd).toContain('%% Commentaire libre en tête');
    expect(afterAdd).toContain('    %% Commentaire dans flowchart');
    expect(afterAdd).toContain('    C001(["C001 · Fiche Produit"])');
    expect(ast.nodes.C001).toBeDefined();
    expect(ast.nodes.C001.label).toBe('Fiche Produit');
  });

  it('scinde proprement une chaîne d arêtes Mermaid lors de la suppression d un segment central', () => {
    const entry = {
      lineIndex: 10,
      indent: '  ',
      segments: [
        { src: 'A', dst: 'B', arrow: '-->', label: '' },
        { src: 'B', dst: 'C', arrow: '-->', label: '' },
        { src: 'C', dst: 'D', arrow: '-->', label: '' },
      ],
    };

    expect(rewriteEdgeLineForRemoval(entry, 'B', 'C')).toEqual(['  A --> B', '  C --> D']);
    expect(rewriteEdgeLineForRemoval(entry, 'A', 'B')).toEqual(['  B --> C --> D']);
    expect(rewriteEdgeLineForRemoval(entry, 'C', 'D')).toEqual(['  A --> B --> C']);

    const updated = rewriteEdgeLineForUpdate(entry, 'B', 'C', '-.->', 'alt');
    expect(updated).toBe('  A --> B -.->|"alt"| C --> D');
  });

  it('patche un vrai fichier userflow chaîné (PF-DEPOT-NOM-collapsed.mmd) sans perdre le reste', () => {
    const filePath = path.resolve(__dirname, '../examples/eco-stays/PF-DEPOT-NOM-collapsed.mmd');
    const raw = fs.readFileSync(filePath, 'utf-8');

    // Supprimer l'arête centrale ND_F002 > ND_ACT_UPLOAD
    const res1 = patchMermaidText(raw, 'PF-DEPOT-NOM-collapsed.mmd', {
      type: 'removeEdge',
      src: 'ND_F002',
      dst: 'ND_ACT_UPLOAD',
    });

    expect(res1.ast.edges.find((e) => e.src === 'ND_F002' && e.dst === 'ND_ACT_UPLOAD')).toBeUndefined();
    expect(res1.ast.edges.find((e) => e.src === 'ND_ACT_NEW' && e.dst === 'ND_F002')).toBeDefined();
    expect(res1.ast.edges.find((e) => e.src === 'ND_ACT_UPLOAD' && e.dst === 'ND_ATT_CADASTRE')).toBeDefined();
    expect(res1.text).toContain('ND_D001 --> ND_ACT_NEW --> ND_F002');
    expect(res1.text).toContain('ND_ACT_UPLOAD --> ND_ATT_CADASTRE --> ND_C001_PREV --> ND_ACT_PUBLISH --> ND_L003');

    // Mettre à jour un nœud ATT avec break=yes et label
    const res2 = patchMermaidText(res1.text, 'PF-DEPOT-NOM-collapsed.mmd', {
      type: 'updateNode',
      nodeId: 'ND_ATT_CADASTRE',
      patch: { label: 'Contrôle cadastre', delay: '2m' },
    });
    expect(res2.ast.nodes.ND_ATT_CADASTRE.label).toBe('Contrôle cadastre ⏸');
    expect(res2.ast.nodes.ND_ATT_CADASTRE.delay).toBe('2m');
    expect(res2.text).toContain('ND_ATT_CADASTRE{{"ND-005 · Contrôle cadastre ⏸"}}');
  });

  it('patche un vrai fichier sitemap (sitemap-overview.mmd) : ajout, modification, suppression et meta', () => {
    const filePath = path.resolve(__dirname, '../examples/eco-stays/sitemap-overview.mmd');
    const raw = fs.readFileSync(filePath, 'utf-8');

    // Ajouter nœud + lien
    const r1 = patchMermaidText(raw, 'sitemap-overview.mmd', {
      type: 'addNode',
      node: { id: 'C003', code: 'C003', type: 'C', label: 'CGU', access: 'public', url: '/cgu', order: 8 },
    });
    const r2 = patchMermaidText(r1.text, 'sitemap-overview.mmd', {
      type: 'addEdge',
      edge: { src: 'HOME', dst: 'C003', kind: 'navigation' },
    });
    expect(r2.ast.nodes.C003).toBeDefined();
    expect(r2.ast.edges.find((e) => e.src === 'HOME' && e.dst === 'C003')).toBeDefined();

    // Modifier une arête navigation -> action
    const r3 = patchMermaidText(r2.text, 'sitemap-overview.mmd', {
      type: 'updateEdge',
      src: 'HOME',
      dst: 'C003',
      patch: { kind: 'action', label: 'Pied de page' },
    });
    const edgeAfter = r3.ast.edges.find((e) => e.src === 'HOME' && e.dst === 'C003');
    expect(edgeAfter.kind).toBe('action');
    expect(edgeAfter.label).toBe('Pied de page');
    expect(r3.text).toContain('HOME -.->|"Pied de page"| C003');

    // Modifier métadonnées fichier
    const r4 = patchMermaidText(r3.text, 'sitemap-overview.mmd', {
      type: 'updateMeta',
      patch: { title: 'Nouveau Titre' },
    });
    expect(r4.ast.meta.title).toBe('Nouveau Titre');

    // Supprimer le nœud C003
    const r5 = patchMermaidText(r4.text, 'sitemap-overview.mmd', {
      type: 'removeNode',
      nodeId: 'C003',
    });
    expect(r5.ast.nodes.C003).toBeUndefined();
    expect(r5.ast.edges.find((e) => e.dst === 'C003')).toBeUndefined();
  });

  it('crée des templates valides pour nouveau sitemap et nouveau userflow', () => {
    const smTpl = createNewDiagramTemplate({
      kind: 'sitemap',
      id: 'sitemap-new',
      title: 'Nouvelle Arbo',
      project: 'DEMO',
    });
    const smAst = parseMermaidFile(smTpl, 'sitemap-new.mmd');
    expect(smAst.meta.kind).toBe('sitemap');
    expect(smAst.meta.title).toBe('Nouvelle Arbo');
    expect(smAst.nodes.HOME).toBeDefined();

    const ufTpl = createNewDiagramTemplate({
      kind: 'userflow',
      id: 'PF-DEMO',
      title: 'Parcours Démo',
      project: 'DEMO',
      uc: 'UC-DEMO',
      statut: 'nominal',
    });
    const ufAst = parseMermaidFile(ufTpl, 'PF-DEMO.mmd');
    expect(ufAst.meta.kind).toBe('userflow');
    expect(ufAst.meta.uc).toBe('UC-DEMO');
    expect(ufAst.nodes.ND_001).toBeDefined();
  });
});
