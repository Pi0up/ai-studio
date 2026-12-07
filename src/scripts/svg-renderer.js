/**
 * Moteur de Rendu SVG Vectoriel Natif (Spec v1.3)
 * Élimine la pixellisation via un rendu vectoriel SVG pur, canevas infini,
 * icônes vectorielles SVG natives (sans dépendance webfont), cartes ACT sans bordure, titre sur deux lignes, et tracés visibles.
 */

import { renderIconSvg } from './icons.js';

export function renderSvgCanvas(ast, layout, state, urlMap = {}) {
  const isSitemap = ast.meta.kind === 'sitemap';
  const width = layout.width;
  const height = layout.height;
  const cardW = 200;
  const cardH = 118;

  const b = layout.bounds || { minX: 0, minY: 0, maxX: width, maxY: height };

  let svg = `<svg class="dg-canvas" id="main-svg" width="100%" height="100%" data-width="${width}" data-height="${height}" data-min-x="${b.minX}" data-min-y="${b.minY}" data-max-x="${b.maxX}" data-max-y="${b.maxY}" xmlns="http://www.w3.org/2000/svg">`;

  // 1. Définition des Motifs Vectoriels (Pas de pixellisation) et Marqueurs
  svg += `<defs>
    <!-- Grille de points vectorielle pure (Spec §3.2 & v1.3) -->
    <pattern id="canvas-dots" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="12" cy="12" r="1.2" fill="var(--dg-dot)" />
    </pattern>

    <!-- Marqueurs de Flèche -->
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--dg-edge)" />
    </marker>
    <marker id="arrow-cross" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--dg-edge-cross)" />
    </marker>
    <marker id="arrow-call" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--dg-call)" />
    </marker>
    <marker id="arrow-ext" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--dg-ext)" />
    </marker>
  </defs>`;

  // Fond Vectoriel Infini couvrant 100% du viewport
  svg += `<rect id="canvas-bg" width="100%" height="100%" fill="url(#canvas-dots)" />`;

  // Conteneur Vectoriel soumis aux transformations Pan & Zoom (sans perte de netteté)
  svg += `<g id="viewport-content" transform="translate(0, 0) scale(1)">`;

  // 2. Lignes de Niveau (Arborescence)
  if (isSitemap && state.layers.levels) {
    svg += `<g class="level-lines">`;
    const gapY = 72;
    for (let lvl = 0; lvl <= layout.maxLevel; lvl++) {
      const lineY = 60 + lvl * (cardH + gapY) + cardH + (gapY / 2);
      svg += `<line x1="20" y1="${lineY}" x2="${width - 20}" y2="${lineY}" />`;
      svg += `<text x="30" y="${lineY - 6}">Niveau ${lvl}</text>`;
    }
    svg += `</g>`;
  }

  // 3. Cadre des Modules Transverses
  if (isSitemap && layout.moduleCount > 0) {
    const bandY = layout.bottomModulesY - 24;
    svg += `<g class="module-band">
      <rect x="30" y="${bandY}" width="${width - 60}" height="${cardH + 50}" fill="none" stroke="var(--border-color)" stroke-dasharray="4 4" rx="8" />
      <text x="44" y="${bandY + 18}" fill="var(--dg-muted)" font-size="11" font-weight="700">MODULES TRANSVERSES (HORS ARBRE)</text>
    </g>`;
  }

  // 3.bis Cadre des Services Externes (Hors Arbre)
  if (isSitemap && layout.externalCount > 0) {
    const bandY = layout.bottomExternalsY - 24;
    svg += `<g class="external-band">
      <rect x="30" y="${bandY}" width="${width - 60}" height="${cardH + 50}" fill="none" stroke="var(--dg-ext)" stroke-dasharray="6 4" rx="8" />
      <text x="44" y="${bandY + 18}" fill="var(--dg-ext)" font-size="11" font-weight="700">SERVICES EXTERNES (HORS ARBRE)</text>
    </g>`;
  }

  // 3b. Couloirs de Parcours Empilés (Vue Cas d'Usage — UC)
  if (Array.isArray(layout.tracks) && layout.tracks.length > 0) {
    svg += `<g class="uc-tracks">`;
    layout.tracks.forEach((tr) => {
      svg += renderJourneyTrack(tr);
    });
    svg += `</g>`;
  }

  // 4. Tracé des Liens (Edges) — Garanti Visible avec <path>
  const isEditable = Boolean(state?.editMode) && ast.meta?.kind !== 'uc';
  svg += `<g class="dg-edges">`;
  ast.edges.forEach((e) => {
    const p1 = layout.positions[e.src];
    const p2 = layout.positions[e.dst];
    if (!p1 || !p2) return;

    const editAttrs = isEditable ? ` data-src="${escapeXml(e.src)}" data-dst="${escapeXml(e.dst)}"` : '';
    const editClass = isEditable ? ' dg-edge-editable' : '';
    const hitPath = (d) =>
      isEditable ? `<path class="dg-edge-hit" d="${d}" stroke="transparent" stroke-width="14" fill="none" />` : '';

    if (isSitemap) {
      if (e.kind === 'navigation') {
        const sx = p1.x + p1.w / 2;
        const sy = p1.y + p1.h;
        const ex = p2.x + p2.w / 2;
        const ey = p2.y;
        const midY = sy + (ey - sy) / 2;
        const pathD = `M ${sx} ${sy} L ${sx} ${midY} L ${ex} ${midY} L ${ex} ${ey}`;
        svg += `<g class="dg-edge${editClass}"${editAttrs}><path d="${pathD}" marker-end="url(#arrow)" />${hitPath(pathD)}</g>`;
      } else if (state.layers.renvois) {
        const { pathD, midX, midY } = computeSitemapCrossPath(p1, p2);
        svg += `<g class="dg-edge cross${editClass}"${editAttrs}><path d="${pathD}" marker-end="url(#arrow-cross)" />${hitPath(pathD)}`;
        if (e.label) {
          const lbl = escapeXml(e.label);
          const lblWidth = Math.max(40, lbl.length * 6.5 + 12);
          svg += `<g class="edge-label" transform="translate(${midX}, ${midY})">
            <rect x="${-lblWidth / 2}" y="-9" width="${lblWidth}" height="18" rx="4" fill="var(--bg-app)" stroke="var(--dg-edge-cross)" stroke-width="1" />
            <text x="0" y="3.5" fill="var(--text-muted)" font-size="9" font-weight="600" text-anchor="middle">${lbl}</text>
          </g>`;
        }
        svg += `</g>`;
      }
    } else {
      // Userflow : liens horizontaux ou coudés
      const sx = p1.x + p1.w;
      const sy = p1.y + p1.h / 2;
      const ex = p2.x;
      const ey = p2.y + p2.h / 2;

      let edgeClass = 'dg-edge';
      let markerId = 'arrow';
      const srcNode = ast.nodes[e.src];

      if (srcNode?.type === 'CALL') {
        edgeClass += ' call';
        markerId = 'arrow-call';
      } else if (srcNode?.type === 'EXT') {
        edgeClass += ' ext';
        markerId = 'arrow-ext';
      }
      if (e.kind === 'variant' || e.kind === 'diverge' || e.kind === 'rejoin') {
        edgeClass += ' cross';
      }

      let pathD = `M ${sx} ${sy} L ${ex} ${ey}`;
      if (Math.abs(sy - ey) > 10) {
        const midX = sx + (ex - sx) / 2;
        pathD = `M ${sx} ${sy} C ${midX} ${sy}, ${midX} ${ey}, ${ex} ${ey}`;
      }

      svg += `<g class="${edgeClass}${editClass}"${editAttrs}><path d="${pathD}" marker-end="url(#${markerId})" />${hitPath(pathD)}</g>`;
    }
  });
  svg += `</g>`;

  // 5. Nœuds (Cartes Pages, ACT sans bordure, CALL, EXT)
  svg += `<g class="dg-nodes">`;
  Object.entries(layout.positions).forEach(([nId, pos]) => {
    const node = ast.nodes[nId];
    if (node) {
      svg += renderSingleNode(node, pos, ast, state, urlMap);
    }
  });
  svg += `</g>`;

  if (isEditable) {
    svg += `<g id="edit-rubberband-layer"></g>`;
  }

  svg += `</g>`; // Fin #viewport-content
  svg += `</svg>`;
  return svg;
}

export function renderCardBadge(type, { x = 0, y = 0, radius = 12, size = 14 } = {}) {
  let bColor = 'var(--bubble-peach)';
  let matSymbol = 'smartphone';
  let iconFill = '#2b3a55';

  if (type === 'a11y') {
    bColor = 'var(--bubble-amber)';
    matSymbol = 'accessibility_new';
  } else if (type === 'entry') {
    bColor = 'var(--bubble-blue)';
    matSymbol = 'login';
  } else if (type === 'info') {
    bColor = 'var(--bubble-lavender)';
    matSymbol = 'info';
  } else if (type === 'lock') {
    bColor = '#475569';
    matSymbol = 'lock';
    iconFill = '#ffffff';
  }

  const iconSvg = renderIconSvg(matSymbol, {
    x: -size / 2,
    y: -size / 2,
    size,
    fill: iconFill,
  });

  return `<g class="dg-badge badge-${escapeXml(type)}" data-badge="${escapeXml(type)}" transform="translate(${x}, ${y})"><circle cx="0" cy="0" r="${radius}" fill="${bColor}" stroke="#ffffff" stroke-width="1.5" /><g class="dg-badge-icon" transform="translate(0, 0)">${iconSvg}</g></g>`;
}

export function renderCardTag(tag, { x = 0, y = 0, width = 40, height = 18, color = 'var(--tag-blue)', label = '' } = {}) {
  const displayLabel = truncate(label || tag, 6);
  return `<g class="dg-tag tag-${escapeXml(tag)}" data-tag="${escapeXml(tag)}" transform="translate(${x}, ${y})"><rect width="${width}" height="${height}" rx="3" fill="var(--dg-card)" stroke="${color}" stroke-width="1.5" /><text x="${width / 2}" y="${height / 2 + 3}" fill="${color}" font-size="8" font-weight="700" text-anchor="middle">${escapeXml(displayLabel)}</text></g>`;
}

export function escapeXml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderJourneyTrack(tr) {
  const st = (tr.statut || 'nominal').toLowerCase();
  let accentColor = 'var(--primary)';
  let badgeBg = 'rgba(37, 99, 235, 0.14)';
  let badgeText = 'var(--primary)';
  let badgeLabel = 'NOMINAL';

  if (st === 'variante' || st === 'variant') {
    accentColor = '#f59e0b';
    badgeBg = 'rgba(245, 158, 11, 0.16)';
    badgeText = '#d97706';
    badgeLabel = 'VARIANTE';
  } else if (st === 'segment') {
    accentColor = 'var(--dg-call)';
    badgeBg = 'rgba(139, 77, 255, 0.15)';
    badgeText = 'var(--dg-call)';
    badgeLabel = 'SEGMENT';
  } else if (st === 'expanded' || tr.view === 'expanded') {
    accentColor = '#0284c7';
    badgeBg = 'rgba(2, 132, 199, 0.15)';
    badgeText = '#0284c7';
    badgeLabel = 'DÉPLIÉ';
  }

  let metaInfo = '';
  if (tr.diverge) {
    metaInfo += `Diverge : ${tr.diverge}`;
    if (tr.rejoint) metaInfo += `  ➔  Rejoint : ${tr.rejoint}`;
  } else if (tr.atterrissage) {
    metaInfo += `Atterrissage : ${tr.atterrissage}`;
  }
  if (tr.obj) {
    metaInfo += (metaInfo ? '   ·   ' : '') + `Objectif : ${tr.obj}`;
  }

  return `
    <g class="uc-journey-track" data-pf-id="${escapeXml(tr.id)}">
      <rect x="${tr.x}" y="${tr.y}" width="${tr.w}" height="${tr.h}" rx="10" fill="var(--dg-frame)" stroke="var(--dg-frame-border)" stroke-width="1.5" />
      <rect x="${tr.x}" y="${tr.y}" width="6" height="${tr.h}" rx="3" fill="${accentColor}" />
      <line x1="${tr.x + 6}" y1="${tr.y + 44}" x2="${tr.x + tr.w}" y2="${tr.y + 44}" stroke="var(--dg-frame-border)" stroke-width="1" />

      <g class="uc-track-header-group" data-pf-id="${escapeXml(tr.id)}" style="cursor:pointer;">
        <rect x="${tr.x + 18}" y="${tr.y + 11}" width="74" height="22" rx="4" fill="${badgeBg}" />
        <text x="${tr.x + 55}" y="${tr.y + 25}" fill="${badgeText}" font-size="10" font-weight="700" text-anchor="middle">${badgeLabel}</text>

        <text x="${tr.x + 104}" y="${tr.y + 26}" fill="var(--dg-code)" font-size="11" font-family="monospace" font-weight="700">${escapeXml(tr.id)}</text>
        <text x="${tr.x + 104 + tr.id.length * 7.2 + 12}" y="${tr.y + 26}" fill="var(--dg-title)" font-size="13" font-weight="700">${escapeXml(tr.title)}</text>

        ${metaInfo ? `<text x="${tr.x + tr.w - 130}" y="${tr.y + 26}" fill="var(--dg-muted)" font-size="11" font-weight="600" text-anchor="end">${escapeXml(metaInfo)}</text>` : ''}

        <rect x="${tr.x + tr.w - 114}" y="${tr.y + 10}" width="98" height="24" rx="5" fill="var(--bg-app)" stroke="var(--border-color)" stroke-width="1" />
        <text x="${tr.x + tr.w - 65}" y="${tr.y + 25}" fill="var(--primary)" font-size="10" font-weight="700" text-anchor="middle">Isoler parcours ➔</text>
      </g>
    </g>
  `;
}

export function renderSingleNode(node, pos, ast, state, urlMap) {
  const code = node.code || node.id;
  const canonical = state?.metadata?.[code] || state?.sitemapNodes?.[code] || {};

  const type = node.type || canonical.template || (code.startsWith('H') ? 'H' : 'L');
  const subtype = node.subtype || canonical.subtype || (type === 'ECR' ? (canonical.template || 'ECR') : type);
  const isHome = type === 'HOME' || code === 'HOME' || canonical.template === 'HOME';
  const isAct = node.type === 'ACT' || pos.isAct;
  const isAtt = node.type === 'ATT' || pos.isAtt;
  const isCall = type === 'CALL';
  const isExt = type === 'EXT';
  const isProtected = (node.access || canonical.access) === 'protected';
  const isAccent = (node.tone || canonical.tone) === 'accent';
  const isState = code.includes(':');
  const effUrl = node.url || canonical.url || '';
  const isDynamic =
    node.dynamic === 'yes' ||
    canonical.dynamic === true ||
    canonical.dynamic === 'yes' ||
    Boolean(effUrl && (effUrl.includes('[') || effUrl.includes(':')));

  const w = pos.w || 200;
  const h = pos.h || 118;
  const x = pos.x;
  const y = pos.y;

  // Calcul d'URL Relative (avec résolution sur le registre canonique pour les écrans de parcours)
  const relativeUrl = urlMap[node.id]?.relative || urlMap[code]?.relative || effUrl || '/';
  const urlMode = isHome ? 'Absolu' : 'Relatif';

  // Filtrage par Rôle
  const effectiveRoles = node.roles || canonical.roles;
  let isDimmed = false;
  if (state.selectedRole && state.selectedRole !== 'ALL') {
    const roles = Array.isArray(effectiveRoles) ? effectiveRoles : (effectiveRoles ? [effectiveRoles] : ['ALL']);
    if (!roles.includes('ALL') && !roles.includes(state.selectedRole)) {
      isDimmed = true;
    }
  }

  // Couverture Parcours
  let isUncovered = false;
  let flowCount = 0;
  if (state.layers.coverage && ast.meta.kind === 'sitemap') {
    const occs = (state.globalIndex[code] || []).filter((o) => o.diagramKind === 'userflow');
    flowCount = occs.length;
    isUncovered = flowCount === 0;
  }

  // Styles de base de carte
  const cardClasses = ['dg-card'];
  if (isDimmed) cardClasses.push('dimmed');
  if (isUncovered) cardClasses.push('uncovered');
  if (isAct) cardClasses.push('act-card');
  if (isAtt) cardClasses.push('att-card');
  const cardClass = cardClasses.join(' ');

  let strokeColor = 'var(--dg-card-border)';
  let strokeWidth = '1';
  let strokeDashArray = '';

  if (isHome) {
    strokeColor = 'var(--dg-home)';
    strokeWidth = '3';
  } else if (isCall) {
    strokeColor = 'var(--dg-call)';
    strokeWidth = '2';
  } else if (isExt) {
    strokeColor = 'var(--dg-ext)';
    strokeWidth = '2';
  } else if (isAtt) {
    strokeColor = 'var(--dg-att)';
    strokeWidth = '1.5';
    strokeDashArray = '4 4';
  }

  let fillBg = 'var(--dg-card)';
  if (isAccent) fillBg = 'var(--dg-fill-accent)';
  else if (isState) fillBg = 'var(--dg-fill-state)';
  if (isAct) {
    strokeColor = 'none';
    strokeWidth = '0';
  }

  let svg = `<g class="${cardClass}" data-id="${escapeXml(node.id)}" data-code="${escapeXml(code)}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}" transform="translate(${x}, ${y})">`;

  // Pile dynamique (+3px et +6px)
  if (isDynamic && !isAct && !isAtt) {
    svg += `<rect x="6" y="6" width="${w}" height="${h}" rx="5" fill="var(--dg-stack-2)" stroke="var(--dg-card-border)" stroke-width="1" />`;
    svg += `<rect x="3" y="3" width="${w}" height="${h}" rx="5" fill="var(--dg-stack-1)" stroke="var(--dg-card-border)" stroke-width="1" />`;
  }

  // Rectangle Principal
  const dashAttr = strokeDashArray ? ` stroke-dasharray="${strokeDashArray}"` : '';
  svg += `<rect class="card-main" width="${w}" height="${h}" rx="5" fill="${fillBg}" stroke="${strokeColor}" stroke-width="${strokeWidth}"${dashAttr} />`;

  // Icône d'Action ACT ou ATT
  if (isAct) {
    svg += renderIconSvg('ads_click', { x: 14, y: 10, size: 18, fill: 'var(--primary)' });
    svg += `<text x="38" y="22" fill="var(--primary)" font-size="10" font-weight="700">ACTION</text>`;
  } else if (isAtt) {
    svg += renderIconSvg('schedule', { x: 14, y: 10, size: 18, fill: 'var(--dg-att)' });
    svg += `<text x="38" y="22" fill="var(--dg-att)" font-size="10" font-weight="700">ATTENTE</text>`;
  } else {
    // 1. URL Relative / Externe
    const dispUrl = isExt ? (effUrl || relativeUrl) : relativeUrl;
    svg += `<text x="12" y="20" fill="var(--dg-url)" font-size="10" font-family="monospace">${escapeXml(truncate(dispUrl, 18))}</text>`;
    svg += `<text x="12" y="31" fill="var(--dg-muted)" font-size="8">${isExt ? 'Externe' : urlMode}</text>`;
  }

  // 2. Titre sur 2 Lignes sans ID Répété
  const rawTitle = node.label || canonical.title || code;
  const cleanTitle = rawTitle.replace(/\s*⏸\s*/g, ' ').trim();
  const [line1, line2] = splitTitleTwoLines(cleanTitle, 18);

  const titleY = line2 ? 56 : 64;
  svg += `<text x="${w / 2}" y="${titleY}" fill="var(--dg-title)" font-size="12" font-weight="700" text-anchor="middle">
    <tspan x="${w / 2}" dy="0">${escapeXml(line1)}</tspan>
    ${line2 ? `<tspan x="${w / 2}" dy="16">${escapeXml(line2)}</tspan>` : ''}
  </text>`;

  // Marqueur de rupture ⏸ (Cercle ardoise en coin haut-gauche)
  const hasBreak = node.break === 'yes' || rawTitle.includes('⏸') || (node.rawLabel && node.rawLabel.includes('⏸'));
  if (hasBreak) {
    svg += `<circle cx="4" cy="4" r="11" fill="#5d6475" stroke="#ffffff" stroke-width="1.5" />`;
    svg += renderIconSvg('pause', { x: -2, y: -2, size: 12, fill: '#ffffff' });
  }

  // 3. Pastille d'Ordre (sitemap uniquement, si calque activé)
  if (state.layers.numbers && ast.meta.kind === 'sitemap') {
    const ord = String(node.order || 1).padStart(2, '0');
    svg += `<circle cx="22" cy="${h - 20}" r="10" fill="var(--order-circle)" />`;
    svg += `<text x="22" y="${h - 16}" fill="#fff" font-size="9" font-weight="700" text-anchor="middle">${ord}</text>`;
  }

  // 4. Code & Type/Subtype (Bas-droite)
  const displayedSubtype = isAtt ? 'Attente' : (isAct ? 'Action' : (isExt ? 'Externe' : subtype));
  svg += `<text x="${w - 12}" y="${h - 22}" fill="var(--dg-code)" font-size="9" font-weight="700" text-anchor="end">${escapeXml(code)}</text>`;
  svg += `<text x="${w - 12}" y="${h - 10}" fill="var(--dg-type)" font-size="9" text-anchor="end">${escapeXml(displayedSubtype)}</text>`;

  // 5. Bulles / Badges d'Icônes Vectorielles (Coin Haut-Droit débordant & stackés verticalement vers le bas)
  const bubbles = [];
  if (!isAct && !isAtt) {
    if (node.icon) {
      const icons = Array.isArray(node.icon) ? node.icon : [node.icon];
      icons.forEach((ic) => bubbles.push(ic));
    }
    if (isProtected) bubbles.push('lock');

    if (bubbles.length > 0) {
      const badgeRadius = 12;
      const badgeOverlap = 2; // Recouvrement de 2px
      const stepY = badgeRadius * 2 - badgeOverlap; // 22px
      const containerX = w - 16;
      const containerY = -2;

      svg += `<g class="card-badges" transform="translate(${containerX}, ${containerY})">`;
      // Stacking vers le bas : 1ère à translate(0, 0), les suivantes en dessous et au-dessus visuellement
      bubbles.forEach((b, idx) => {
        const by = idx * stepY;
        svg += renderCardBadge(b, { x: 0, y: by, radius: badgeRadius, size: 14 });
      });
      svg += `</g>`;
    }
  }

  // 6. Tags (Coin Haut-Droit, groupés et alignés verticalement du haut vers le bas)
  if (state.layers.tags && node.tags && !isAct) {
    const tags = Array.isArray(node.tags) ? node.tags : [node.tags];
    const tagWidth = 40;
    const tagHeight = 18;
    const stepY = 22;
    const badgesOffset = bubbles.length > 0 ? 24 : 0;
    const containerX = w - 10 - badgesOffset - tagWidth;
    const containerY = -8;

    svg += `<g class="card-tags" transform="translate(${containerX}, ${containerY})">`;
    tags.slice(0, 3).forEach((tg, idx) => {
      const ty = idx * stepY;
      const tagDecl = ast.tags?.[tg];
      const colorMap = {
        blue: 'var(--tag-blue)',
        red: 'var(--tag-red)',
        gray: 'var(--tag-gray)',
        green: 'var(--tag-green)',
        orange: 'var(--tag-orange)',
      };
      const tColor = tagDecl?.color
        ? (colorMap[tagDecl.color] || tagDecl.color)
        : (tg === 'MVP' ? 'var(--tag-blue)' : (tg === 'SP1' ? 'var(--tag-green)' : 'var(--tag-orange)'));

      svg += renderCardTag(tg, { x: 0, y: ty, width: tagWidth, height: tagHeight, color: tColor, label: tg });
    });
    svg += `</g>`;
  }

  // 7. Avatars (Coin Bas-Droit / Haut-Droit)
  const avatarSource = node.who || effectiveRoles;
  if (state.layers.avatars && avatarSource && !isAct) {
    const roles = Array.isArray(avatarSource) ? avatarSource : [avatarSource];
    roles.slice(0, 2).forEach((r, idx) => {
      const ax = w - 16 - idx * 20;
      const ay = h + 8;
      const initial = String(r).slice(0, 2).toUpperCase();
      svg += `<circle cx="${ax}" cy="${ay}" r="9" fill="#6366f1" stroke="#fff" stroke-width="2" />`;
      svg += `<text x="${ax}" y="${ay + 3}" fill="#fff" font-size="8" font-weight="700" text-anchor="middle">${escapeXml(initial)}</text>`;
    });
  }

  // 8. Badge Couverture
  if (state.layers.coverage && ast.meta.kind === 'sitemap') {
    const badgeBg = isUncovered ? '#ef4444' : '#10b981';
    const txt = isUncovered ? '0 parcours' : `${flowCount} parcours`;
    svg += `<rect x="12" y="${h - 18}" width="65" height="14" rx="3" fill="${badgeBg}" />`;
    svg += `<text x="44" y="${h - 8}" fill="#fff" font-size="8" font-weight="700" text-anchor="middle">${txt}</text>`;
  }

  // 9. Poignées graphiques en Mode Édition
  if (Boolean(state?.editMode) && ast.meta?.kind !== 'uc') {
    const isSitemap = ast.meta?.kind === 'sitemap';
    const addX = isSitemap ? w / 2 : w;
    const addY = isSitemap ? h : h / 2;
    const connX = isSitemap ? w : w / 2;
    const connY = isSitemap ? h / 2 : h;
    const delX = hasBreak ? 22 : 0;
    const delY = 0;

    svg += `<g class="card-edit-handles" data-id="${escapeXml(node.id)}">
      <g class="edit-handle edit-handle-add" data-id="${escapeXml(node.id)}" transform="translate(${addX}, ${addY})">
        <title>${isSitemap ? 'Ajouter une page enfant' : 'Ajouter étape suivante'}</title>
        <circle cx="0" cy="0" r="10" />
        <path d="M -4 0 L 4 0 M 0 -4 L 0 4" stroke="#ffffff" stroke-width="2" stroke-linecap="round" />
      </g>
      <g class="edit-handle edit-handle-connect" data-id="${escapeXml(node.id)}" transform="translate(${connX}, ${connY})">
        <title>Glisser vers un autre nœud pour créer un lien</title>
        <circle cx="0" cy="0" r="9" />
        <circle cx="0" cy="0" r="3" fill="#ffffff" />
      </g>
      <g class="edit-handle edit-handle-delete" data-id="${escapeXml(node.id)}" transform="translate(${delX}, ${delY})">
        <title>Supprimer ce nœud</title>
        <circle cx="0" cy="0" r="9" />
        <path d="M -3 -3 L 3 3 M 3 -3 L -3 3" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" />
      </g>
    </g>`;
  }

  svg += `</g>`;
  return svg;
}

export function splitTitleTwoLines(text, maxLineLength = 18) {
  if (!text) return ['', ''];
  if (text.length <= maxLineLength) return [text, ''];

  const words = text.split(' ');
  if (words.length === 1) {
    return [text.slice(0, maxLineLength), text.slice(maxLineLength, maxLineLength * 2)];
  }

  let line1 = '';
  let line2 = '';

  for (let w of words) {
    if ((line1 + ' ' + w).trim().length <= maxLineLength && !line2) {
      line1 = (line1 + ' ' + w).trim();
    } else {
      line2 = (line2 + ' ' + w).trim();
    }
  }

  if (line2.length > maxLineLength) {
    line2 = line2.slice(0, maxLineLength - 1) + '…';
  }

  return [line1, line2];
}

export function truncate(str, len) {
  if (!str) return '';
  return str.length > len ? str.slice(0, len) + '…' : str;
}

/**
 * Calcule le tracé d'une liaison "cross" en arborescence (renvois, attach, modules, etc.).
 * Garantit que la liaison est systématiquement COURBE et jamais droite,
 * y compris pour les nœuds au même niveau horizontal.
 */
export function computeSitemapCrossPath(p1, p2) {
  const c1y = p1.y + p1.h / 2;
  const c2y = p2.y + p2.h / 2;

  let sx, sy, ex, ey, cp1x, cp1y, cp2x, cp2y;

  const isSameRow = Math.abs(c1y - c2y) < 25;
  const isTargetRight = p2.x >= p1.x + p1.w - 10;
  const isTargetLeft = p2.x + p2.w <= p1.x + 10;

  if (isSameRow) {
    // Cas 1 : Même rangée horizontale (ex: éléments rattachés popins/ancres côte à côte)
    if (isTargetRight) {
      sx = p1.x + p1.w;
      sy = c1y;
      ex = p2.x;
      ey = c2y;
      const dx = Math.max(ex - sx, 20);
      const sagitta = Math.min(26, Math.max(16, dx * 0.22)); // Cambrure en voûte vers le haut
      cp1x = sx + dx * 0.28;
      cp1y = sy - sagitta;
      cp2x = ex - dx * 0.28;
      cp2y = ey - sagitta;
    } else {
      sx = p1.x;
      sy = c1y;
      ex = p2.x + p2.w;
      ey = c2y;
      const dx = Math.max(sx - ex, 20);
      const sagitta = Math.min(26, Math.max(16, dx * 0.22));
      cp1x = sx - dx * 0.28;
      cp1y = sy - sagitta;
      cp2x = ex + dx * 0.28;
      cp2y = ey - sagitta;
    }
  } else if (isTargetRight) {
    // Cas 2 : Cible située à droite sur une autre rangée
    sx = p1.x + p1.w;
    sy = c1y;
    ex = p2.x;
    ey = c2y;
    const dx = Math.max(ex - sx, 20);
    const ctrlDist = Math.max(40, dx * 0.45);
    cp1x = sx + ctrlDist;
    cp1y = sy;
    cp2x = ex - ctrlDist;
    cp2y = ey;
  } else if (isTargetLeft) {
    // Cas 3 : Cible située à gauche sur une autre rangée
    sx = p1.x;
    sy = c1y;
    ex = p2.x + p2.w;
    ey = c2y;
    const dx = Math.max(sx - ex, 20);
    const ctrlDist = Math.max(40, dx * 0.45);
    cp1x = sx - ctrlDist;
    cp1y = sy;
    cp2x = ex + ctrlDist;
    cp2y = ey;
  } else {
    // Cas 4 : Chevauchement horizontal (même colonne verticale ou alignés)
    // Contournement latéral par la droite
    sx = p1.x + p1.w;
    sy = c1y;
    ex = p2.x + p2.w;
    ey = c2y;
    const dy = ey - sy;
    const arcOffset = Math.max(48, Math.abs(dy) * 0.2);
    const archX = Math.max(sx, ex) + arcOffset;
    cp1x = archX;
    cp1y = sy + dy * 0.2;
    cp2x = archX;
    cp2y = ey - dy * 0.2;
  }

  const pathD = `M ${sx} ${sy} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${ex} ${ey}`;

  // Point médian de la courbe de Bézier (t = 0.5) pour positionner une éventuelle étiquette
  const midX = 0.125 * sx + 0.375 * cp1x + 0.375 * cp2x + 0.125 * ex;
  const midY = 0.125 * sy + 0.375 * cp1y + 0.375 * cp2y + 0.125 * ey;

  return { pathD, sx, sy, ex, ey, cp1x, cp1y, cp2x, cp2y, midX, midY };
}
