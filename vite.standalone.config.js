import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { resolve } from 'path';
import { minify } from 'html-minifier-terser';
import fs from 'fs';

const pkg = JSON.parse(fs.readFileSync(resolve(__dirname, 'package.json'), 'utf8'));

function htmlVersionPlugin() {
  return {
    name: 'vite:html-transform-version',
    transformIndexHtml(html) {
      return html
        .replace(/__APP_VERSION__/g, pkg.version)
        .replace(/__APP_LICENSE__/g, pkg.license)
        .replace(
          /Information Architecture Studio — Visualiseur Unifié v[0-9.]+/g,
          `Information Architecture Studio — Visualiseur Unifié v${pkg.version}`
        );
    },
  };
}

function standalonePostProcessPlugin() {
  return {
    name: 'vite:standalone-post-process',
    enforce: 'post',
    apply(config, { command }) {
      return command === 'build' && !process.env.VITEST;
    },
    async closeBundle() {
      const outDir = resolve(__dirname, 'dist-standalone');
      const indexPath = resolve(outDir, 'index.html');
      if (!fs.existsSync(indexPath)) return;

      const rawHtml = fs.readFileSync(indexPath, 'utf8');
      const minifiedHtml = await minify(rawHtml, {
        collapseWhitespace: true,
        removeComments: true,
        removeRedundantAttributes: true,
        removeScriptTypeAttributes: true,
        removeStyleLinkTypeAttributes: true,
        useShortDoctype: true,
        minifyCSS: true,
        minifyJS: true,
        keepClosingSlash: true,
        caseSensitive: true,
        sortAttributes: true,
        sortClassName: true,
        collapseBooleanAttributes: true,
      });

      fs.writeFileSync(indexPath, minifiedHtml, 'utf8');

      // Duplication pratique dans dist/standalone.html pour inclusion dans le ZIP et GitHub Pages
      const distDir = resolve(__dirname, 'dist');
      if (fs.existsSync(distDir)) {
        fs.copyFileSync(indexPath, resolve(distDir, 'standalone.html'));
      }

      console.log(`⚡ Minified standalone index.html (${rawHtml.length} -> ${minifiedHtml.length} bytes)`);
    },
  };
}

export default defineConfig({
  base: './',
  root: 'src',
  publicDir: false,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_LICENSE__: JSON.stringify(pkg.license),
    __OFFLINE_BUNDLE__: JSON.stringify(false),
  },
  resolve: {
    alias: {
      'material-symbols/outlined.css': resolve(__dirname, 'src/scripts/empty-module.js'),
      mermaid: resolve(__dirname, 'src/scripts/empty-module.js'),
    },
  },
  plugins: [
    htmlVersionPlugin(),
    viteSingleFile({ removeViteModuleLoader: true }),
    standalonePostProcessPlugin(),
  ],
  esbuild: {
    legalComments: 'none',
    drop: ['debugger'],
  },
  build: {
    outDir: resolve(__dirname, 'dist-standalone'),
    emptyOutDir: true,
    target: 'esnext',
    minify: 'esbuild',
    cssMinify: true,
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'src/index.html'),
      },
    },
  },
});
