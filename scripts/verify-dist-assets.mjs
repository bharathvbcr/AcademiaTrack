import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const assetsDir = path.join(distDir, 'assets');

const MAX_INTER_BYTES = 250 * 1024;
const MAX_LOGO_BYTES = 25 * 1024;
const MAX_COMBINED_BYTES = 300 * 1024;

function fail(message) {
  console.error(`[check:assets] FAIL: ${message}`);
  process.exit(1);
}

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

if (!fs.existsSync(distDir) || !fs.existsSync(assetsDir)) {
  fail('dist/ or dist/assets/ does not exist. Run `bun run build` first.');
}

const allDistFiles = walkFiles(distDir).map((filePath) => ({
  fullPath: filePath,
  relPath: path.relative(distDir, filePath).replaceAll('\\', '/'),
  name: path.basename(filePath),
  size: fs.statSync(filePath).size,
}));

// 1. Assert zero material-symbols font files anywhere in dist/
const materialSymbolFiles = allDistFiles.filter((f) => /material-symbols/i.test(f.name));
if (materialSymbolFiles.length > 0) {
  fail(`Found disallowed material-symbols assets: ${materialSymbolFiles.map((f) => f.relPath).join(', ')}`);
}

// 2. Assert zero duplicate AcademiaTrack.png copies anywhere in dist/
const legacyLogoFiles = allDistFiles.filter((f) => /AcademiaTrack.*\.png$/i.test(f.name));
if (legacyLogoFiles.length > 0) {
  fail(`Found disallowed AcademiaTrack PNG copy: ${legacyLogoFiles.map((f) => f.relPath).join(', ')}`);
}

// 3. Assert only latin (and optional latin-ext) Inter WOFF2 files exist
const interFiles = allDistFiles.filter((f) => /^inter-/i.test(f.name));
const invalidInterFiles = interFiles.filter(
  (f) => !/^inter-latin(?:-ext)?-(?:400|500|600|700)-normal-[^.]+\.woff2$/i.test(f.name)
);
if (invalidInterFiles.length > 0) {
  fail(`Found non-latin or non-WOFF2 Inter font files: ${invalidInterFiles.map((f) => f.relPath).join(', ')}`);
}
if (interFiles.length === 0 || interFiles.length > 8) {
  fail(`Expected between 4 and 8 Inter WOFF2 files, found ${interFiles.length}`);
}

const interBytes = interFiles.reduce((sum, f) => sum + f.size, 0);
if (interBytes >= MAX_INTER_BYTES) {
  fail(`Inter font payload (${interBytes} bytes) exceeds budget (${MAX_INTER_BYTES} bytes)`);
}

// 4. Assert exactly one resized logo asset under 25 KB
const logoFiles = allDistFiles.filter((f) => /^assets\/logo-[^.]+\.(?:png|webp)$/i.test(f.relPath));
if (logoFiles.length !== 1) {
  fail(`Expected exactly 1 hashed logo asset in dist/assets/, found ${logoFiles.length}: ${logoFiles.map((f) => f.relPath).join(', ')}`);
}
const logoBytes = logoFiles[0].size;
if (logoBytes >= MAX_LOGO_BYTES) {
  fail(`Logo asset ${logoFiles[0].relPath} (${logoBytes} bytes) exceeds budget (${MAX_LOGO_BYTES} bytes)`);
}

// 5. Assert combined static asset size for icons/Inter/logos is under 300 KB
const combinedBytes = interBytes + logoBytes;
if (combinedBytes >= MAX_COMBINED_BYTES) {
  fail(`Combined Inter + logo asset payload (${combinedBytes} bytes) exceeds budget (${MAX_COMBINED_BYTES} bytes)`);
}

console.log(
  `[check:assets] PASS: 0 material-symbols fonts, ${interFiles.length} Inter WOFF2 files (${(interBytes / 1024).toFixed(1)} KB), ` +
  `1 logo (${logoFiles[0].relPath}, ${(logoBytes / 1024).toFixed(1)} KB), combined ${(combinedBytes / 1024).toFixed(1)} KB < 300 KB`
);
