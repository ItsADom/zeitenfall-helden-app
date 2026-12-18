import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachUser } from './auth.js';
import { api } from './routes.js';

const DEFAULT_CLIENT_DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'dist');

export interface AppOptions {
  /** Built client to serve; `null` serves only the API (tests). Default: client/dist if it exists. */
  clientDist?: string | null;
}

/**
 * The HTTP app without any boot work (no migrations re-derive, no timers, no
 * listen): index.ts does that around it, the tests use it bare against an
 * in-memory database.
 */
export function createApp({ clientDist = DEFAULT_CLIENT_DIST }: AppOptions = {}): express.Express {
  const app = express();

  // Behind exactly one reverse proxy (nginx): take the real client IP from
  // X-Forwarded-For, so the login limiter works per IP instead of lumping
  // everyone together behind the proxy address.
  app.set('trust proxy', 1);
  // No "X-Powered-By: Express": it only reveals the stack and helps nobody.
  app.disable('x-powered-by');

  // HSTS only when running behind HTTPS (same signal as the secure cookie):
  // tells the browser to use https only for this domain from now on.
  const SECURE = /^(1|true)$/i.test(process.env.SECURE_COOKIES ?? '');
  if (SECURE) {
    app.use((_req, res, next) => {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
      next();
    });
  }

  app.use(express.json({ limit: '2mb' }));
  app.use(attachUser);
  app.use('/api', api);

  // Production: serve the built client (client/dist), SPA fallback to index.html
  if (clientDist && fs.existsSync(clientDist)) {
    // Vite content-hashes everything it emits under /assets (a changed file gets a
    // new name), so those can be cached for good. Everything else (index.html,
    // favicons, tiles) keeps a revalidating cache. A missing /assets file falls
    // through to the SPA fallback below, which is NOT static and so never gets the
    // immutable header (a stale tab after a redeploy must not cache an HTML 200 as a script).
    app.use(
      express.static(clientDist, {
        setHeaders(res, filePath) {
          const rel = path.relative(clientDist, filePath).split(path.sep);
          if (rel[0] === 'assets') res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          else if (rel[0] === 'index.html') res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(clientDist, 'index.html'));
      } else {
        next();
      }
    });
    console.log('Liefere gebauten Client aus client/dist aus');
  }

  return app;
}
