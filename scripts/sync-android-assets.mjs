import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const ANDROID_WWW_DIR = path.join(ROOT_DIR, 'android-app', 'app', 'src', 'main', 'assets', 'www');

// Exclude browser PWA service-worker files inside the locally bundled APK
// because WebViewAssetLoader already serves every file directly from APK assets!
const EXCLUDED_FILES = new Set(['sw.js', 'registerSW.js', 'aistudio']);
const EXCLUDED_PREFIXES = ['workbox-'];

function shouldSkip(name) {
  if (EXCLUDED_FILES.has(name)) return true;
  return EXCLUDED_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function copyDirectoryRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  let copiedCount = 0;

  for (const entry of entries) {
    if (shouldSkip(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      copiedCount += copyDirectoryRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      copiedCount += 1;
    }
  }
  return copiedCount;
}

function main() {
  if (!fs.existsSync(DIST_DIR)) {
    console.error(`[sync-android-assets] Missing dist/ directory at ${DIST_DIR}. Run "npm run build" first.`);
    process.exit(1);
  }

  const indexHtmlPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    console.error('[sync-android-assets] dist/index.html not found. Vite build may have failed.');
    process.exit(1);
  }

  // Clean previous bundled web assets so no stale hashed JS/CSS chunks linger inside the APK
  fs.rmSync(ANDROID_WWW_DIR, { recursive: true, force: true });
  fs.mkdirSync(ANDROID_WWW_DIR, { recursive: true });

  const fileCount = copyDirectoryRecursive(DIST_DIR, ANDROID_WWW_DIR);

  // Strip PWA service worker registration script tag from the APK's bundled index.html
  // so Android WebView loads strictly from APK assets without trying to register a browser SW.
  const bundledIndex = path.join(ANDROID_WWW_DIR, 'index.html');
  let html = fs.readFileSync(bundledIndex, 'utf8');
  html = html.replace(/<script[^>]*id="vite-plugin-pwa:register-sw"[^>]*><\/script>\s*/gi, '');
  fs.writeFileSync(bundledIndex, html, 'utf8');

  console.log(
    `[sync-android-assets] Bundled ${fileCount} local frontend files into android-app/app/src/main/assets/www/`
  );
}

main();
