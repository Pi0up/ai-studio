import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { parseMermaidFile } from '../src/scripts/parser.js';
import { validateDiagram, SPEC_VOCABULARY, hasSitemapNavCycle } from '../src/scripts/validate.js';

describe('Validate — Contrôles syntaxiques, structurels et métier', () => {
  it('valide les jeux de données examples/eco-stays sans aucune erreur bloquante', () => {
    const dir = path.resolve(__dirname, '../examples/eco-stays');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mmd'));
    const sitemapNodes = {};

    const asts = files.map((f) => {
      const ast = parseMermaidFile(fs.readFileSync(path.join(dir, f), 'utf-8'), f);
      if (ast.meta.kind === 'sitemap') {
        for (const n of Object.values(ast.nodes)) {
          sitemapNodes[n.code || n.id] = n;
        }
      }
      return ast;
    });

    for (const ast of asts) {
      const res = validateDiagram(ast, { sitemapNodes });
      expect(res.errors, `${ast.filename} ne doit pas avoir d'erreurs bloquantes`).toEqual([]);
    }
  });

  it('détecte les erreurs bloquantes : header absent, nœud inconnu, boucle, code dupliqué, cycle navigation', () => {
    const noHeaderAst = parseMermaidFile('%%@file id=BAD kind=sitemap\n%%@node A code=A', 'bad.mmd');
    expect(validateDiagram(noHeaderAst).errors.some((e) => e.code === 'SYNTAX_NO_HEADER')).toBe(true);

    const brokenEdgeAst = parseMermaidFile(
      '%%@file id=SM kind=sitemap\nflowchart TD\n  A["A"]\n  A --> Z',
      'sm.mmd'
    );
    expect(validateDiagram(brokenEdgeAst).errors.some((e) => e.code === 'EDGE_UNKNOWN_NODE')).toBe(true);

    const selfLoopAst = parseMermaidFile(
      '%%@file id=SM kind=sitemap\nflowchart TD\n  A["A"]\n  A --> A',
      'sm.mmd'
    );
    expect(validateDiagram(selfLoopAst).errors.some((e) => e.code === 'EDGE_SELF_LOOP')).toBe(true);

    const dupCodeAst = parseMermaidFile(
      '%%@file id=SM kind=sitemap\n%%@node N1 code=L001\n%%@node N2 code=L001\nflowchart TD\n  N1["A"]\n  N2["B"]\n  N1 --> N2',
      'sm.mmd'
    );
    expect(validateDiagram(dupCodeAst).errors.some((e) => e.code === 'DUPLICATE_CODE')).toBe(true);

    const cycleAst = parseMermaidFile(
      '%%@file id=SM kind=sitemap\n%%@edge A>B kind=navigation\n%%@edge B>A kind=navigation\nflowchart TD\n  A["A"]\n  B["B"]\n  A --> B\n  B --> A',
      'sm.mmd'
    );
    expect(hasSitemapNavCycle(cycleAst)).toBe(true);
    expect(validateDiagram(cycleAst).errors.some((e) => e.code === 'SITEMAP_NAV_CYCLE')).toBe(true);
  });

  it('émet des avertissements non bloquants pour nœud orphelin, ECR absent, type inconnu, rupture incomplète', () => {
    const smAst = parseMermaidFile(
      '%%@file id=SM kind=sitemap\n%%@node HOME code=HOME type=HOME\n%%@node ORP code=ORP type=WEIRD\nflowchart TD\n  HOME(["Accueil"])\n  ORP["Orphelin"]',
      'sm.mmd'
    );
    const smRes = validateDiagram(smAst);
    expect(smRes.errors).toEqual([]);
    expect(smRes.warnings.some((w) => w.code === 'ORPHAN_NODE')).toBe(true);
    expect(smRes.warnings.some((w) => w.code === 'UNKNOWN_TYPE')).toBe(true);

    const ufAst = parseMermaidFile(
      '%%@file id=PF1 kind=userflow\n%%@node N1 code=X999 type=ECR\n%%@node N2 type=ATT break=yes\nflowchart LR\n  N1(["X999"])\n  N2{{"Attente ⏸"}}\n  N1 --> N2',
      'pf1.mmd'
    );
    const ufRes = validateDiagram(ufAst, { sitemapNodes: { HOME: { id: 'HOME' } } });
    expect(ufRes.errors).toEqual([]);
    expect(ufRes.warnings.some((w) => w.code === 'ECR_ABSENT_SITEMAP')).toBe(true);
    expect(ufRes.warnings.some((w) => w.code === 'INCOMPLETE_BREAK')).toBe(true);
    expect(SPEC_VOCABULARY.SITEMAP_TYPES).toContain('HOME');
  });
});
