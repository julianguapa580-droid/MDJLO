import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb, DB_BACKEND } from './lib/db.js';
import { initAuth } from './lib/auth.js';
import { seedDatabase } from './lib/seed.js';
import { handleApi } from './lib/api.js';

const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(here, 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const LOG = process.env.LOG_REQUESTS === '1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.apk': 'application/vnd.android.package-archive',
};

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  );
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function notFound(res) {
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Página no encontrada · AsisteMuni</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f5ef;color:#0c2320;font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
  main{text-align:center;padding:32px;max-width:520px}
  .badge{display:inline-flex;align-items:center;gap:8px;background:#e3f1eb;color:#0a4c3d;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:8px 12px;border-radius:999px}
  h1{font-family:Georgia,"Times New Roman",serif;font-size:clamp(2.4rem,6vw,4rem);margin:20px 0 8px;letter-spacing:-.03em}
  p{color:#5c6f69;line-height:1.6}
  a{display:inline-block;margin-top:16px;background:#0c5c4a;color:#fff;text-decoration:none;font-weight:650;padding:12px 20px;border-radius:10px}
</style></head>
<body><main><span class="badge">Error 404</span><h1>No encontramos esta página.</h1>
<p>El enlace puede haber cambiado o la dirección está incompleta.</p>
<a href="/">Volver al inicio</a></main></body></html>`;
  sendText(res, 404, html, 'text/html; charset=utf-8');
}

function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendText(res, 400, 'Solicitud inválida.');
  }

  if (pathname === '/app' || pathname === '/app/') {
    res.writeHead(302, { Location: '/app.html', 'Cache-Control': 'no-store' });
    return res.end();
  }

  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = resolve(PUBLIC_DIR, relative);

  if (!filePath.startsWith(PUBLIC_DIR + sep) && filePath !== PUBLIC_DIR) {
    return sendText(res, 403, 'Acceso denegado.');
  }

  if (!existsSync(filePath)) return notFound(res);

  let stat;
  try {
    stat = statSync(filePath);
  } catch {
    return notFound(res);
  }
  if (!stat.isFile()) return notFound(res);

  const ext = extname(filePath).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';
  const etag = `W/"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}"`;

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, {
      ETag: etag,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=0, must-revalidate',
    });
    return res.end();
  }

  const cacheControl =
    ext === '.html' || ext === '.js' || ext === '.css' || ext === '.webmanifest'
      ? 'no-cache'
      : ext === '.png' || ext === '.svg' || ext === '.jpg' || ext === '.webp'
        ? 'public, max-age=86400'
        : 'public, max-age=3600';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    ...(ext === '.apk' ? { 'Content-Disposition': 'attachment; filename="AsisteMuni.apk"' } : {}),
    'Cache-Control': cacheControl,
    ETag: etag,
    'Last-Modified': new Date(stat.mtimeMs).toUTCString(),
  });

  if (req.method === 'HEAD') return res.end();
  return res.end(readFileSync(filePath));
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  securityHeaders(res);

  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return sendText(res, 400, 'Solicitud inválida.');
  }
  try {
    if (
      url.pathname === '/api' ||
      url.pathname.startsWith('/api/') ||
      url.pathname === '/favicon.ico' ||
      url.pathname === '/favicon.png' ||
      url.pathname === '/apple-touch-icon.png'
    ) {
      await handleApi(req, res, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url);
    } else {
      sendText(res, 405, 'Método no permitido.');
    }
  } catch (error) {
    const code = error?.code || '';
    if (!['ECONNRESET', 'EPIPE', 'ERR_STREAM_DESTROYED', 'ERR_STREAM_WRITE_AFTER_END'].includes(code)) {
      console.error('[server]', error);
    }
    if (!res.headersSent) sendText(res, 500, 'Error interno del servidor.');
    else if (!res.writableEnded) res.end();
  } finally {
    if (LOG) {
      console.log(`${req.method} ${url.pathname} → ${res.statusCode} (${Date.now() - started} ms)`);
    }
  }
});

/* Conexiones keep-alive: evita cortes (ECONNRESET) cuando el cliente reutiliza
   un socket justo mientras el servidor lo cierra. */
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 120_000;

server.on('clientError', (error, socket) => {
  if (error.code === 'ECONNRESET' || !socket.writable) {
    socket.destroy();
    return;
  }
  socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
});

await initDb();
await initAuth();
await seedDatabase();

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  AsisteMuni · Sistema de Asistencia de Practicantes');
  console.log('  -------------------------------------------------');
  console.log(`  Sitio público:  http://localhost:${PORT}/`);
  console.log(`  Aplicación:     http://localhost:${PORT}/app.html`);
  console.log(`  Base de datos:  ${DB_BACKEND}`);
  console.log('');
  console.log('  Accesos de demostración');
  console.log('  Administración: julianguapa717@gmail.com / 12345678');
  console.log('  Supervisión:    supervisor@santarosa.gob.pe / 12345678');
  console.log('  Practicante:    josemoncada200@gmail.com / 12345678');
  console.log('');
});

function shutdown() {
  server.closeIdleConnections?.();
  server.close(() => process.exit(0));
  setTimeout(() => {
    server.closeAllConnections?.();
    process.exit(0);
  }, 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
