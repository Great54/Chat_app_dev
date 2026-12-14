import { cp, mkdir } from 'node:fs/promises';

const legacyAssetRoot = new URL('../dist/public/', import.meta.url);
await mkdir(legacyAssetRoot, { recursive: true });

// Existing profiles and room posts store URLs with a /public prefix.
await Promise.all(['avatars', 'rooms'].map(directory => cp(
  new URL(`../dist/${directory}/`, import.meta.url),
  new URL(`${directory}/`, legacyAssetRoot),
  { recursive: true },
)));

const licenses = new URL('../dist/licenses/', import.meta.url);
await mkdir(licenses, { recursive: true });
await cp(
  new URL('../node_modules/@fontsource-variable/plus-jakarta-sans/LICENSE', import.meta.url),
  new URL('plus-jakarta-sans.txt', licenses),
);
