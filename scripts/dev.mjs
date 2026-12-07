import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import configHandler from '../api/config.js';
import orderHandler from '../api/order.js';
import ordersHandler from '../api/orders.js';
import verifyPaymentHandler from '../api/verify-payment.js';
import deviceReadyHandler from '../api/device-ready.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = process.env.QUEUESENSE_ENV_FILE || join(root, '.env.local');

try {
  process.loadEnvFile(envFile);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const routes = new Map([
  ['/api/config', configHandler],
  ['/api/order', orderHandler],
  ['/api/orders', ordersHandler],
  ['/api/verify-payment', verifyPaymentHandler],
  ['/api/device-ready', deviceReadyHandler]
]);
const contentTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.ico', 'image/x-icon']
]);

const server = http.createServer(async (req, res) => {
  setSecurityHeaders(res);

  let url;
  try {
    url = new URL(req.url || '/', 'http://localhost');
  } catch {
    return sendText(res, 400, 'Invalid request URL.');
  }

  req.query = Object.fromEntries(url.searchParams);
  const route = routes.get(url.pathname);

  if (route) {
    try {
      await route(req, res);
    } catch (error) {
      console.error('[queuesense-local-api]', error);
      if (!res.writableEnded) sendText(res, 500, 'Something went wrong on our side. Please try again.');
    }
    return;
  }

  await serveStatic(req, res, url.pathname);
});

server.listen(port, host, () => {
  console.log(`QueueSense is running at http://localhost:${port}`);
  console.log(`Admin console: http://localhost:${port}/admin/login.html`);
  console.log(`Public config: http://localhost:${port}/api/config`);
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    console.log('Supabase is not configured yet. Copy .env.example to .env.local and add your keys.');
  }
});

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return sendText(res, 405, 'Method not allowed.');
  }

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return sendText(res, 400, 'Invalid file path.');
  }

  const segments = decoded.split(/[/\\]/).filter(Boolean);
  if (decoded.includes('\0') || segments.some((segment) => segment.startsWith('.'))) {
    return sendText(res, 403, 'Forbidden.');
  }

  const relativePath = decoded.replace(/^[/\\]+/, '');
  let filePath = resolve(root, relativePath);
  if (filePath !== root && !filePath.startsWith(`${root}${sep}`)) {
    return sendText(res, 403, 'Forbidden.');
  }

  try {
    let info = await stat(filePath);
    if (info.isDirectory()) {
      filePath = join(filePath, 'index.html');
      info = await stat(filePath);
    }
    if (!info.isFile()) throw fileNotFound();

    const data = await readFile(filePath);
    const extension = extname(filePath).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', contentTypes.get(extension) || 'application/octet-stream');
    res.setHeader('Content-Length', data.length);
    res.setHeader('Cache-Control', 'no-store');
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return sendText(res, 404, 'Page not found.');
    }
    console.error('[queuesense-local-static]', error);
    if (!res.writableEnded) sendText(res, 500, 'Something went wrong on our side. Please try again.');
  }
}

function fileNotFound() {
  const error = new Error('File not found.');
  error.code = 'ENOENT';
  return error;
}

function sendText(res, status, message) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(message);
}
