/**
 * Store central d'édition des diagrammes .mmd
 * Gère les snapshots AST/texte, l'historique undo/redo, le statut dirty et les références croisées.
 */

import { parseMermaidFile } from './parser.js';
import { patchMermaidText, createNewDiagramTemplate } from './mmd-patcher.js';

export class EditStore {
  constructor({ maxHistory = 100 } = {}) {
    this.entries = new Map();
    this.listeners = new Set();
    this.maxHistory = maxHistory;
  }

  clear() {
    this.entries.clear();
    this.notify({ type: 'clear' });
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(event) {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  registerDiagram(ast, { lastModified = null, isNew = false } = {}) {
    if (!ast || !ast.filename) return;
    const text = ast.rawMermaid || '';
    this.entries.set(ast.filename, {
      filename: ast.filename,
      originalText: isNew ? '' : text,
      currentText: text,
      ast,
      lastModified,
      isNew,
      undoStack: [],
      redoStack: [],
    });
  }

  reloadDiagram(filename, rawText, lastModified = null) {
    const ast = parseMermaidFile(rawText, filename);
    this.entries.set(filename, {
      filename,
      originalText: rawText,
      currentText: rawText,
      ast,
      lastModified,
      isNew: false,
      undoStack: [],
      redoStack: [],
    });
    this.notify({ type: 'reload', filename, ast });
    return ast;
  }

  getEntry(filename) {
    return this.entries.get(filename) || null;
  }

  getAst(filename) {
    return this.entries.get(filename)?.ast || null;
  }

  execute(filename, command, label = '') {
    return this.executeBatch(filename, [command], label);
  }

  executeBatch(filename, commands, label = '') {
    const entry = this.entries.get(filename);
    if (!entry) return { ok: false, reason: 'not_found' };
    if (!Array.isArray(commands) || commands.length === 0) {
      return { ok: false, reason: 'empty_commands' };
    }

    let workingText = entry.currentText;
    let workingAst = entry.ast;

    for (const cmd of commands) {
      if (cmd.type === 'addEdge') {
        const { src, dst } = cmd.edge || {};
        if (!src || !dst) return { ok: false, reason: 'invalid_edge' };
        if (src === dst) return { ok: false, reason: 'self_loop' };
        if (!workingAst.nodes[src] || !workingAst.nodes[dst]) {
          return { ok: false, reason: 'unknown_node' };
        }
        if (workingAst.edges.some((e) => e.src === src && e.dst === dst)) {
          return { ok: false, reason: 'duplicate_edge' };
        }
      } else if (cmd.type === 'addNode') {
        if (!cmd.node?.id) return { ok: false, reason: 'invalid_node' };
        if (workingAst.nodes[cmd.node.id]) {
          return { ok: false, reason: 'duplicate_node' };
        }
      }

      const patched = patchMermaidText(workingText, filename, cmd);
      workingText = patched.text;
      workingAst = patched.ast;
    }

    entry.undoStack.push({
      text: entry.currentText,
      ast: entry.ast,
      label,
    });
    if (entry.undoStack.length > this.maxHistory) {
      entry.undoStack.shift();
    }
    entry.redoStack = [];
    entry.currentText = workingText;
    entry.ast = workingAst;

    this.notify({ type: 'change', filename, ast: workingAst, label });
    return { ok: true, ast: workingAst, text: workingText };
  }

  generateNextNodeIds(ast, kind = 'sitemap', parentNode = null, explicitType = null) {
    const existingIds = new Set(Object.keys(ast?.nodes || {}));
    const existingCodes = new Set(
      Object.values(ast?.nodes || {}).map((n) => n.code || n.id)
    );

    if (kind === 'userflow') {
      let i = Object.keys(ast?.nodes || {}).length + 1;
      while (existingIds.has(`ND_${String(i).padStart(3, '0')}`)) {
        i++;
      }
      const id = `ND_${String(i).padStart(3, '0')}`;
      return { id, code: id };
    }

    let prefix = explicitType;
    if (!prefix || prefix === 'HOME' || prefix === 'DLG' || prefix === 'ANC' || prefix === 'MOD' || prefix === 'EXT') {
      prefix = parentNode?.type === 'L' || parentNode?.type === 'C' ? 'C' : 'L';
    }

    let num = 1;
    while (true) {
      const candidate = `${prefix}${String(num).padStart(3, '0')}`;
      if (!existingIds.has(candidate) && !existingCodes.has(candidate)) {
        return { id: candidate, code: candidate };
      }
      num++;
    }
  }

  addChildNode(filename, parentId, overrides = {}) {
    const entry = this.entries.get(filename);
    if (!entry) return { ok: false, reason: 'not_found' };

    const ast = entry.ast;
    const parentNode = ast.nodes[parentId];
    if (!parentNode) return { ok: false, reason: 'parent_not_found' };

    const kind = ast.meta?.kind || 'sitemap';
    const isSitemap = kind === 'sitemap';
    const defaultType = isSitemap
      ? (parentNode.type === 'L' || parentNode.type === 'C' ? 'C' : 'L')
      : 'ECR';
    const type = overrides.type || defaultType;

    const generated = this.generateNextNodeIds(ast, kind, parentNode, type);
    const id = overrides.id || generated.id;
    const code = overrides.code || generated.code;

    let nextOrder = 1;
    if (isSitemap) {
      const siblingOrders = ast.edges
        .filter((e) => e.src === parentId && e.kind === 'navigation')
        .map((e) => Number(ast.nodes[e.dst]?.order || 0));
      nextOrder = siblingOrders.length > 0 ? Math.max(...siblingOrders) + 1 : 1;
    } else {
      const allOrders = Object.values(ast.nodes).map((n) => Number(n.order || 0));
      nextOrder = allOrders.length > 0 ? Math.max(...allOrders) + 1 : 1;
    }

    const node = {
      id,
      code,
      type,
      order: overrides.order ?? nextOrder,
      label: overrides.label || (isSitemap ? 'Nouvelle page' : 'Nouvelle étape'),
    };

    if (isSitemap) {
      node.access = overrides.access || parentNode.access || 'public';
      if (overrides.roles || parentNode.roles) {
        node.roles = overrides.roles || parentNode.roles;
      }
      if (overrides.url !== undefined) {
        node.url = overrides.url;
      } else {
        const parentUrl = parentNode.url && parentNode.url !== '/' ? parentNode.url.replace(/\/$/, '') : '';
        node.url = `${parentUrl}/${code.toLowerCase()}`;
      }
    } else if (overrides.ref) {
      node.ref = overrides.ref;
    }

    const edge = {
      src: parentId,
      dst: id,
      kind: overrides.edgeKind || (isSitemap ? 'navigation' : 'nominal'),
    };

    const res = this.executeBatch(
      filename,
      [
        { type: 'addNode', node },
        { type: 'addEdge', edge },
      ],
      `Ajouter ${code}`
    );

    if (!res.ok) return res;
    return { ok: true, nodeId: id, ast: res.ast, text: res.text };
  }

  createNewDiagram({ filename, kind = 'userflow', id, title, project, uc, ucTitle, statut } = {}) {
    if (!filename) return { ok: false, reason: 'invalid_filename' };
    if (this.entries.has(filename)) return { ok: false, reason: 'already_exists' };

    const template = createNewDiagramTemplate({
      kind,
      id: id || filename.replace(/\.mmd$/, ''),
      title,
      project,
      uc,
      ucTitle,
      statut,
    });
    const ast = parseMermaidFile(template, filename);
    this.entries.set(filename, {
      filename,
      originalText: '',
      currentText: template,
      ast,
      lastModified: null,
      isNew: true,
      undoStack: [],
      redoStack: [],
    });
    this.notify({ type: 'create', filename, ast });
    return { ok: true, ast, text: template };
  }

  canUndo(filename) {
    const entry = this.entries.get(filename);
    return Boolean(entry && entry.undoStack.length > 0);
  }

  canRedo(filename) {
    const entry = this.entries.get(filename);
    return Boolean(entry && entry.redoStack.length > 0);
  }

  undo(filename) {
    const entry = this.entries.get(filename);
    if (!entry || entry.undoStack.length === 0) return { ok: false, reason: 'nothing_to_undo' };

    const prev = entry.undoStack.pop();
    entry.redoStack.push({
      text: entry.currentText,
      ast: entry.ast,
      label: prev.label,
    });
    entry.currentText = prev.text;
    entry.ast = parseMermaidFile(prev.text, filename);

    this.notify({ type: 'undo', filename, ast: entry.ast });
    return { ok: true, ast: entry.ast, text: entry.currentText };
  }

  redo(filename) {
    const entry = this.entries.get(filename);
    if (!entry || entry.redoStack.length === 0) return { ok: false, reason: 'nothing_to_redo' };

    const next = entry.redoStack.pop();
    entry.undoStack.push({
      text: entry.currentText,
      ast: entry.ast,
      label: next.label,
    });
    entry.currentText = next.text;
    entry.ast = parseMermaidFile(next.text, filename);

    this.notify({ type: 'redo', filename, ast: entry.ast });
    return { ok: true, ast: entry.ast, text: entry.currentText };
  }

  isDirty(filename) {
    const entry = this.entries.get(filename);
    if (!entry) return false;
    return entry.isNew || entry.currentText !== entry.originalText;
  }

  hasAnyDirty() {
    for (const filename of this.entries.keys()) {
      if (this.isDirty(filename)) return true;
    }
    return false;
  }

  getDirtyFilenames() {
    const out = [];
    for (const filename of this.entries.keys()) {
      if (this.isDirty(filename)) out.push(filename);
    }
    return out;
  }

  markSaved(filename, { text, lastModified } = {}) {
    const entry = this.entries.get(filename);
    if (!entry) return;
    entry.originalText = text !== undefined ? text : entry.currentText;
    entry.isNew = false;
    if (lastModified !== undefined) {
      entry.lastModified = lastModified;
    }
    this.notify({ type: 'save', filename, ast: entry.ast });
  }

  findExternalReferences(code, excludeFilename, allDiagrams = [], metadata = {}, screenSheets = {}) {
    if (!code) {
      return { diagrams: [], inMetadata: false, hasScreenSheet: false, total: 0 };
    }

    const diagrams = [];
    for (const diag of allDiagrams) {
      if (diag.filename === excludeFilename) continue;
      for (const [nodeId, node] of Object.entries(diag.nodes || {})) {
        if ((node.code || nodeId) === code) {
          diagrams.push({
            filename: diag.filename,
            title: diag.meta?.title || diag.filename,
            nodeId,
          });
          break;
        }
      }
    }

    const inMetadata = Boolean(metadata && metadata[code]);
    const safeCode = code.replace(/[:@!#]/g, '_');
    const hasScreenSheet = Boolean(screenSheets && (screenSheets[code] || screenSheets[safeCode]));
    const total = diagrams.length + (inMetadata ? 1 : 0) + (hasScreenSheet ? 1 : 0);

    return { diagrams, inMetadata, hasScreenSheet, total };
  }
}
