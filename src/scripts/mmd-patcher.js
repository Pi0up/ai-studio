/**
 * Patcheur chirurgical de fichiers Mermaid + directives sémantiques %%@
 * Ne modifie que les lignes concernées tout en préservant commentaires, indentation, ordre et EOL.
 */

import { parseMermaidFile } from './parser.js';

const INTERNAL_NODE_KEYS = new Set(['id', 'rawLabel', 'shape', 'label', 'pfId', 'pfTitle']);
const INTERNAL_EDGE_KEYS = new Set(['src', 'dst', 'label']);

const SHAPE_DELIMITERS = {
  cyl: ['[(', ')]'],
  stadium: ['(["', '"])'],
  hexagon: ['{{"', '"}}'],
  subroutine: ['[["', '"]]'],
  parallelogram: ['[/"', '"/]'],
  diamond: ['{"', '"}'],
  rect: ['["', '"]'],
  flag: ['>"', '"]'],
};

export function formatKvValue(value) {
  let str;
  if (Array.isArray(value)) {
    str = value.map((v) => String(v).trim()).filter(Boolean).join(',');
  } else {
    str = String(value);
  }

  if (str.includes('"')) {
    str = str.replace(/"/g, "'");
  }

  if (str === '' || /[\s;"'=]/.test(str)) {
    return `"${str}"`;
  }
  return str;
}

function tokenizeDirectivePairs(str) {
  const regex = /([a-zA-Z0-9_-]+)=(?:"([^"]*)"|'([^']*)'|([^\s]+))/g;
  const pairs = [];
  let match;
  while ((match = regex.exec(str)) !== null) {
    pairs.push({
      key: match[1],
      rawToken: match[0],
    });
  }
  return pairs;
}

function isEmptyPatchValue(val) {
  if (val === null || val === undefined || val === '') return true;
  if (Array.isArray(val) && val.length === 0) return true;
  return false;
}

export function patchDirectiveLine(existingLine, prefix, headToken, patchObj) {
  let rest = '';
  if (existingLine) {
    const trimmed = existingLine.trim();
    const afterPrefix = trimmed.slice(prefix.length).trim();
    if (headToken) {
      const firstSpace = afterPrefix.search(/\s/);
      rest = firstSpace === -1 ? '' : afterPrefix.slice(firstSpace + 1);
    } else {
      rest = afterPrefix;
    }
  }

  const pairs = tokenizeDirectivePairs(rest);

  for (const [k, v] of Object.entries(patchObj)) {
    const idx = pairs.findIndex((p) => p.key === k);
    if (isEmptyPatchValue(v)) {
      if (idx !== -1) pairs.splice(idx, 1);
    } else {
      const token = `${k}=${formatKvValue(v)}`;
      if (idx !== -1) {
        pairs[idx].rawToken = token;
      } else {
        pairs.push({ key: k, rawToken: token });
      }
    }
  }

  const parts = [prefix];
  if (headToken) parts.push(headToken);
  if (pairs.length > 0) parts.push(pairs.map((p) => p.rawToken).join(' '));
  return parts.join(' ');
}

export function buildNodeDirectiveLine(node) {
  const patch = {};
  for (const [k, v] of Object.entries(node)) {
    if (INTERNAL_NODE_KEYS.has(k)) continue;
    if (!isEmptyPatchValue(v)) patch[k] = v;
  }
  if (!patch.code && node.id) patch.code = node.id;
  return patchDirectiveLine('', '%%@node', node.id, patch);
}

export function buildEdgeDirectiveLine(edge) {
  const patch = {};
  for (const [k, v] of Object.entries(edge)) {
    if (INTERNAL_EDGE_KEYS.has(k)) continue;
    if (!isEmptyPatchValue(v)) patch[k] = v;
  }
  if (!patch.kind) patch.kind = 'nominal';
  return patchDirectiveLine('', '%%@edge', `${edge.src}>${edge.dst}`, patch);
}

export function defaultShapeForType(type, diagramKind = 'sitemap') {
  if (type === 'HOME' || type === 'C' || type === 'ECR') return 'stadium';
  if (type === 'F') return 'diamond';
  if (type === 'ATT') return 'hexagon';
  if (type === 'CALL') return 'subroutine';
  if (type === 'EXT') return 'parallelogram';
  if (type === 'MOD') return 'flag';
  if (diagramKind === 'userflow' && !type) return 'rect';
  return 'rect';
}

function sanitizeMermaidLabel(text) {
  return String(text || '')
    .replace(/"/g, "'")
    .replace(/\r?\n/g, ' ')
    .trim();
}

function extractDisplayPrefix(existingRawLabel) {
  if (!existingRawLabel) return '';
  const match = /^((?:ND-?\d+|[!#]?[A-Za-z0-9_:@!#-]+)\s+(?:·|[-–—:])\s*)/.exec(existingRawLabel);
  return match ? match[1] : '';
}

export function formatNodeMermaidLine(
  node,
  indent = '  ',
  existingRawLabel = null,
  diagramKind = 'sitemap',
  oldCode = null
) {
  const shape = node.shape || defaultShapeForType(node.type, diagramKind);
  const [openDelim, closeDelim] = SHAPE_DELIMITERS[shape] || SHAPE_DELIMITERS.rect;

  let baseTitle = sanitizeMermaidLabel(node.label || node.code || node.id);
  baseTitle = baseTitle.replace(/\s*⏸\s*/g, ' ').trim();

  let prefix = '';
  if (existingRawLabel !== null) {
    prefix = extractDisplayPrefix(existingRawLabel, oldCode || node.code, node.id);
    if (prefix && oldCode && node.code && oldCode !== node.code && prefix.startsWith(oldCode)) {
      prefix = node.code + prefix.slice(oldCode.length);
    }
  } else if (diagramKind === 'sitemap' && node.code) {
    prefix = `${node.code} · `;
  }

  let fullLabel = `${prefix}${baseTitle}`.trim();
  if (node.break === 'yes' && !fullLabel.includes('⏸')) {
    fullLabel = `${fullLabel} ⏸`;
  }

  // Pour les formes sans guillemets intégrés dans SHAPE_DELIMITERS (ex. cyl), ajouter les guillemets
  if (shape === 'cyl') {
    return `${indent}${node.id}${openDelim}"${fullLabel}"${closeDelim}`;
  }
  return `${indent}${node.id}${openDelim}${fullLabel}${closeDelim}`;
}

export function edgeKindToArrow(kind) {
  if (kind === 'navigation' || kind === 'nominal') return '-->';
  return '-.->';
}

export function formatEdgeSegment(src, dst, arrow, label = '') {
  const cleanLabel = sanitizeMermaidLabel(label);
  const labelPart = cleanLabel ? `|"${cleanLabel}"|` : '';
  return `${src} ${arrow}${labelPart} ${dst}`;
}

function formatEdgeChain(indent, segments) {
  if (segments.length === 0) return '';
  let out = `${indent}${segments[0].src}`;
  for (const seg of segments) {
    const cleanLabel = sanitizeMermaidLabel(seg.label);
    const labelPart = cleanLabel ? `|"${cleanLabel}"|` : '';
    out += ` ${seg.arrow}${labelPart} ${seg.dst}`;
  }
  return out;
}

export function rewriteEdgeLineForRemoval(entry, src, dst) {
  const { indent = '  ', segments } = entry;
  const chains = [];
  let currentChain = [];

  for (const seg of segments) {
    if (seg.src === src && seg.dst === dst) {
      if (currentChain.length > 0) {
        chains.push(currentChain);
        currentChain = [];
      }
    } else {
      if (currentChain.length > 0 && currentChain[currentChain.length - 1].dst !== seg.src) {
        chains.push(currentChain);
        currentChain = [];
      }
      currentChain.push(seg);
    }
  }
  if (currentChain.length > 0) {
    chains.push(currentChain);
  }

  return chains.map((c) => formatEdgeChain(indent, c));
}

export function rewriteEdgeLineForUpdate(entry, src, dst, newArrow, newLabel) {
  const { indent = '  ', segments } = entry;
  const updated = segments.map((seg) => {
    if (seg.src === src && seg.dst === dst) {
      return {
        ...seg,
        arrow: newArrow !== undefined ? newArrow : seg.arrow,
        label: newLabel !== undefined ? newLabel : seg.label,
      };
    }
    return seg;
  });
  return formatEdgeChain(indent, updated);
}

function applyLineOps(lines, ops) {
  const lineActions = new Map(); // lineIndex -> { type: 'replace'|'delete'|'replaceMany', lines: [] }
  const insertsAfter = new Map(); // lineIndex (-1 .. N-1) -> string[]

  for (const op of ops) {
    if (op.type === 'insertAfter') {
      const idx = op.lineIndex;
      if (!insertsAfter.has(idx)) insertsAfter.set(idx, []);
      insertsAfter.get(idx).push(...op.newLines);
    } else {
      lineActions.set(op.lineIndex, op);
    }
  }

  const result = [];
  if (insertsAfter.has(-1)) {
    result.push(...insertsAfter.get(-1));
  }

  for (let i = 0; i < lines.length; i++) {
    const action = lineActions.get(i);
    if (!action) {
      result.push(lines[i]);
    } else if (action.type === 'replace') {
      result.push(action.text);
    } else if (action.type === 'replaceMany') {
      result.push(...action.newLines);
    } else if (action.type === 'delete') {
      // omitted
    }

    if (insertsAfter.has(i)) {
      result.push(...insertsAfter.get(i));
    }
  }

  return result;
}

function maxLine(indices, fallback = -1) {
  if (!indices || indices.length === 0) return fallback;
  return Math.max(...indices);
}

function detectNodeIndent(sourceMap) {
  const entries = Object.values(sourceMap.nodeDeclLines);
  if (entries.length > 0) return entries[0].indent || '  ';
  return '  ';
}

function detectEdgeIndent(sourceMap) {
  if (sourceMap.edgeMermaidLines.length > 0) return sourceMap.edgeMermaidLines[0].indent || '  ';
  return detectNodeIndent(sourceMap);
}

function computeAnchors(ast, linesLen) {
  const sm = ast.sourceMap;
  const lastFileLine = maxLine(sm.fileLines, -1);
  const lastTagLine = maxLine(Object.values(sm.tagLines), lastFileLine);
  const lastNodeDirLine = maxLine(Object.values(sm.nodeDirectiveLines), lastTagLine);
  const allEdgeDirLines = Object.values(sm.edgeDirectiveLines).flat();
  const lastEdgeDirLine = maxLine(allEdgeDirLines, lastNodeDirLine);

  const flowLine = sm.flowchartLine;
  const nodeDeclLineNums = Object.values(sm.nodeDeclLines).map((d) => d.lineIndex);
  const lastNodeDeclLine = maxLine(nodeDeclLineNums, flowLine >= 0 ? flowLine : linesLen - 1);
  const edgeLineNums = sm.edgeMermaidLines.map((e) => e.lineIndex);
  const lastEdgeMermaidLine = maxLine(edgeLineNums, lastNodeDeclLine);

  return {
    lastFileLine,
    lastTagLine,
    lastNodeDirLine,
    lastEdgeDirLine,
    flowLine,
    lastNodeDeclLine,
    lastEdgeMermaidLine,
  };
}

export function patchMermaidText(rawText, filename, command) {
  const ast = parseMermaidFile(rawText, filename);
  const eol = ast.eol || '\n';
  const lines = rawText.split(/\r?\n/);
  const sm = ast.sourceMap;
  const anchors = computeAnchors(ast, lines.length);
  const ops = [];
  const kind = ast.meta?.kind || 'sitemap';

  switch (command.type) {
    case 'updateMeta': {
      const patch = command.patch || {};
      if (sm.fileLines.length > 0) {
        const lineIdx = sm.fileLines[0];
        ops.push({
          type: 'replace',
          lineIndex: lineIdx,
          text: patchDirectiveLine(lines[lineIdx], '%%@file', null, patch),
        });
      } else {
        ops.push({
          type: 'insertAfter',
          lineIndex: -1,
          newLines: [patchDirectiveLine('', '%%@file', null, { id: ast.meta.id, kind, ...patch })],
        });
      }
      break;
    }

    case 'addNode': {
      const node = { ...command.node };
      if (!node.id) throw new Error('addNode requires node.id');
      if (ast.nodes[node.id]) throw new Error(`Node '${node.id}' already exists`);

      ops.push({
        type: 'insertAfter',
        lineIndex: anchors.lastNodeDirLine,
        newLines: [buildNodeDirectiveLine(node)],
      });

      const indent = detectNodeIndent(sm);
      const declLine = formatNodeMermaidLine(node, indent, null, kind);
      if (anchors.flowLine === -1) {
        const dir = kind === 'userflow' ? 'LR' : 'TD';
        ops.push({
          type: 'insertAfter',
          lineIndex: Math.max(anchors.lastEdgeDirLine, lines.length - 1),
          newLines: [`flowchart ${dir}`, declLine],
        });
      } else {
        ops.push({
          type: 'insertAfter',
          lineIndex: anchors.lastNodeDeclLine,
          newLines: [declLine],
        });
      }
      break;
    }

    case 'updateNode': {
      const { nodeId, patch = {} } = command;
      const existingNode = ast.nodes[nodeId];
      if (!existingNode) throw new Error(`Node '${nodeId}' not found`);

      const oldCode = existingNode.code;
      const updatedNode = { ...existingNode, ...patch, id: nodeId };

      // Directive %%@node
      const dirLineIdx = sm.nodeDirectiveLines[nodeId];
      const existingDirLine = dirLineIdx !== undefined ? lines[dirLineIdx] : '';
      const hasExplicitLabelInDir = existingDirLine && /\blabel=/.test(existingDirLine);

      const dirPatch = {};
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'label' && hasExplicitLabelInDir) {
          dirPatch.label = v;
        } else if (!INTERNAL_NODE_KEYS.has(k)) {
          dirPatch[k] = v;
        }
      }

      if (Object.keys(dirPatch).length > 0) {
        if (dirLineIdx !== undefined) {
          ops.push({
            type: 'replace',
            lineIndex: dirLineIdx,
            text: patchDirectiveLine(existingDirLine, '%%@node', nodeId, dirPatch),
          });
        } else {
          ops.push({
            type: 'insertAfter',
            lineIndex: anchors.lastNodeDirLine,
            newLines: [buildNodeDirectiveLine(updatedNode)],
          });
        }
      }

      // Ligne Mermaid de déclaration du nœud
      const needsDeclUpdate =
        patch.label !== undefined ||
        patch.code !== undefined ||
        patch.type !== undefined ||
        patch.shape !== undefined ||
        patch.break !== undefined;

      if (needsDeclUpdate) {
        const declInfo = sm.nodeDeclLines[nodeId];
        if (declInfo) {
          const newDecl = formatNodeMermaidLine(
            updatedNode,
            declInfo.indent,
            declInfo.rawLabel,
            kind,
            oldCode
          );
          ops.push({
            type: 'replace',
            lineIndex: declInfo.lineIndex,
            text: newDecl,
          });
        } else if (anchors.flowLine >= 0) {
          const indent = detectNodeIndent(sm);
          ops.push({
            type: 'insertAfter',
            lineIndex: anchors.lastNodeDeclLine,
            newLines: [formatNodeMermaidLine(updatedNode, indent, null, kind, oldCode)],
          });
        }
      }
      break;
    }

    case 'removeNode': {
      const { nodeId } = command;
      if (!ast.nodes[nodeId]) throw new Error(`Node '${nodeId}' not found`);

      const dirLineIdx = sm.nodeDirectiveLines[nodeId];
      if (dirLineIdx !== undefined) {
        ops.push({ type: 'delete', lineIndex: dirLineIdx });
      }

      const declInfo = sm.nodeDeclLines[nodeId];
      if (declInfo) {
        ops.push({ type: 'delete', lineIndex: declInfo.lineIndex });
      }

      // Supprimer toutes les directives %%@edge connectées
      for (const [key, lineIndices] of Object.entries(sm.edgeDirectiveLines)) {
        const [s, d] = key.split('>');
        if (s === nodeId || d === nodeId) {
          for (const idx of lineIndices) {
            ops.push({ type: 'delete', lineIndex: idx });
          }
        }
      }

      // Mettre à jour ou supprimer les lignes d'arêtes Mermaid connectées
      for (const entry of sm.edgeMermaidLines) {
        const touches = entry.segments.some((seg) => seg.src === nodeId || seg.dst === nodeId);
        if (!touches) continue;
        // Reconstruire en retirant chaque segment touchant nodeId
        let currentEntry = entry;
        for (const seg of entry.segments) {
          if (seg.src === nodeId || seg.dst === nodeId) {
            const nextLines = rewriteEdgeLineForRemoval(currentEntry, seg.src, seg.dst);
            if (nextLines.length === 0) {
              currentEntry = { ...currentEntry, segments: [] };
              break;
            }
            // Recalculer segments restants pour filtrage cumulatif
            currentEntry = {
              ...currentEntry,
              segments: currentEntry.segments.filter((s) => !(s.src === seg.src && s.dst === seg.dst)),
            };
          }
        }
        // Plus simple: passer une copie où tous segments touchant nodeId sont retirés
        const chains = [];
        let chain = [];
        for (const seg of entry.segments) {
          if (seg.src === nodeId || seg.dst === nodeId) {
            if (chain.length > 0) {
              chains.push(chain);
              chain = [];
            }
          } else {
            if (chain.length > 0 && chain[chain.length - 1].dst !== seg.src) {
              chains.push(chain);
              chain = [];
            }
            chain.push(seg);
          }
        }
        if (chain.length > 0) chains.push(chain);
        const newLines = chains.map((c) => formatEdgeChain(entry.indent || '  ', c));
        ops.push({
          type: 'replaceMany',
          lineIndex: entry.lineIndex,
          newLines,
        });
      }
      break;
    }

    case 'addEdge': {
      const edge = { ...command.edge };
      if (!edge.src || !edge.dst) throw new Error('addEdge requires edge.src and edge.dst');

      ops.push({
        type: 'insertAfter',
        lineIndex: anchors.lastEdgeDirLine,
        newLines: [buildEdgeDirectiveLine(edge)],
      });

      const indent = detectEdgeIndent(sm);
      const arrow = edgeKindToArrow(edge.kind);
      const mermaidEdgeLine = `${indent}${formatEdgeSegment(edge.src, edge.dst, arrow, edge.label || '')}`;

      ops.push({
        type: 'insertAfter',
        lineIndex: anchors.lastEdgeMermaidLine,
        newLines: [mermaidEdgeLine],
      });
      break;
    }

    case 'updateEdge': {
      const { src, dst, patch = {} } = command;
      const existingEdge = ast.edges.find((e) => e.src === src && e.dst === dst);
      if (!existingEdge) throw new Error(`Edge '${src}>${dst}' not found`);

      const key = `${src}>${dst}`;
      const dirIndices = sm.edgeDirectiveLines[key] || [];
      const dirPatch = {};
      for (const [k, v] of Object.entries(patch)) {
        if (!INTERNAL_EDGE_KEYS.has(k)) dirPatch[k] = v;
      }

      if (Object.keys(dirPatch).length > 0) {
        if (dirIndices.length > 0) {
          const lineIdx = dirIndices[0];
          ops.push({
            type: 'replace',
            lineIndex: lineIdx,
            text: patchDirectiveLine(lines[lineIdx], '%%@edge', key, dirPatch),
          });
        } else {
          ops.push({
            type: 'insertAfter',
            lineIndex: anchors.lastEdgeDirLine,
            newLines: [buildEdgeDirectiveLine({ ...existingEdge, ...patch })],
          });
        }
      }

      if (patch.kind !== undefined || patch.label !== undefined) {
        const newKind = patch.kind !== undefined ? patch.kind : existingEdge.kind;
        const newArrow = edgeKindToArrow(newKind);
        const newLabel = patch.label !== undefined ? patch.label : (existingEdge.label || '');

        for (const entry of sm.edgeMermaidLines) {
          if (entry.segments.some((s) => s.src === src && s.dst === dst)) {
            ops.push({
              type: 'replace',
              lineIndex: entry.lineIndex,
              text: rewriteEdgeLineForUpdate(entry, src, dst, newArrow, newLabel),
            });
          }
        }
      }
      break;
    }

    case 'removeEdge': {
      const { src, dst } = command;
      const key = `${src}>${dst}`;
      const dirIndices = sm.edgeDirectiveLines[key] || [];
      for (const idx of dirIndices) {
        ops.push({ type: 'delete', lineIndex: idx });
      }

      for (const entry of sm.edgeMermaidLines) {
        if (entry.segments.some((s) => s.src === src && s.dst === dst)) {
          ops.push({
            type: 'replaceMany',
            lineIndex: entry.lineIndex,
            newLines: rewriteEdgeLineForRemoval(entry, src, dst),
          });
        }
      }
      break;
    }

    default:
      throw new Error(`Unknown patch command type: ${command.type}`);
  }

  const nextLines = applyLineOps(lines, ops);
  const nextText = nextLines.join(eol);
  const nextAst = parseMermaidFile(nextText, filename);
  return { text: nextText, ast: nextAst };
}

export function createNewDiagramTemplate({
  kind = 'userflow',
  id = 'NEW-DIAGRAM',
  title = 'Nouveau diagramme',
  project = 'PROJECT',
  uc = 'UC-DEFAULT',
  ucTitle = '',
  statut = 'nominal',
} = {}) {
  if (kind === 'sitemap') {
    const fileMeta = patchDirectiveLine('', '%%@file', null, {
      id,
      project,
      kind: 'sitemap',
      view: 'detailed',
      title,
      version: '1.0',
    });
    return [
      fileMeta,
      '%%@node HOME code=HOME type=HOME access=public roles=ALL url=/ order=1',
      'flowchart TD',
      '  HOME(["HOME · Accueil"])',
      '',
    ].join('\n');
  }

  const metaObj = {
    id,
    project,
    kind: 'userflow',
    view: 'collapsed',
    uc,
    ...(ucTitle ? { uc_title: ucTitle } : {}),
    statut,
    roles: 'USER',
    title,
    version: '1.0',
  };
  const fileMeta = patchDirectiveLine('', '%%@file', null, metaObj);
  return [
    fileMeta,
    '%%@node ND_001 code=HOME type=ECR order=1',
    'flowchart LR',
    '  ND_001(["ND-001 · Point de départ"])',
    '',
  ].join('\n');
}
