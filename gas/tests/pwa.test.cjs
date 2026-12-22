const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const manifest = fs.readFileSync(path.join(root, 'public', 'manifest.webmanifest'), 'utf8');
const installIconPath = path.join(root, 'public', 'logo-cgg.jpeg');
const worker = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.tsx'), 'utf8');
const vite = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
const buildValidator = fs.readFileSync(path.join(root, 'scripts', 'validate-pwa-build.mjs'), 'utf8');
const database = fs.readFileSync(path.join(root, 'src', 'core', 'db.ts'), 'utf8');

test('mobile web app manifest declares installable standalone HDOS scope', () => {
  const parsed = JSON.parse(manifest);
  assert.equal(parsed.name, 'CGG HDOS Enterprise');
  assert.equal(parsed.short_name, 'CGG HDOS');
  assert.equal(parsed.display, 'standalone');
  assert.equal(parsed.start_url, './');
  assert.equal(parsed.scope, './');
  assert.ok(parsed.icons.some(icon => icon.src === './logo-cgg.jpeg?v=10' && icon.sizes.includes('192x192') && icon.type === 'image/jpeg' && icon.purpose === 'any'));
  assert.ok(parsed.icons.some(icon => icon.src === './logo-cgg.jpeg?v=10' && icon.sizes.includes('512x512') && icon.type === 'image/jpeg' && icon.purpose === 'maskable'));
  assert.ok(fs.existsSync(installIconPath));
});

test('HTML exposes manifest, mobile install metadata, and touch icon', () => {
  assert.match(html, /rel="manifest" href="\.\/manifest\.webmanifest\?v=10"/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.doesNotMatch(html, /leaflet\.css/);
  assert.match(html, /rel="apple-touch-icon"/);
  assert.ok(html.includes("rel=\"icon\" type=\"image/jpeg\" href=\"./logo-cgg.jpeg?v=10\""));
  assert.match(html, /theme-color/);
});


test('inspection form dialog is portaled to the document body and cannot be clipped by mobile workspace ancestors', () => {
  const inspection = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'InspectionModule.tsx'), 'utf8');
  const styles = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  assert.match(inspection, /import \{ createPortal \} from 'react-dom'/);
  assert.match(inspection, /createPortal\([\s\S]*?document\.body/);
  assert.match(inspection, /max-h-\[100dvh\]/);
  assert.doesNotMatch(styles, /\\.hdos-mobile-content \\[role="dialog"\\] \\{/);
});

test('production frontend registers the service worker relative to the deployed base path', () => {
  assert.match(main, /import\.meta\.env\.PROD && 'serviceWorker' in navigator/);
  assert.match(main, /navigator\.serviceWorker\.register\(\`\$\{import\.meta\.env\.BASE_URL\}sw\.js\`/);
  assert.match(main, /updateViaCache: 'none'/);
});

test('service worker precaches app shell and built entry assets for offline reopening', () => {
  assert.match(worker, /fetch\(indexUrl, \{ cache: 'reload' \}\)/);
  assert.match(worker, /cache\.put\(indexUrl, response\.clone\(\)\)/);
  assert.ok(worker.includes('const assetPaths = new Set'));
  assert.ok(worker.includes("new URL('manifest.json', scopeUrl)"));
  assert.ok(worker.includes('assetPaths.add(assetEntry.file)'));
  assert.ok(worker.includes('cache.put(assetUrl.href, assetResponse)'));
  assert.ok(worker.includes('self.clients.claim()'));
  assert.ok(worker.includes("new URL('logo-cgg.jpeg?v=10', scopeUrl)"));
});

test('Vite exposes the complete build graph for lazy-module offline precaching', () => {
  assert.ok(vite.includes("manifest: 'manifest.json'"));
  assert.ok(worker.includes('Array.isArray(assetEntry.css)'));
  assert.ok(worker.includes('Array.isArray(assetEntry.assets)'));
});
test('Vite build manifest remains enabled for production artifact validation', () => {
  assert.match(vite, /manifest: 'manifest.json'/);
  assert.match(buildValidator, /manifest\.json/);
});

test('production artifact validator checks the PWA shell and every manifest asset', () => {
  assert.match(buildValidator, /manifest\.webmanifest/);
  assert.match(buildValidator, /manifest\.json/);
  assert.match(buildValidator, /entry\.isEntry/);
  assert.match(buildValidator, /existsSync\(absolutePath\)/);
  assert.match(buildValidator, /out-of-scope asset/);
});

test('repository document cache is isolated by authenticated user and preserves readable previews', () => {
  const repository = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'RepositoryModule.tsx'), 'utf8');
  assert.ok(repository.includes('getDocumentFileCacheId = (documentId: string, userId: string)'));
  assert.ok(repository.includes('encodeURIComponent(userId)'));
  assert.ok(repository.includes('getDocumentFileCacheId(doc.id, sessionSnapshot.userId)'));
  // PDF preview renders the original PDF in-app with PDF.js canvas pages.
  // Keep rendering paginated so mobile devices do not allocate canvases for every page.
  assert.match(repository, /const MobileSafePdfPreview[\s\S]*?import\('pdfjs-dist'\)/);
  assert.match(repository, /canvasRef = useRef<HTMLCanvasElement>/);
  assert.match(repository, /pdf\.getPage\(pageNumber\)/);
  assert.match(repository, /page\.render\(/);
  assert.match(repository, /Sebelumnya/);
  assert.match(repository, /Berikutnya/);
  assert.doesNotMatch(repository, /const MobileSafePdfPreview[\s\S]*?<iframe/);
  assert.ok(repository.includes("if (doc.fileType === 'XLSX')"));
  assert.ok(repository.includes('original-office-preview pre {'));
});
test('PWA cache upgrades remove stale HDOS shell versions', () => {
  assert.match(worker, /CACHE_NAME = CACHE_PREFIX \+ 'v13'/);
  assert.match(worker, /key\.startsWith\(CACHE_PREFIX\) && key !== CACHE_NAME/);
  assert.match(worker, /caches\.delete\(key\)/);
});

test('service worker never intercepts non-GET or cross-origin API requests', () => {
  assert.match(worker, /if \(request\.method !== 'GET'\) return/);
  assert.match(worker, /url\.origin !== self\.location\.origin/);
  assert.match(worker, /request\.destination\)\) return/);
  assert.match(worker, /if \(request\.mode === 'navigate'\)/);
  assert.match(worker, /cache\.match\(new URL\('index\.html', scopeUrl\)\.href\)/);
});

test('service worker keeps app assets same-origin and within its registration scope', () => {
  assert.match(worker, /assetUrl\.origin !== self\.location\.origin/);
  assert.match(worker, /assetUrl\.href\.startsWith\(scopeUrl\)/);
  assert.match(worker, /url\.href\.startsWith\(scopeUrl\.href\)/);
  assert.match(worker, /\['script', 'style', 'image', 'font'\]/);
});


test('uncached app assets return an explicit offline response instead of an empty service-worker result', () => {
  assert.match(worker, /\.catch\(\(\) => cached \|\| new Response\(/);
  assert.match(worker, /Aset HDOS ini belum tersimpan di cache/);
  assert.match(worker, /status: 503/);
  assert.match(worker, /Content-Type': 'text\/plain; charset=utf-8/);
});


test('mobile IndexedDB requests persistent browser storage without blocking startup', () => {
  assert.match(database, /const persistStorage = navigator\.storage\?\.persist/);
  assert.match(database, /persistStorage\.call\(navigator\.storage\)/);
  assert.match(database, /Persistent browser storage granted/);
  assert.match(database, /Persistent browser storage was not granted; keep regular backups/);
  assert.match(database, /Persistent storage request failed; continuing with browser defaults/);
  assert.ok(database.indexOf('resolve(openedDb)') > database.indexOf('persistStorage.call(navigator.storage)'));
});


test('sync module exposes offline storage usage, quota, and persistence status diagnostics', () => {
  const syncModule = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'SyncModule.tsx'), 'utf8');
  assert.match(syncModule, /navigator\.storage/);
  assert.match(syncModule, /storage\.estimate\(\)/);
  assert.match(syncModule, /storage\.persisted\(\)/);
  assert.match(syncModule, /Kapasitas Penyimpanan Offline Perangkat/);
  assert.match(syncModule, /Perlindungan eviksi/);
  assert.match(syncModule, /void refreshStorageStatus\(\)/);
});


test('CGG logo is used by app shell, desktop/mobile branding, and module loading states without white padding', () => {
  const app = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  const login = fs.readFileSync(path.join(root, 'src', 'components', 'auth', 'LoginScreen.tsx'), 'utf8');
  const menu = fs.readFileSync(path.join(root, 'src', 'components', 'layout', 'MenuBar.tsx'), 'utf8');
  const windowWrapper = fs.readFileSync(path.join(root, 'src', 'components', 'layout', 'WindowWrapper.tsx'), 'utf8');
  const mobile = fs.readFileSync(path.join(root, 'src', 'components', 'mobile', 'IOSMobileSimulator.tsx'), 'utf8');
  assert.match(app, /import cggLogo from '\.\.\/logo-cgg\.png\.jpeg'/);
  for (const source of [app, login, menu, windowWrapper, mobile]) {
    assert.match(source, /alt="Logo CGG"/);
  }
  assert.match(app, /object-cover/);
  assert.match(login, /object-cover/);
  assert.doesNotMatch(app, /bg-white p-2 shadow/);
  assert.doesNotMatch(login, /bg-white p-2 shadow/);
  assert.doesNotMatch(menu, /bg-white p-0\.5/);
  assert.doesNotMatch(windowWrapper, /bg-white p-1/);
  assert.doesNotMatch(mobile, /bg-white p-0\.5/);
  assert.match(windowWrapper, /Memuat modul operasional/);
  assert.match(mobile, /Memuat modul operasional/);
});


test('desktop and iPhone shells provide responsive device framing and motion-aware polish', () => {
  const app = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  const desktopWindow = fs.readFileSync(path.join(root, 'src', 'components', 'layout', 'WindowWrapper.tsx'), 'utf8');
  const mobile = fs.readFileSync(path.join(root, 'src', 'components', 'mobile', 'IOSMobileSimulator.tsx'), 'utf8');
  const styles = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  const dock = fs.readFileSync(path.join(root, 'src', 'components', 'layout', 'Dock.tsx'), 'utf8');
  const menu = fs.readFileSync(path.join(root, 'src', 'components', 'layout', 'MenuBar.tsx'), 'utf8');
  assert.match(app, /<MenuBar\s+onLogout=\{handleLogout\}\s*\/>/);
  assert.match(menu, /interface MenuBarProps\s*\{\s*onLogout: \(\) => void/);
  assert.match(menu, /onClick=\{onLogout\}/);
  assert.match(menu, /aria-label="Keluar dari akun"/);
  assert.match(app, /hdos-desktop-wallpaper/);
  assert.match(desktopWindow, /hdos-window/);
  assert.match(desktopWindow, /hdos-traffic-light/);
  assert.match(mobile, /hdos-iphone-stage/);
  assert.match(mobile, /hdos-iphone-shell/);
  assert.match(mobile, /hdos-dynamic-island/);
  assert.match(mobile, /hdos-home-indicator/);
  assert.match(styles, /@media \(min-width: 768px\)/);
  assert.match(styles, /@media \(max-width: 767px\)/);
  assert.match(styles, /prefers-reduced-motion/);
  assert.match(dock, /hdos-macos-dock/);
});


test('glass UI remains enabled on mobile and desktop wallpaper supports visible glass refraction', () => {
  const styles = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  assert.match(styles, /backdrop-filter: blur\(34px\) saturate\(175%\)/);
  assert.match(styles, /backdrop-filter: blur\(24px\) saturate\(165%\)/);
  assert.match(styles, /backdrop-filter: blur\(18px\) saturate\(155%\)/);
  assert.match(styles, /html\.hdos-low-end \.apple-glass-card[\s\S]*?backdrop-filter: none !important/);
  assert.match(styles, /rgba\(255,255,255,\.22\)/);
  assert.match(app, /className="hdos-desktop-wallpaper fixed inset-0 pointer-events-none z-0" \/>/);
  assert.doesNotMatch(app, /hdos-desktop-wallpaper[\s\S]{0,180}style=\{\{/);
});

test('contractor and subcontractor comparison chart is available within each tenant scope', () => {
  const dashboard = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'DashboardModule.tsx'), 'utf8');
  assert.match(dashboard, /const isOversight = companyCode === 'CGG' && sessionUser\?\.roleVerified === true/);
  assert.match(dashboard, /const canSeeCompanyComparison = isOwnerAdmin \|\| isOversight \|\| isContractor \|\| isSubcontractor/);
  assert.match(dashboard, /company\.companyRole === 'Subkon'/);
  assert.match(dashboard, /String\(company\.parentCompanyCode \|\| ''\)\.trim\(\)\.toUpperCase\(\) === companyCode/);
  assert.match(dashboard, /const tenantDashboardCodes = isContractor/);
  assert.match(dashboard, /roles\.includes\('Contractor'\)/);
  assert.match(dashboard, /roles\.includes\('Contractor PIC'\)/);
  assert.match(dashboard, /roles\.includes\('Company Admin'\)/);
  assert.match(dashboard, /isSubcontractor && companyCode \? \[companyCode\] : \[\]/);
  assert.match(dashboard, /Grafik siap — menunggu master perusahaan/);
  assert.match(dashboard, /\{canSeeCompanyComparison && \(/);
  assert.match(dashboard, /Perbandingan aktivitas perusahaan Anda dengan subkontraktor yang terdaftar di bawahnya/);
  assert.match(dashboard, /const dashboardInspections = store\.inspections\.filter\(recordInDashboardScope\)/);
  assert.match(dashboard, /const inspections = dashboardInspections\.filter/);
});


test('navigation falls back to the cached app shell for server errors but preserves client errors', () => {
  assert.match(worker, /if \(response\.status >= 500\)[\s\S]*?cache\.match\(new URL\('index\.html', scopeUrl\)\.href\)[\s\S]*?\|\| response/);
  assert.match(worker, /if \(response\.status >= 500\)[\s\S]*?return response;/);
});


test('constrained devices receive a lightweight visual profile without changing normal-device styling', () => {
  const styles = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  assert.match(main, /navigator\.hardwareConcurrency/);
  assert.match(main, /deviceMemory/);
  assert.match(main, /hdos-low-end/);
  assert.match(styles, /html\.hdos-low-end/);
  assert.match(styles, /backdrop-filter: none !important/);
  assert.match(styles, /transition: none !important/);
  assert.match(styles, /\.hdos-low-end \.hdos-window/);
});
