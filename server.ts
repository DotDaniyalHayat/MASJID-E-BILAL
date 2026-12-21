import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { fetchAndCacheKarachiDailyData } from './server/aladhan.ts';
import { createApiApp } from './server/app.ts';
import { getDb } from './server/db.ts';
import { applyDueScheduledChanges } from './server/hijriService.ts';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = createApiApp();

  // Ensure DB is initialized on startup, apply due scheduled Hijri changes, and warm Karachi AlAdhan cache
  const db = await getDb();
  applyDueScheduledChanges(db).catch(() => {});
  fetchAndCacheKarachiDailyData(db, false).catch(() => {});

  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    app.use((req, res, next) => {
      if (
        req.method === 'GET' &&
        (req.path === '/' ||
          /\.(html|css|webmanifest)$/i.test(req.path) ||
          /(sw|registerSW)\.js$/i.test(req.path) ||
          !/\.[a-z0-9]+$/i.test(req.path))
      ) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
      next();
    });
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: 0,
        setHeaders(res, filePath) {
          if (
            /\.(html|webmanifest)$/i.test(filePath) ||
            /(sw|registerSW)\.js$/i.test(filePath)
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
          } else if (/[\\/]assets[\\/].*-[A-Za-z0-9_-]{6,}\.(js|css|woff2?)$/i.test(filePath) || /[\\/]fonts[\\/]/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          }
        },
      }),
    );
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Masjid-e-Bilal Prayer Timetable server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
