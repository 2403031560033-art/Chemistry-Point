import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const demoDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(demoDir, '../..');
const videosOutDir = resolve(repoRoot, 'demo-videos');

function hasSystemFfmpegWithH264(): boolean {
  const check = spawnSync('ffmpeg', ['-encoders'], {
    encoding: 'utf8',
    shell: true,
  });
  if (check.status !== 0 || !check.stdout) {
    return false;
  }
  return check.stdout.includes('libx264');
}

if (!hasSystemFfmpegWithH264()) {
  process.stdout.write(
    [
      '[demo:convert] ffmpeg (with libx264 H.264 encoder) is not installed on PATH.',
      'To install ffmpeg on Windows, run:',
      '  winget install Gyan.FFmpeg',
      'Then reopen your terminal and run: npm run demo:convert',
      '',
    ].join('\n'),
  );
  process.exit(0);
}

if (!existsSync(videosOutDir)) {
  console.error(`[demo:convert] Directory ${videosOutDir} does not exist. Run npm run demo:record:all first.`);
  process.exit(1);
}

const webmFiles = readdirSync(videosOutDir)
  .filter((f) => f.endsWith('.webm'))
  .sort();

if (webmFiles.length === 0) {
  console.error(`[demo:convert] No .webm files found in ${videosOutDir}.`);
  process.exit(1);
}

for (const webm of webmFiles) {
  const inPath = resolve(videosOutDir, webm);
  const mp4Name = webm.replace(/\.webm$/i, '.mp4');
  const outPath = resolve(videosOutDir, mp4Name);
  process.stdout.write(`[demo:convert] Converting ${webm} -> ${mp4Name} (H.264, yuv420p, faststart)...\n`);
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inPath,
      '-vf',
      'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outPath,
    ],
    { stdio: 'inherit', shell: true },
  );
  const sizeMb = (statSync(outPath).size / (1024 * 1024)).toFixed(2);
  process.stdout.write(`[demo:convert] Saved ${mp4Name} (${sizeMb} MB)\n`);
}
