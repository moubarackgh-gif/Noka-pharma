import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createNokaPharmaApp } from './server/app.ts';
import { renderSeoHtml, resolveRequestBaseUrl } from './server/seo.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const { app, store } = createNokaPharmaApp({ isProd: IS_PROD });

  // Serve Vite dev middleware or production static dist/
  if (!IS_PROD) {
    // Serve a WebSocket-free /@vite/client shim when HMR is disabled so proxied previews
    // do not throw unhandled "WebSocket closed without opened." errors from @vite/client:234.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    // Inject route-specific SEO tags in dev mode as well for realistic Googlebot inspection
    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/@') || /\.[a-z0-9]+$/i.test(req.path)) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawTemplate = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawTemplate);
        const rendered = renderSeoHtml({
          templateHtml: transformed,
          pathname: req.path,
          baseUrl: resolveRequestBaseUrl(req),
          countryOverrides: store.listCountryConfigs(),
        });
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Robots-Tag', rendered.robots);
        res.status(rendered.statusCode).send(rendered.html);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (/\.(?:js|css|jpg|jpeg|png|webp|svg|woff2?)$/i.test(filePath) && !filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'public, max-age=2592000');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawTemplate = fs.readFileSync(indexFile, 'utf8');
        const rendered = renderSeoHtml({
          templateHtml: rawTemplate,
          pathname: req.path,
          baseUrl: resolveRequestBaseUrl(req),
          countryOverrides: store.listCountryConfigs(),
        });
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Robots-Tag', rendered.robots);
        res.setHeader('Cache-Control', rendered.statusCode === 200 ? 'public, max-age=300' : 'no-store');
        res.status(rendered.statusCode).send(rendered.html);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `NokaPharma 2.1 server listening on http://localhost:${PORT} (store: ${store.driver})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
