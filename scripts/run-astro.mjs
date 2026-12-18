import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] || 'build-web';

const require = createRequire(import.meta.url);
const astroPkgPath = require.resolve('astro/package.json');
const astroPkg = JSON.parse(readFileSync(astroPkgPath, 'utf8'));
const astroBinRel = typeof astroPkg.bin === 'string' ? astroPkg.bin : astroPkg.bin.astro;
const astroEntry = path.resolve(path.dirname(astroPkgPath), astroBinRel);

const env = { ...process.env, ASTRO_DEV_BACKGROUND: '0' };
let args = [];

if (mode === 'dev-renderer') {
  args = ['dev', '--host', '127.0.0.1', '--port', '4408'];
} else if (mode === 'dev-web') {
  env.NIMI_APP_CARRIER = 'web';
  args = ['dev', '--host', '127.0.0.1', '--port', '4408'];
} else if (mode === 'build-web') {
  env.NIMI_APP_CARRIER = 'web';
  args = ['build', '--mode', 'web'];
} else if (mode === 'build-web-release') {
  env.NIMI_APP_CARRIER = 'web';
  env.NIMI_WEB_RELEASE = '1';
  args = ['build', '--mode', 'web-release'];
} else {
  console.error(`Unknown run-astro mode: ${mode}`);
  process.exit(1);
}

const result = spawnSync(process.execPath, [astroEntry, ...args], {
  cwd: repoRoot,
  env,
  stdio: 'inherit',
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

if (mode === 'build-web-release') {
  const { hostedWebViteConfig, packHostedWeb } = await import(
    '@nimiplatform/app-tools/web/release'
  );
  const { parseAppManifestV2 } = await import('@nimiplatform/app-tools/vite');

  const manifest = parseAppManifestV2(
    readFileSync(path.join(repoRoot, 'nimi.app.yaml'), 'utf8'),
  );
  const outDir = path.join(repoRoot, 'dist-web');
  const releaseConfig = hostedWebViteConfig(manifest, env, 'same-origin-cookie', {
    root: repoRoot,
    outDir,
  });

  const emitted = [];
  releaseConfig.plugins[0].generateBundle.call({
    emitFile(file) {
      emitted.push(file);
    },
  });
  for (const file of emitted) {
    const dest = path.join(outDir, file.fileName);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, file.source);
  }

  if (env.NIMI_WEB_ARCHIVE) {
    await packHostedWeb(outDir, env.NIMI_WEB_ARCHIVE, { root: repoRoot });
  }
}
