[![Deploy GitHub Pages](https://github.com/Pi0up/ai-studio/actions/workflows/pages.yml/badge.svg)](https://github.com/Pi0up/ai-studio/actions/workflows/pages.yml)
# Information Architecture Studio (`ai-studio`)

Visualiseur web unifié, interactif et autonome pour l'Architecture de l'Information (IA) : arborescences (*sitemaps*), parcours utilisateurs (*userflows*) et fiches d'écrans.

---

## Introduction

**Information Architecture Studio** (`ai-studio`) est un outil conçu pour explorer, inspecter et partager visuellement les livrables d'Architecture de l'Information d'une application ou d'un service.

Compilé sous la forme d'un **fichier HTML unique et autonome** (`index.html`), il s'exécute directement dans un navigateur moderne (y compris via le protocole `file://`, sans nécessiter de serveur applicatif ou de runtime Node.js en production).

### Principales fonctionnalités
- **Canevas vectoriel SVG infini** : Navigation fluide (pan & zoom haute fidélité sans pixellisation, centrage automatique).
- **Arborescences & Parcours unifiés** : Visualisation claire des sitemaps et des flux utilisateurs (empilement vertical des cas d'usage, flux nominaux, variantes et segments).
- **Navigation transversale** : Passerelle instantanée entre un écran dans l'arborescence et ses apparitions dans les parcours utilisateurs.
- **Inspecteur latéral & Filtrage** : Exploration détaillée des écrans, actions, conditions, métadonnées métier et masquage dynamique par calques.
- **Mode édition des diagrammes (`.mmd`)** : Modification graphique et par formulaires des arborescences et parcours directement dans le studio.

## Mode édition des diagrammes (`.mmd`)

Le bouton **Éditer** dans la barre supérieure active l'édition des fichiers `.mmd` (sitemaps et userflows isolés) :

- **Manipulation graphique sur le canevas** : poignées **+** (ajouter une page enfant ou étape suivante), **●** (glisser-déposer vers une autre carte pour créer un lien), **✕** (supprimer un nœud), et clic sur un lien pour modifier sa nature (`kind`), son libellé ou le supprimer.
- **Édition guidée par la spec** : l'inspecteur latéral propose les vocabulaires contrôlés (`type`, `access`, `obs`, `persist`, `kind`, rôles, rupture `⏸`) ainsi que l'édition des métadonnées de fichier (`%%@file`) et la création de nouveaux fichiers `.mmd`.
- **Patch chirurgical** : seules les lignes concernées du fichier `.mmd` sont modifiées (directives `%%@` et lignes Mermaid synchronisées), en préservant les commentaires libres `%%`, l'indentation et les fins de ligne (`LF`/`CRLF`). Les chaînes d'arêtes (`A --> B --> C`) sont scindées proprement en cas de suppression intermédiaire.
- **Persistance & garde-fous** :
  - **Application Desktop (Windows & macOS)** : écriture directe sur disque dans le dossier ouvert avec détection de conflit (`Écraser / Recharger / Annuler`), ou dialogue natif « Enregistrer sous… » pour un diagramme sans dossier parent.
  - **Chrome / Edge** : écriture directe dans le dossier ouvert via la *File System Access API*, avec détection de conflit si le fichier a changé sur disque (`Écraser / Recharger / Annuler`).
  - **Autres navigateurs (Firefox / Safari)** : repli automatique vers le téléchargement du fichier `.mmd`.
  - **Historique & Validation** : `Ctrl+Z` (Annuler), `Ctrl+Y` / `Ctrl+Shift+Z` (Rétablir), `Ctrl+S` (Enregistrer), `Suppr` (Supprimer la sélection), indicateur *Non enregistré*, confirmation en cas de références externes orphelines, et blocage de la sauvegarde uniquement sur erreurs de syntaxe ou de structure.

---

## Écosystème : Synergie avec `ai-skills`

Ce studio fonctionne en tandem avec le dépôt [**Pi0up/ai-skills**](https://github.com/Pi0up/ai-skills) :

- **[ai-skills](https://github.com/Pi0up/ai-skills)** est la suite de compétences et d'agents d'IA qui structure, conçoit et génère automatiquement les spécifications d'Architecture de l'Information (diagrammes Mermaid `.mmd`, fiches écrans `screen-sheets/` et `metadata.json`).
- **ai-studio** sert de **visualiseur officiel** pour donner vie aux projets conçus avec `ai-skills`, offrant aux équipes produit, designers et développeurs une interface visuelle ergonomique pour valider et parcourir les projets.

---

## Principe de fonctionnement général

Le fonctionnement repose sur une boucle simple et modulaire :

```
┌─────────────────────────────────┐
│     Données déclaratives        │
│ (Mermaid .mmd, JSON, fiches MD) │
└────────────────┬────────────────┘
                 │
                 ▼
┌─────────────────────────────────┐
│        Moteur ai-studio         │
│  - Parsing & enrichissement     │
│  - Tracé vectoriel SVG natif    │
│  - Navigation transversale      │
└────────────────┬────────────────┘
                 │
                 ▼
┌─────────────────────────────────┐
│      Livrable autonome          │
│      (dist/index.html)          │
└─────────────────────────────────┘
```

1. **Sources déclaratives simples** : Le studio consomme un jeu de fichiers issu d'un projet cible (importé via le sélecteur de dossier ou par glisser-déposer) :
   - Les diagrammes d'arborescence et de parcours (`sitemap-*.mmd`, `PF-*.mmd`) enrichis de métadonnées.
   - Les fiches descriptives détaillées de chaque écran (`screen-sheets/*.md`).
   - Un index global (`metadata.json`).
2. **Moteur de rendu SVG natif** : Les graphes sont analysés et rendus sous forme d'arborescences et de flux vectoriels avec calcul automatique de l'alignement, des courbes de liaison (Bézier) et des pastilles d'état.
3. **Pilotage par les métadonnées** : Les cartes d'écrans, d'actions et d'attentes sont habillées dynamiquement en fonction de leur statut, rôle ou tags, avec synchronisation continue de l'inspecteur d'informations.
4. **Distribution ultra-légère** : Le projet se compile via Vite en un fichier unique minifié intégrant HTML, styles CSS et scripts JS vanilla.

---

## 🚀 Démarrage rapide

### Prérequis
- [Node.js](https://nodejs.org/) (version 20 ou supérieure recommandée)
- `npm`

### Installation
```bash
npm install
```

### Développement
Lance le serveur de développement Vite avec rechargement à chaud et jeu de données de démonstration :
```bash
npm run dev
```

### Tests
Exécute la suite de tests unitaires avec Vitest :
```bash
npm test
```

### Compilation (Build)
Le projet supporte deux cibles de compilation complémentaires :

```bash
# Compilation complète des deux cibles (modulaire + standalone)
npm run build

# Compilation uniquement de la distribution web modulaire (dist/)
npm run build:modular

# Compilation uniquement du visualiseur autonome tout-en-un (dist-standalone/index.html)
npm run build:standalone

# Prévisualisation locale de la distribution modulaire
npm run preview
```

#### Deux formats de distribution disponibles :
1. **Distribution Web Modulaire (`dist/`)** :
   - Fichiers séparés (`dist/index.html`, `dist/css/`, `dist/js/`, `dist/assets/`).
   - Idéal pour déploiement sur serveur HTTP, CDN ou **GitHub Pages**.
   - Inclut également `dist/standalone.html` pour un accès direct au visualiseur autonome.
2. **Release Autonome Tout-en-un (`dist-standalone/index.html`)** :
   - Fichier unique HTML minifié, sans dépendances locales (tous les styles et scripts applicatifs sont inlinés).
   - Consultable directement par double-clic (`file:///`) sans serveur web.
   - Attaché directement en tant qu'asset téléchargeable sur les releases GitHub.

---

## Application Desktop Portable (Windows & macOS)

L'application est également livrée sous forme d'**exécutables natifs portables (zéro installateur)** basés sur **Tauri v2**, fonctionnant **100 % hors-ligne** (polices d'icônes Material Symbols et moteur Mermaid embarqués localement).

### Téléchargement & Formats disponibles (GitHub Releases)

- **Windows (`x64`)** : `Information-Architecture-Studio-vX.Y.Z-windows-x64.exe` — exécutable unique portable (utilise le runtime WebView2 intégré à Windows 10/11).
- **macOS Apple Silicon (`arm64`)** : `Information-Architecture-Studio-vX.Y.Z-macos-arm64.dmg` et `.app.zip`.
- **macOS Intel (`x64`)** : `Information-Architecture-Studio-vX.Y.Z-macos-x64.dmg` et `.app.zip`.

### Fonctionnalités Desktop & Mises à jour intégrées

- **Système de fichiers natif & CLI** : ouverture de dossier native (`Cmd/Ctrl+O`), actualisation directe (`Cmd/Ctrl+R`), glisser-déposer natif, dialogue natif « Enregistrer sous… » pour les exports SVG / PNG / PNG HD, réouverture automatique du dernier dossier consulté et lancement en ligne de commande :
  ```bash
  ./Information-Architecture-Studio.exe ./chemin/vers/mon-projet
  ```
- **Auto-mise à jour intégrée** : l'application surveille automatiquement les nouvelles versions publiées sur GitHub Releases (au démarrage puis toutes les 4 h, ou manuellement via le menu **Vérifier les mises à jour…** ou un clic sur le badge de version). Lorsqu'une mise à jour est disponible, un bouton pill apparaît en haut à droite pour afficher les notes de version, vérifier l'empreinte SHA-256, installer la mise à jour en place et redémarrer automatiquement.

### Premier lancement (binaires non signés en v1)

- **macOS (Gatekeeper)** : après avoir glissé `Information Architecture Studio.app` dans `/Applications` (requis pour l'auto-mise à jour), si macOS signale un développeur non identifié :
  - soit via **Réglages Système → Confidentialité et sécurité → Ouvrir quand même**,
  - soit via le terminal :
    ```bash
    xattr -cr "/Applications/Information Architecture Studio.app"
    ```
- **Windows (SmartScreen)** : cliquer sur **Informations complémentaires → Exécuter quand même**.

### Développement & Compilation Desktop en local

Prérequis : [Rust toolchain](https://rustup.rs/) + prérequis système Tauri v2 (Windows : Visual Studio C++ Build Tools + WebView2 ; macOS : Xcode Command Line Tools).

```bash
# Lancer l'application desktop en mode développement (Vite HMR + Tauri)
npm run desktop:dev

# Compiler l'exécutable portable Windows (--no-bundle)
npm run desktop:build

# Compiler les bundles macOS (.app + .dmg)
npm run desktop:build:macos
```

---

## Déploiement en ligne (GitHub Pages)

Le dépôt intègre un workflow GitHub Actions (`.github/workflows/pages.yml`) qui s'exécute automatiquement à chaque mise à jour de la branche `main` :

1. **Génération de `dist/*` en ligne** : Le fichier autonome compilé (`dist/index.html`) est automatiquement poussé sur la branche `gh-pages` du dépôt Git.
2. **Hébergement GitHub Pages** : L'application est mise à disposition et accessible publiquement à l'adresse :
   ```text
   https://pi0up.github.io/ai-studio/
   ```

### Configuration GitHub Pages requise dans le dépôt
Dans les paramètres du dépôt GitHub (**Settings** > **Pages** > **Build and deployment**) :
- **Source** : sélectionner soit **Deploy from a branch** (branche `gh-pages` / dossier `/ (root)`), soit **GitHub Actions**. Le workflow est configuré pour supporter nativement les deux modes.

---

## Licence

Ce projet est sous licence [GPL-3.0](LICENSE).
