import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * Construit le manifeste latest.json consommé par l'auto-updater Rust.
 */
export function buildUpdateManifest({
  version,
  repo,
  tag,
  notes = '',
  platformEntries = [],
  pubDate = new Date().toISOString(),
} = {}) {
  if (!version) throw new Error('Le paramètre version est requis.');
  if (!repo) throw new Error('Le paramètre repo est requis.');
  const releaseTag = tag || `v${version.replace(/^v/, '')}`;
  const cleanVersion = version.replace(/^v/, '');

  const platforms = {};
  for (const entry of platformEntries) {
    if (!entry?.platform || !entry?.filename || !entry?.sha256) continue;
    platforms[entry.platform] = {
      url: `https://github.com/${repo}/releases/download/${releaseTag}/${entry.filename}`,
      sha256: entry.sha256.toLowerCase(),
      size: Number(entry.size) || 0,
    };
  }

  return {
    version: cleanVersion,
    pub_date: pubDate,
    notes: String(notes || '').trim(),
    platforms,
  };
}

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--') && i + 1 < argv.length) {
      out[arg.slice(2)] = argv[++i];
    }
  }
  return out;
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const args = parseCliArgs(process.argv.slice(2));
  const inputsDir = args['inputs-dir'] || 'platform-meta';
  const notesFile = args['notes-file'];
  const outputPath = args.output || 'latest.json';
  const notes = notesFile && fs.existsSync(notesFile) ? fs.readFileSync(notesFile, 'utf8') : '';

  const platformEntries = [];
  if (fs.existsSync(inputsDir)) {
    const files = fs.readdirSync(inputsDir, { recursive: true });
    for (const rel of files) {
      const full = path.resolve(inputsDir, String(rel));
      if (full.endsWith('.json') && fs.statSync(full).isFile()) {
        platformEntries.push(JSON.parse(fs.readFileSync(full, 'utf8')));
      }
    }
  }

  const manifest = buildUpdateManifest({
    version: args.version,
    repo: args.repo,
    tag: args.tag,
    notes,
    platformEntries,
  });

  fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`✓ Manifeste ${outputPath} généré (${Object.keys(manifest.platforms).length} plateformes)`);
}
