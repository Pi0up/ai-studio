# Changelog

Toutes les modifications notables apportées à ce projet sont consignées dans ce fichier.

## [1.6.0](https://github.com/Pi0up/ai-studio/compare/v1.5.0...v1.6.0) (2026-12-08)

### ✨ Features

* **desktop:** hide sidebar header and wire external footer links in Tauri desktop mode ([a697129](https://github.com/Pi0up/ai-studio/commit/a6971295bf38c946c64bca3c4175f862c7e3da2b))
* **sidebar:** add sidebar footer with GitHub link, license, version, and theme toggle ([f5bfa88](https://github.com/Pi0up/ai-studio/commit/f5bfa88b9a7a990bdd11069be67a3fa1a6f80df3))

## [1.5.0](https://github.com/Pi0up/ai-studio/compare/v1.4.0...v1.5.0) (2026-12-08)

### ✨ Features

* **desktop:** add native mmd file persistence and conflict detection in Rust ([474a349](https://github.com/Pi0up/ai-studio/commit/474a349f99183471662591454f0d601d691f1ef7))
* **desktop:** add platform bridge, native hooks, and top-right auto-updater UI ([f600c3f](https://github.com/Pi0up/ai-studio/commit/f600c3f421acd8bec249ec6e39a8a86a97f20e9b))
* **desktop:** implement Tauri v2 backend, native menus, and portable Rust auto-updater ([6dbaee4](https://github.com/Pi0up/ai-studio/commit/6dbaee40df2a5d4db435abe112fda27961930521))
* **desktop:** integrate native mmd saving, EditStore registration, and menu shortcuts ([c9917c2](https://github.com/Pi0up/ai-studio/commit/c9917c234a4e49c46c59ec9f03d2f3e7a595c932))
* **offline:** bundle Material Symbols and lazy Mermaid locally for modular and desktop builds ([8ea4cac](https://github.com/Pi0up/ai-studio/commit/8ea4cac1fb22e79e8f96318f110461cdbb5e4e96))

## [1.4.0](https://github.com/Pi0up/ai-studio/compare/v1.3.0...v1.4.0) (2026-12-07)

### ✨ Features

* **canvas:** add graphical edit handles, drag-to-connect, and edit docs ([7e041a6](https://github.com/Pi0up/ai-studio/commit/7e041a6f47e4ac73712d4f873275aa655c3ec348))
* **editor:** add fs-writer persistence, conflict modal, and edit toolbar ([f5a38d1](https://github.com/Pi0up/ai-studio/commit/f5a38d1c3632d842204bc7b049fbb9495bc7b1d9))
* **editor:** add spec-guided diagram validator and vocabularies ([d30658d](https://github.com/Pi0up/ai-studio/commit/d30658d3ab799629f56f027bf431b7e63485631e))
* **editor:** add surgical mmd text patcher with chained edge support ([78a5b0b](https://github.com/Pi0up/ai-studio/commit/78a5b0b20ae745bb5a340d1f8cc41b85b785e741))
* **editor:** implement EditStore with undo/redo, dirty tracking, and ref checks ([674cf4c](https://github.com/Pi0up/ai-studio/commit/674cf4c5ca6d492bdd1e5955c7f05c2ef38d7998))
* **inspector:** add guided attribute editing forms for nodes, edges, and file meta ([49106fc](https://github.com/Pi0up/ai-studio/commit/49106fcb21c94c4228a4f7b06c789f4382e6a126))
* **parser:** track source line positions, node shapes, and chained mermaid edges ([6f9a7d0](https://github.com/Pi0up/ai-studio/commit/6f9a7d0a25de6d5bed07f397a5f76a7ff685df45))

## [1.3.0](https://github.com/Pi0up/ai-studio/compare/v1.2.0...v1.3.0) (2026-12-02)

### ✨ Features

* **build:** implement dual build for modular dist and standalone release ([86e5465](https://github.com/Pi0up/ai-studio/commit/86e5465e84f91a96b9b384a2a51cd9042edd9f2e))

### 🐛 Bug Fixes

* **app:** remove orphaned closing brace in onDataReady ([1f8c8c4](https://github.com/Pi0up/ai-studio/commit/1f8c8c4140ccd5aaea90da2364b05c9ab5fbb7d3))

## [1.2.0](https://github.com/Pi0up/ai-studio/compare/v1.1.1...v1.2.0) (2026-12-02)

### ✨ Features

* **sidebar:** implement WAI-ARIA window splitter for dynamic resizing ([6b59074](https://github.com/Pi0up/ai-studio/commit/6b59074270b2929d5c46d2510d4f511b189f60b9))

### 🐛 Bug Fixes

* **app:** remove stray closing brace in onDataReady ([6df6e65](https://github.com/Pi0up/ai-studio/commit/6df6e6591f79a1f2184caa09eb9275f8fe804e21))
* remove redundant metadata badge and automate pages deployment ([1579368](https://github.com/Pi0up/ai-studio/commit/15793684be83693c1e3a20327d42d0be01874e20))

## [1.1.1](https://github.com/Pi0up/ai-studio/compare/v1.1.0...v1.1.1) (2026-11-03)

### 🐛 Bug Fixes

* **app:** decouple diagram fallback candidates from sample dataset ([8ecca56](https://github.com/Pi0up/ai-studio/commit/8ecca56152108466d91f3bca90de34bed666690e))

## [1.1.0](https://github.com/Pi0up/ai-studio/compare/v1.0.0...v1.1.0) (2026-11-03)

### ✨ Features

* **sidebar:** synchronize sidebar badge with app release version ([f749fb7](https://github.com/Pi0up/ai-studio/commit/f749fb7919e984ee8f88fefe93aa360e9a04839d))

## 1.0.0 (2026-11-03)

### ✨ Features

* add CI and release workflows for automated testing and deployment ([f301f7c](https://github.com/Pi0up/ai-studio/commit/f301f7c910dd7c4b108ad1f417c700eafdf117e3))
* add guidelines for AI agents and developers, including Git conventions and contribution rules ([d3b4052](https://github.com/Pi0up/ai-studio/commit/d3b40527de0f24ef32938ffece8c8a4299980fc7))
* **ci:** add GitHub Pages workflow with dist generation on gh-pages branch ([ddec16e](https://github.com/Pi0up/ai-studio/commit/ddec16ea7d4fb8ca84d8136cfc46a0fce12ed90c))
* **tests:** add comprehensive tests for layout, metadata parsing, SVG rendering, and URL resolution ([24ee739](https://github.com/Pi0up/ai-studio/commit/24ee73924047c00ce1c052b77ee70280afbaebf1))

### 🐛 Bug Fixes

* **ci:** upgrade node-version to 22 for semantic-release compatibility ([3568790](https://github.com/Pi0up/ai-studio/commit/3568790e3ac7dfb8b1c908b8249416a062def1c0))
* **release:** downgrade conventional-changelog-conventionalcommits to v8 for writer compatibility ([64ec0da](https://github.com/Pi0up/ai-studio/commit/64ec0da58df5caa8442dfe2bd52dfcd79ba0bf38))
