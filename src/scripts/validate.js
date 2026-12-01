/**
 * Validation structurelle et guidée par la spec (spec-preview.md)
 * - errors : bloquants à l'enregistrement (syntaxe/structure)
 * - warnings : non bloquants (cohérence spec, complétude)
 */

export const SPEC_VOCABULARY = {
  SITEMAP_TYPES: ['HOME', 'H', 'L', 'F', 'C', 'D', 'E', 'DLG', 'ANC', 'MOD', 'EXT'],
  USERFLOW_TYPES: ['ECR', 'ACT', 'ATT', 'EXT', 'CALL'],
  SITEMAP_EDGE_KINDS: ['navigation', 'action', 'invoke', 'attach'],
  USERFLOW_EDGE_KINDS: ['nominal', 'variant', 'diverge', 'rejoin'],
  ACCESS_VALUES: ['public', 'protected'],
  OBS_VALUES: ['url', 'event', 'none'],
  PERSIST_VALUES: ['volatile', 'persistent', 'external'],
  STATUT_VALUES: ['nominal', 'variante', 'segment'],
};

export function hasSitemapNavCycle(ast) {
  const adj = {};
  for (const id of Object.keys(ast.nodes || {})) {
    adj[id] = [];
  }
  for (const e of ast.edges || []) {
    if (e.kind === 'navigation' && adj[e.src]) {
      adj[e.src].push(e.dst);
    }
  }

  const state = {}; // 0/undefined = unvisited, 1 = visiting, 2 = visited
  function dfs(nodeId) {
    state[nodeId] = 1;
    for (const nextId of adj[nodeId] || []) {
      if (state[nextId] === 1) return true;
      if (!state[nextId] && dfs(nextId)) return true;
    }
    state[nodeId] = 2;
    return false;
  }

  for (const id of Object.keys(adj)) {
    if (!state[id] && dfs(id)) return true;
  }
  return false;
}

export function validateDiagram(ast, { sitemapNodes = {} } = {}) {
  const errors = [];
  const warnings = [];
  const kind = ast?.meta?.kind || 'sitemap';
  const isSitemap = kind === 'sitemap';
  const nodes = ast?.nodes || {};
  const edges = ast?.edges || [];
  const title = ast?.meta?.title || ast?.filename || 'Diagramme';

  // 1. Erreur bloquante : en-tête flowchart/graph manquant
  if (!ast?.sourceMap || ast.sourceMap.flowchartLine < 0) {
    errors.push({
      code: 'SYNTAX_NO_HEADER',
      level: 'error',
      msg: `[${title}] En-tête Mermaid 'flowchart TD|LR' manquant.`,
    });
  }

  // 2. Erreurs bloquantes sur les arêtes
  for (const e of edges) {
    if (!nodes[e.src] || !nodes[e.dst]) {
      errors.push({
        code: 'EDGE_UNKNOWN_NODE',
        level: 'error',
        msg: `[${title}] Liaison ${e.src} > ${e.dst} référence un nœud inexistant.`,
      });
    }
    if (e.src === e.dst) {
      errors.push({
        code: 'EDGE_SELF_LOOP',
        level: 'error',
        msg: `[${title}] Boucle sur soi détectée sur le nœud [${e.src}].`,
      });
    }
  }

  // 3. Erreur bloquante : code dupliqué dans une arborescence
  if (isSitemap) {
    const seenCodes = new Map();
    for (const n of Object.values(nodes)) {
      const code = n.code || n.id;
      if (!code) continue;
      if (seenCodes.has(code)) {
        errors.push({
          code: 'DUPLICATE_CODE',
          level: 'error',
          nodeId: n.id,
          msg: `[${title}] Code canonique '${code}' dupliqué (${seenCodes.get(code)} et ${n.id}).`,
        });
      } else {
        seenCodes.set(code, n.id);
      }
    }

    // 4. Erreur bloquante : cycle dans la hiérarchie navigation
    if (hasSitemapNavCycle(ast)) {
      errors.push({
        code: 'SITEMAP_NAV_CYCLE',
        level: 'error',
        msg: `[${title}] Cycle détecté dans les liaisons hiérarchiques 'navigation'.`,
      });
    }
  }

  // 5. Avertissements sur les nœuds
  const allowedTypes = new Set(isSitemap ? SPEC_VOCABULARY.SITEMAP_TYPES : SPEC_VOCABULARY.USERFLOW_TYPES);
  const hasSitemapIndex = Object.keys(sitemapNodes).length > 0;

  for (const n of Object.values(nodes)) {
    const code = n.code || n.id;

    if (!n.label || !String(n.label).trim()) {
      warnings.push({
        code: 'EMPTY_LABEL',
        level: 'warning',
        nodeId: n.id,
        msg: `[${title}] Le nœud [${code}] n'a pas de libellé.`,
      });
    }

    if (n.type && !allowedTypes.has(n.type)) {
      warnings.push({
        code: 'UNKNOWN_TYPE',
        level: 'warning',
        nodeId: n.id,
        msg: `[${title}] Type '${n.type}' non reconnu sur [${code}].`,
      });
    }

    if (!isSitemap && n.type === 'ECR' && hasSitemapIndex && !sitemapNodes[code]) {
      warnings.push({
        code: 'ECR_ABSENT_SITEMAP',
        level: 'warning',
        nodeId: n.id,
        msg: `Écran [${code}] dans '${title}' absent de l'arborescence.`,
      });
    }

    if (!isSitemap && (n.type === 'ATT' || n.break === 'yes') && (!n.delay || !n.resume)) {
      warnings.push({
        code: 'INCOMPLETE_BREAK',
        level: 'warning',
        nodeId: n.id,
        msg: `[${title}] Rupture/attente [${code}] incomplète (delay ou resume manquant).`,
      });
    }
  }

  // 6. Avertissement : nœuds orphelins dans un sitemap
  if (isSitemap) {
    const isModOrExt = (n) => {
      const code = n.code || n.id;
      return n.type === 'MOD' || n.type === 'EXT' || code.startsWith('M') || code.startsWith('EXT');
    };
    const incomingStructural = new Set(
      edges.filter((e) => e.kind === 'navigation' || e.kind === 'attach').map((e) => e.dst)
    );
    const treeNodes = Object.values(nodes).filter((n) => !isModOrExt(n));
    const roots = treeNodes.filter((n) => !incomingStructural.has(n.id));

    if (treeNodes.length > 1 && roots.length > 1) {
      for (const r of roots) {
        if (r.type === 'HOME' || r.code === 'HOME' || r.id === 'HOME') continue;
        warnings.push({
          code: 'ORPHAN_NODE',
          level: 'warning',
          nodeId: r.id,
          msg: `[${title}] Nœud orphelin [${r.code || r.id}] sans parent hiérarchique.`,
        });
      }
    }
  }

  return {
    errors,
    warnings,
    diagnostics: [...errors, ...warnings],
  };
}
