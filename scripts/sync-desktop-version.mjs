import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * Synchronise la version de package.json vers src-tauri/tauri.conf.json et src-tauri/Cargo.toml.
 */
export function syncDesktopVersion({ rootDir, version } = {}) {
  const pkgPath = path.resolve(rootDir, 'package.json');
  const tauriConfPath = path.resolve(rootDir, 'src-tauri', 'tauri.conf.json');
  const cargoTomlPath = path.resolve(rootDir, 'src-tauri', 'Cargo.toml');

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const targetVersion = version || pkg.version;
  if (!targetVersion || typeof targetVersion !== 'string') {
    throw new Error('Version introuvable dans package.json');
  }

  if (fs.existsSync(tauriConfPath)) {
    const conf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
    conf.version = targetVersion;
    fs.writeFileSync(tauriConfPath, `${JSON.stringify(conf, null, 2)}\n`, 'utf8');
  }

  if (fs.existsSync(cargoTomlPath)) {
    const rawCargo = fs.readFileSync(cargoTomlPath, 'utf8');
    // Remplace uniquement la ligne version = "..." de la section [package]
    const updatedCargo = rawCargo.replace(
      /(\[package\][\s\S]*?^version\s*=\s*")([^"]*)(")/m,
      `$1${targetVersion}$3`
    );
    fs.writeFileSync(cargoTomlPath, updatedCargo, 'utf8');
  }

  const cargoLockPath = path.resolve(rootDir, 'src-tauri', 'Cargo.lock');
  if (fs.existsSync(cargoLockPath)) {
    const rawLock = fs.readFileSync(cargoLockPath, 'utf8');
    const updatedLock = rawLock.replace(
      /(\[\[package\]\]\r?\nname = "information-architecture-studio"\r?\nversion = ")([^"]*)(")/,
      `$1${targetVersion}$3`
    );
    fs.writeFileSync(cargoLockPath, updatedLock, 'utf8');
  }

  return targetVersion;
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(__dirname, '..');
  const ver = syncDesktopVersion({ rootDir });
  console.log(`✓ Version desktop synchronisée sur v${ver}`);
}
