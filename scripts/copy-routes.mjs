import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve('dist');
const indexHtml = path.join(distDir, 'index.html');
const routes = [
  'trips',
  'expenses',
  'balances',
  'settlement',
  'analytics',
  'templates',
  'stays',
  'guides',
  'hotels',
  'login',
  'register',
  'auth/callback',
  'join',
  'settings',
];

// SPA fallback for static file hosts (GitHub Pages, S3, etc.)
fs.copyFileSync(indexHtml, path.join(distDir, '404.html'));

for (const route of routes) {
  const targetDir = path.join(distDir, route);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.copyFileSync(indexHtml, path.join(targetDir, 'index.html'));
}
