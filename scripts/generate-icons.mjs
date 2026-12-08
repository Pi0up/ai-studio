import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const iconsDir = path.resolve(rootDir, 'src-tauri', 'icons');
const svgPath = path.resolve(iconsDir, 'app-icon.svg');
const pngPath = path.resolve(iconsDir, 'app-icon-1024.png');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/**
 * Génère un PNG RGBA 1024x1024 haute fidélité sans dépendance externe
 * reproduisant exactement le motif squircle + hub d'app-icon.svg.
 */
function renderAppIconPng(outputPath, size = 1024) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const pad = 64;
  const rectSize = 896;
  const radius = 200;
  const innerMin = pad + radius;
  const innerMax = pad + rectSize - radius;

  const lines = [
    [512, 490, 512, 272],
    [512, 490, 294, 370],
    [512, 490, 730, 370],
    [512, 490, 342, 706],
    [512, 490, 682, 706],
  ];
  const nodes = [
    [512, 490, 82],
    [512, 272, 52],
    [294, 370, 46],
    [730, 370, 46],
    [342, 706, 48],
    [682, 706, 48],
  ];

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter type 0

    for (let x = 0; x < size; x++) {
      // Distance signée au rectangle arrondi [pad..pad+rectSize]
      const qx = Math.max(innerMin - x, 0, x - innerMax);
      const qy = Math.max(innerMin - y, 0, y - innerMax);
      const outsideDist = Math.hypot(qx, qy) - radius;
      const inBounds = x >= innerMin && x <= innerMax && y >= innerMin && y <= innerMax;
      const sdf = inBounds ? -radius : outsideDist;

      // Anti-aliasing 1.5px sur le bord du squircle
      const bgAlpha = Math.max(0, Math.min(1, 0.5 - sdf / 1.5));
      if (bgAlpha <= 0) {
        continue;
      }

      // Dégradé linéaire #2563eb (37,99,235) -> #4f46e5 (79,70,229) -> #7c3aed (124,58,237)
      const t = Math.max(0, Math.min(1, (x + y) / (2 * size)));
      let r, g, b;
      if (t < 0.55) {
        const k = t / 0.55;
        r = 37 + (79 - 37) * k;
        g = 99 + (70 - 99) * k;
        b = 235 + (229 - 235) * k;
      } else {
        const k = (t - 0.55) / 0.45;
        r = 79 + (124 - 79) * k;
        g = 70 + (58 - 70) * k;
        b = 229 + (237 - 229) * k;
      }

      // Halo radial subtil en haut à gauche
      const glowDist = Math.hypot(x - size * 0.3, y - size * 0.22) / (size * 0.72);
      if (glowDist < 1) {
        const glow = 0.22 * (1 - glowDist) * (1 - glowDist);
        r += (255 - r) * glow;
        g += (255 - g) * glow;
        b += (255 - b) * glow;
      }

      // Bordure interne claire
      if (sdf > -10 && sdf < -1) {
        const borderAlpha = 0.22 * (1 - Math.abs(sdf + 5.5) / 4.5);
        if (borderAlpha > 0) {
          r += (255 - r) * borderAlpha;
          g += (255 - g) * borderAlpha;
          b += (255 - b) * borderAlpha;
        }
      }

      // Branches du hub (demi-épaisseur 17px)
      let fgAlpha = 0;
      for (const [x1, y1, x2, y2] of lines) {
        const d = distToSegment(x, y, x1, y1, x2, y2) - 17;
        const a = Math.max(0, Math.min(1, 0.5 - d / 1.5)) * 0.9;
        if (a > fgAlpha) fgAlpha = a;
      }

      // Nœuds du hub
      for (const [cx, cy, cr] of nodes) {
        const d = Math.hypot(x - cx, y - cy) - cr;
        const a = Math.max(0, Math.min(1, 0.5 - d / 1.5));
        if (a > fgAlpha) fgAlpha = a;
      }

      const finalR = Math.round(r + (255 - r) * fgAlpha);
      const finalG = Math.round(g + (255 - g) * fgAlpha);
      const finalB = Math.round(b + (255 - b) * fgAlpha);
      const finalA = Math.round(bgAlpha * 255);

      const idx = rowStart + 1 + x * 4;
      raw[idx] = finalR;
      raw[idx + 1] = finalG;
      raw[idx + 2] = finalB;
      raw[idx + 3] = finalA;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);

  fs.writeFileSync(outputPath, png);
}

fs.mkdirSync(iconsDir, { recursive: true });
renderAppIconPng(pngPath, 1024);

const tauriBin = process.platform === 'win32'
  ? path.resolve(rootDir, 'node_modules', '.bin', 'tauri.cmd')
  : path.resolve(rootDir, 'node_modules', '.bin', 'tauri');

const args = ['icon', pngPath, '-o', iconsDir];
if (process.platform === 'win32') {
  execFileSync('cmd.exe', ['/c', tauriBin, ...args], { cwd: rootDir, stdio: 'inherit' });
} else {
  execFileSync(tauriBin, args, { cwd: rootDir, stdio: 'inherit' });
}

if (fs.existsSync(pngPath)) {
  fs.rmSync(pngPath, { force: true });
}
for (const sub of ['android', 'ios']) {
  const dir = path.resolve(iconsDir, sub);
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}
for (const entry of fs.readdirSync(iconsDir)) {
  if (entry.startsWith('Square') || entry === 'StoreLogo.png') {
    fs.rmSync(path.resolve(iconsDir, entry), { force: true });
  }
}

if (fs.existsSync(svgPath)) {
  console.log('✓ Icônes Tauri générées avec succès dans src-tauri/icons/');
}
