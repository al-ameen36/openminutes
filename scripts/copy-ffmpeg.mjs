import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
const src = join(root, 'node_modules', 'ffmpeg-static', exe);
const destDir = join(root, '.output', 'server', 'ffmpeg-static');
const dest = join(destDir, exe);

if (!existsSync(src)) {
  console.warn('copy-ffmpeg: ffmpeg binary not found; merging parts will be unavailable');
  process.exit(0);
}

mkdirSync(destDir, { recursive: true });
copyFileSync(src, dest);
console.log(`copy-ffmpeg: copied ${src} -> ${dest}`);
