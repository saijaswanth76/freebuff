import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const assets = path.join(root, 'assets');
const store = path.join(root, '..', 'store');
await fs.mkdir(assets, { recursive: true });
await fs.mkdir(store, { recursive: true });

const brand = {
  orange: '#EA580C',
  deep: '#C2410C',
  amber: '#F59E0B',
  green: '#16A34A',
  cream: '#FFF7ED',
  ink: '#1F2937',
};

const heart = (x, y, scale = 1, fill = '#FFFFFF') => `
  <g transform="translate(${x} ${y}) scale(${scale})">
    <path d="M0 118 C-112 43 -170 -18 -170 -93 C-170 -166 -108 -207 -44 -207 C-12 -207 16 -193 39 -165 C63 -193 91 -207 123 -207 C187 -207 249 -166 249 -93 C249 -18 191 43 79 118 L39 143 Z" fill="${fill}"/>
  </g>`;

const iconSvg = (withBackground = true, foregroundOnly = false) => `
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FB923C"/>
      <stop offset="0.55" stop-color="${brand.orange}"/>
      <stop offset="1" stop-color="${brand.deep}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.28" cy="0.18" r="0.75">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.28"/>
      <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
  </defs>
  ${withBackground ? `<rect width="1024" height="1024" rx="${foregroundOnly ? 0 : 224}" fill="url(#bg)"/><rect width="1024" height="1024" rx="${foregroundOnly ? 0 : 224}" fill="url(#glow)"/>` : ''}
  <g transform="translate(512 510)">
    <circle r="292" fill="#FFFFFF" opacity="0.12"/>
    ${heart(-56, 45, 1.42)}
    <path d="M-118 -302 C-78 -405 32 -438 128 -412 C100 -315 15 -268 -118 -302 Z" fill="#FDE68A"/>
    <path d="M-102 -300 C-42 -355 38 -378 106 -372" fill="none" stroke="#FFFFFF" stroke-width="14" stroke-linecap="round" opacity="0.75"/>
  </g>
</svg>`;

const splashSvg = (dark = false) => `
<svg xmlns="http://www.w3.org/2000/svg" width="2732" height="2732" viewBox="0 0 2732 2732">
  <defs>
    <linearGradient id="s" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FB923C"/>
      <stop offset="0.55" stop-color="${brand.orange}"/>
      <stop offset="1" stop-color="${brand.deep}"/>
    </linearGradient>
  </defs>
  <rect width="2732" height="2732" fill="${dark ? '#9A3412' : 'url(#s)'}"/>
  <circle cx="1366" cy="1180" r="470" fill="#FFFFFF" opacity="0.08"/>
  <g transform="translate(1366 1120)">
    ${heart(-58, 48, 1.5)}
    <path d="M-110 -306 C-68 -414 48 -448 148 -420 C118 -320 30 -270 -110 -306 Z" fill="#FDE68A"/>
  </g>
  <text x="1366" y="1600" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="176" font-weight="800" fill="#FFFFFF">FreeBuff</text>
  <text x="1366" y="1710" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="58" font-weight="500" letter-spacing="5" fill="#FFEDD5">SHARE FOOD · DELIVER HOPE</text>
</svg>`;

const featureSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
  <defs>
    <linearGradient id="f" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFF7ED"/>
      <stop offset="0.55" stop-color="#FFEDD5"/>
      <stop offset="1" stop-color="#FED7AA"/>
    </linearGradient>
    <linearGradient id="mark" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FB923C"/>
      <stop offset="1" stop-color="${brand.deep}"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="500" fill="url(#f)"/>
  <circle cx="905" cy="70" r="200" fill="#FDBA74" opacity="0.35"/>
  <circle cx="960" cy="430" r="150" fill="#86EFAC" opacity="0.22"/>
  <rect x="78" y="140" width="220" height="220" rx="58" fill="url(#mark)"/>
  <g transform="translate(188 250) scale(0.46)">${heart(-56, 45, 1.42)}<path d="M-118 -302 C-78 -405 32 -438 128 -412 C100 -315 15 -268 -118 -302 Z" fill="#FDE68A"/></g>
  <text x="340" y="242" font-family="Segoe UI, Arial, sans-serif" font-size="92" font-weight="800" fill="${brand.ink}">FreeBuff</text>
  <text x="344" y="304" font-family="Segoe UI, Arial, sans-serif" font-size="34" font-weight="600" fill="#9A3412">Share surplus food. Deliver real hope.</text>
  <text x="344" y="356" font-family="Segoe UI, Arial, sans-serif" font-size="24" font-weight="500" fill="#64748B">Donors · Restaurants · NGOs · Volunteers</text>
  <rect x="344" y="387" width="176" height="8" rx="4" fill="${brand.green}"/>
</svg>`;

const writePng = async (svg, file, width, height) => {
  await sharp(Buffer.from(svg), { density: 144 })
    .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(file);
};

await Promise.all([
  writePng(iconSvg(true), path.join(assets, 'icon-only.png'), 1024, 1024),
  writePng(iconSvg(false), path.join(assets, 'icon-foreground.png'), 1024, 1024),
  writePng('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="#EA580C"/></svg>', path.join(assets, 'icon-background.png'), 1024, 1024),
  writePng(splashSvg(false), path.join(assets, 'splash.png'), 2732, 2732),
  writePng(splashSvg(true), path.join(assets, 'splash-dark.png'), 2732, 2732),
  writePng(iconSvg(true), path.join(store, 'app-icon-512.png'), 512, 512),
  writePng(featureSvg, path.join(store, 'feature-graphic-1024x500.png'), 1024, 500),
]);

console.log('Generated app icons, splash screens, store icon and feature graphic.');
