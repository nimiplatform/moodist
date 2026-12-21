import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, fontProviders } from 'astro/config';
import react from '@astrojs/react';
import { nimiAppVitePlugin } from '@nimiplatform/app-tools/vite';

const repoRoot = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));

const isWebCarrier = process.env.NIMI_APP_CARRIER === 'web';
const isWebRelease = process.env.NIMI_WEB_RELEASE === '1';
const releaseVersion = process.env.NIMI_WEB_VERSION || pkg.version;

function createAstroNimiVitePlugin() {
  const inner = nimiAppVitePlugin({
    root: repoRoot,
    ...(isWebCarrier ? { env: { NIMI_APP_CARRIER: 'web' } } : {}),
  });

  return {
    ...inner,
    name: 'nimi-app-astro',
    async config(userConfig, envInfo) {
      // Astro runs an internal Vite `serve` instance during `astro build`'s
      // `syncInternal` step to generate `.astro/types.d.ts` before invoking
      // Vite's actual `build` pass. Defer release-mode config to `command === 'build'`.
      if (isWebRelease && envInfo.command === 'serve') {
        return null;
      }
      const result = inner.config ? await inner.config(userConfig, envInfo) : null;
      if (!result || typeof result !== 'object') return result;

      // Astro owns outDir and base across its SSR + client build environments.
      const { base: _base, build: _build, ...rest } = result;
      return rest;
    },
    async configureServer(server) {
      if (isWebRelease) {
        return;
      }
      // Inject #nimi-shell-bootstrap and /__nimi/shell/dev/shell.js into SSR-rendered
      // Astro HTML documents in dev mode via nimiAppVitePlugin's canonical transformIndexHtml.
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url || '/').split('?')[0];
        if (
          pathname.startsWith('/__nimi/')
          || pathname.startsWith('/api/')
          || pathname.startsWith('/_astro/')
          || pathname.startsWith('/@')
          || pathname.startsWith('/src/')
          || pathname.startsWith('/sounds/')
        ) {
          next();
          return;
        }

        const originalWriteHead = res.writeHead.bind(res);
        const originalWrite = res.write.bind(res);
        const originalEnd = res.end.bind(res);
        const chunks = [];
        let bufferingHtml = false;
        let deferredHead = null;

        const isHtmlContentType = value =>
          typeof value === 'string' && value.toLowerCase().includes('text/html');

        const detectHtml = () => {
          if (bufferingHtml) return true;
          const ct = res.getHeader('content-type');
          if (isHtmlContentType(ct)) {
            bufferingHtml = true;
            return true;
          }
          return false;
        };

        res.writeHead = (statusCode, statusMessage, headersArg) => {
          const headers =
            typeof statusMessage === 'object' && statusMessage !== null
              ? statusMessage
              : headersArg;
          const headerEntries = headers ? Object.entries(headers) : [];
          const hasHtmlHeader = headerEntries.some(
            ([key, val]) =>
              key.toLowerCase() === 'content-type'
              && isHtmlContentType(Array.isArray(val) ? val.join(';') : String(val)),
          );

          if (hasHtmlHeader || detectHtml()) {
            bufferingHtml = true;
            const cleanedHeaders = {};
            for (const [key, val] of headerEntries) {
              if (key.toLowerCase() !== 'content-length') {
                cleanedHeaders[key] = val;
              }
            }
            deferredHead = {
              statusCode,
              statusMessage: typeof statusMessage === 'string' ? statusMessage : undefined,
              headers: headerEntries.length > 0 ? cleanedHeaders : undefined,
            };
            res.removeHeader('content-length');
            return res;
          }

          return originalWriteHead(statusCode, statusMessage, headersArg);
        };

        res.write = (chunk, encoding, cb) => {
          if (detectHtml()) {
            chunks.push(
              Buffer.isBuffer(chunk)
                ? chunk
                : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8'),
            );
            if (typeof encoding === 'function') encoding();
            else if (typeof cb === 'function') cb();
            return true;
          }
          return originalWrite(chunk, encoding, cb);
        };

        res.end = (chunk, encoding, cb) => {
          if (detectHtml()) {
            if (chunk && typeof chunk !== 'function') {
              chunks.push(
                Buffer.isBuffer(chunk)
                  ? chunk
                  : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8'),
              );
            }
            const rawHtml = Buffer.concat(chunks).toString('utf8');
            const transformed =
              typeof inner.transformIndexHtml === 'function'
                ? inner.transformIndexHtml(rawHtml)
                : rawHtml;
            const outBuf = Buffer.from(transformed, 'utf8');
            res.removeHeader('content-length');
            res.setHeader('content-length', outBuf.byteLength);
            if (deferredHead) {
              const mergedHeaders = {
                ...(deferredHead.headers || {}),
                'content-length': outBuf.byteLength,
              };
              if (deferredHead.statusMessage !== undefined) {
                originalWriteHead(
                  deferredHead.statusCode,
                  deferredHead.statusMessage,
                  mergedHeaders,
                );
              } else {
                originalWriteHead(deferredHead.statusCode, mergedHeaders);
              }
            }
            const callback =
              typeof chunk === 'function'
                ? chunk
                : typeof encoding === 'function'
                  ? encoding
                  : cb;
            return originalEnd(outBuf, callback);
          }
          return originalEnd(chunk, encoding, cb);
        };

        next();
      });

      if (inner.configureServer) {
        return inner.configureServer(server);
      }
    },
    generateBundle() {
      // Handled by scripts/run-astro.mjs for hosted web release builds.
    },
    async writeBundle() {
      // Handled by scripts/run-astro.mjs for hosted web release builds.
    },
  };
}

function createRelativeFontUrlsIntegration() {
  return {
    name: 'nimi-relative-font-urls',
    hooks: {
      'astro:build:done'({ dir }) {
        if (isWebRelease) return;
        const indexPath = path.join(fileURLToPath(dir), 'index.html');
        if (!existsSync(indexPath)) return;
        const html = readFileSync(indexPath, 'utf8');
        const fixed = html
          .replace(/url\("\/_astro\/fonts\//gu, 'url("./_astro/fonts/')
          .replace(/href="\/_astro\/fonts\//gu, 'href="./_astro/fonts/');
        if (fixed !== html) {
          writeFileSync(indexPath, fixed, 'utf8');
        }
      },
    },
  };
}

export default defineConfig({
  outDir: isWebCarrier ? './dist-web' : './dist/renderer',
  build: {
    assets: isWebRelease ? `_releases/${releaseVersion}/assets` : '_astro',
    assetsPrefix: isWebRelease ? undefined : './',
  },
  fonts: [
    {
      cssVariable: '--font-inter',
      name: 'Inter',
      provider: fontProviders.google(),
      styles: ['normal'],
      subsets: ['latin'],
      weights: [400, 500],
    },
    {
      cssVariable: '--font-inter-tight',
      name: 'Inter Tight',
      provider: fontProviders.google(),
      styles: ['normal'],
      subsets: ['latin'],
      weights: [600, 700],
    },
    {
      cssVariable: '--font-fraunces',
      name: 'Fraunces',
      provider: fontProviders.google(),
      styles: ['normal'],
      subsets: ['latin'],
      weights: [400, 500, 600],
    },
  ],
  integrations: [react(), createRelativeFontUrlsIntegration()],
  vite: {
    plugins: [
      {
        name: 'moodist-react-icons-esm',
        enforce: 'pre',
        resolveId(source, importer, options) {
          if (options?.ssr) return null;
          const match = /^react-icons\/([^/]+)\/index$/u.exec(source);
          if (!match) return null;
          return this.resolve(`react-icons/${match[1]}/index.esm.js`, importer, {
            skipSelf: true,
          });
        },
      },
      createAstroNimiVitePlugin(),
    ],
  },
});
