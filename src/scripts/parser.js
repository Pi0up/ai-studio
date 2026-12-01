/**
 * Parseur Syntaxique Mermaid + Directives Sémantiques %%@ (Spec v1.2)
 */

export function parseMermaidFile(rawText, filename) {
  const ast = {
    filename,
    meta: {
      id: filename.replace('.mmd', ''),
      title: filename.replace('.mmd', ''),
      kind: 'sitemap',
    },
    tags: {},
    nodes: {},
    edges: [],
    rawMermaid: rawText,
    direction: 'TD',
    eol: rawText.includes('\r\n') ? '\r\n' : '\n',
    sourceMap: {
      fileLines: [],
      tagLines: {},
      nodeDirectiveLines: {},
      edgeDirectiveLines: {},
      flowchartLine: -1,
      nodeDeclLines: {},
      edgeMermaidLines: [],
    },
  };

  const lines = rawText.split(/\r?\n/);
  const mermaidEntries = [];

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const trimmed = line.trim();
    if (trimmed.startsWith('%%@file')) {
      ast.sourceMap.fileLines.push(lineIndex);
      parseKeyValues(trimmed.slice(7), ast.meta);
    } else if (trimmed.startsWith('%%@tag')) {
      const parts = trimmed.slice(6).trim().split(/\s+/);
      const tagId = parts[0];
      const tagProps = {};
      parseKeyValues(parts.slice(1).join(' '), tagProps);
      ast.tags[tagId] = tagProps;
      ast.sourceMap.tagLines[tagId] = lineIndex;
    } else if (trimmed.startsWith('%%@node')) {
      const parts = trimmed.slice(7).trim().split(/\s+/);
      const nodeId = parts[0];
      const nodeProps = { id: nodeId, code: nodeId };
      parseKeyValues(parts.slice(1).join(' '), nodeProps);
      ast.nodes[nodeId] = nodeProps;
      ast.sourceMap.nodeDirectiveLines[nodeId] = lineIndex;
    } else if (trimmed.startsWith('%%@edge')) {
      const parts = trimmed.slice(7).trim().split(/\s+/);
      const linkPair = parts[0]; // src>dst
      const [src, dst] = linkPair.split('>');
      const edgeProps = { src, dst, kind: 'nominal' };
      parseKeyValues(parts.slice(1).join(' '), edgeProps);
      ast.edges.push(edgeProps);
      const key = `${src}>${dst}`;
      if (!ast.sourceMap.edgeDirectiveLines[key]) {
        ast.sourceMap.edgeDirectiveLines[key] = [];
      }
      ast.sourceMap.edgeDirectiveLines[key].push(lineIndex);
    } else {
      mermaidEntries.push({ lineIndex, line });
    }
  }

  // Kind par défaut selon le nom de fichier
  if (!ast.meta.kind) {
    ast.meta.kind = filename.toLowerCase().includes('sitemap') ? 'sitemap' : 'userflow';
  }

  // Extraction topologique depuis les lignes Mermaid standard
  parseMermaidTopology(mermaidEntries, ast);
  return ast;
}

export function parseKeyValues(str, target) {
  const regex = /([a-zA-Z0-9_-]+)=(?:"([^"]*)"|'([^']*)'|([^\s]+))/g;
  let match;
  while ((match = regex.exec(str)) !== null) {
    const k = match[1];
    const v = match[2] !== undefined ? match[2] : (match[3] !== undefined ? match[3] : match[4]);
    if (k === 'tags' || k === 'roles' || (v && v.includes(',') && !k.includes('label') && !k.includes('title'))) {
      target[k] = v.split(',').map((s) => s.trim());
    } else {
      target[k] = v;
    }
  }
}

export function cleanNodeTitle(rawLabel, code, id) {
  if (!rawLabel) return code || id || '';
  let cleaned = rawLabel.trim();

  // Retire les balises HTML <br/> ou <div>
  cleaned = cleaned.replace(/<br\s*\/?>/gi, ' ').replace(/<\/?[^>]+(>|$)/g, '');

  // Supprime d'abord les préfixes génériques "ND-xxx · " ou "NDxxx · " avant les fragments d'ID (ex: ND_ATT_*)
  cleaned = cleaned.replace(/^ND-?\d+\s*(?:·|\-–—|:)\s*/i, '');

  // Supprime la répétition de l'ID ou du code en préfixe (ex: "L001 · ", "HOME - ")
  const prefixes = [code, id];
  if (id && id.includes('_')) prefixes.push(id.split('_')[0]);

  for (const prefix of prefixes) {
    if (!prefix) continue;
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`^${escaped}\\s*([·\\-–—:]+)\\s*`, 'i');
    cleaned = cleaned.replace(regex, '');
  }

  // Supprime les préfixes de type d'événement dans le libellé (ex: "ND-042 ATT Contrôle", "ND-011 ACT FEAT-X", "ND-010 ECR C010")
  cleaned = cleaned.replace(/^ND-?\d+\s+(?:ACT|ATT|ECR|EXT|CALL)\s+/i, '');
  cleaned = cleaned.replace(/^(?:ACT|ATT|ECR|EXT|CALL)\s*[:·\-–—]?\s+/i, '');

  return cleaned.trim();
}

export function parseMermaidTopology(mInput, ast) {
  const entries = Array.isArray(mInput)
    ? mInput
    : String(mInput)
        .split(/\r?\n/)
        .map((line, lineIndex) => ({ lineIndex, line }));

  if (!ast.sourceMap) {
    ast.sourceMap = {
      fileLines: [],
      tagLines: {},
      nodeDirectiveLines: {},
      edgeDirectiveLines: {},
      flowchartLine: -1,
      nodeDeclLines: {},
      edgeMermaidLines: [],
    };
  }

  const mText = entries.map((e) => e.line).join('\n');
  ast.direction = mText.includes('flowchart LR') || mText.includes('graph LR') ? 'LR' : 'TD';
  const isUserflow = ast.meta.kind === 'userflow';

  const headerRegex = /^\s*(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)\b/i;
  const nodeDeclRegex =
    /^(\s*)([A-Za-z0-9_]+)\s*(?:\[\(\s*["']?(.*?)["']?\s*\)\]|\(\[\s*["']?(.*?)["']?\s*\]\)|\{\{\s*["']?(.*?)["']?\s*\}\}|\[\[\s*["']?(.*?)["']?\s*\]\]|\[\/\s*["']?(.*?)["']?\s*\/\]|\{\s*["']?(.*?)["']?\s*\}|\[\s*["']?(.*?)["']?\s*\]|\>\s*["']?(.*?)["']?\s*\])/;
  const chainStartRegex = /^(\s*)([A-Za-z0-9_]+)\s*(?=(?:-->|-\.->|==>))/;
  const segmentRegex = /^\s*(-->|-\.->|==>)\s*(?:\|["']?([^|]*?)["']?\|\s*)?([A-Za-z0-9_]+)/;

  for (const { lineIndex, line } of entries) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;

    if (headerRegex.test(line)) {
      if (ast.sourceMap.flowchartLine === -1) {
        ast.sourceMap.flowchartLine = lineIndex;
      }
      continue;
    }

    const nodeMatch = nodeDeclRegex.exec(line);
    if (nodeMatch) {
      const indent = nodeMatch[1] || '';
      const id = nodeMatch[2];
      const isCyl = nodeMatch[3] !== undefined;
      const isStadium = nodeMatch[4] !== undefined;
      const isHexagon = nodeMatch[5] !== undefined;
      const isDouble = nodeMatch[6] !== undefined;
      const isParallelogram = nodeMatch[7] !== undefined;
      const isDiamond = nodeMatch[8] !== undefined;
      const isRect = nodeMatch[9] !== undefined;

      const shape = isCyl
        ? 'cyl'
        : isStadium
        ? 'stadium'
        : isHexagon
        ? 'hexagon'
        : isDouble
        ? 'subroutine'
        : isParallelogram
        ? 'parallelogram'
        : isDiamond
        ? 'diamond'
        : isRect
        ? 'rect'
        : 'flag';

      const rawLabel =
        nodeMatch[3] ??
        nodeMatch[4] ??
        nodeMatch[5] ??
        nodeMatch[6] ??
        nodeMatch[7] ??
        nodeMatch[8] ??
        nodeMatch[9] ??
        nodeMatch[10] ??
        id;

      if (!ast.nodes[id]) {
        ast.nodes[id] = { id, code: id };
      }
      const node = ast.nodes[id];
      node.rawLabel = rawLabel;
      node.shape = shape;
      ast.sourceMap.nodeDeclLines[id] = { lineIndex, indent, shape, rawLabel };

      // Déduction automatique du type pour les userflows si non déjà fourni par %%@node
      if (isUserflow && !node.type) {
        if (isHexagon || /\bATT\b/.test(rawLabel)) {
          node.type = 'ATT';
        } else if (isDouble || /\bCALL\b/.test(rawLabel)) {
          node.type = 'CALL';
        } else if (isParallelogram || /\bEXT\b/.test(rawLabel)) {
          node.type = 'EXT';
        } else if (isStadium || /\bECR\b/.test(rawLabel)) {
          node.type = 'ECR';
        } else if (isRect) {
          if (node.ref?.startsWith('FEAT-') || /\bFEAT-/.test(rawLabel) || /\bACT\b/.test(rawLabel)) {
            node.type = 'ACT';
          } else {
            node.type = 'ACT'; // Par défaut en userflow, un rectangle représente une étape d'action
          }
        }
      }

      // Détection de la rupture ⏸ dans le libellé si non déclarée en directive
      if (rawLabel.includes('⏸') && !node.break) {
        node.break = 'yes';
      }

      if (!node.label) {
        node.label = cleanNodeTitle(rawLabel, node.code, id);
      }
      continue;
    }

    const chainStart = chainStartRegex.exec(line);
    if (chainStart) {
      const indent = chainStart[1] || '';
      let currSrc = chainStart[2];
      let rest = line.slice(chainStart[0].length);
      const segments = [];

      while (rest.length > 0) {
        const segMatch = segmentRegex.exec(rest);
        if (!segMatch) break;
        const arrow = segMatch[1];
        const edgeLabel = segMatch[2] ?? '';
        const dst = segMatch[3];
        segments.push({ src: currSrc, dst, arrow, label: edgeLabel });
        currSrc = dst;
        rest = rest.slice(segMatch[0].length);
      }

      if (segments.length > 0 && /^\s*;?\s*$/.test(rest)) {
        ast.sourceMap.edgeMermaidLines.push({ lineIndex, indent, segments });
        for (const seg of segments) {
          const existing = ast.edges.find((e) => e.src === seg.src && e.dst === seg.dst);
          if (!existing) {
            ast.edges.push({
              src: seg.src,
              dst: seg.dst,
              label: seg.label || '',
              kind: seg.arrow === '-.->' ? 'variant' : (ast.meta.kind === 'sitemap' ? 'navigation' : 'nominal'),
            });
          } else if (seg.label && !existing.label) {
            existing.label = seg.label;
          }
        }
      }
    }
  }

  // Pour tous les nœuds ayant un label, appliquer le nettoyage
  for (const n of Object.values(ast.nodes)) {
    if (n.label) {
      n.label = cleanNodeTitle(n.label, n.code, n.id);
    }
  }
}
