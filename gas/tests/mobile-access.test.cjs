const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const mobileSource = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'components', 'mobile', 'IOSMobileSimulator.tsx'),
  'utf8'
);

test('mobile secondary navigation only lists modules allowed by the shared access policy', () => {
  assert.match(mobileSource, /import \{ canAccessModule, type HDOSModule \} from '\.\.\/\.\.\/core\/access-policy'/);
  assert.match(mobileSource, /\.filter\(\(\[tab\]\) => canAccessModule\(currentUser, tab\)\)/);
  for (const moduleName of ['incident', 'repository', 'contractor', 'ai', 'sync', 'settings']) {
    assert.match(mobileSource, new RegExp(`canAccessModule\\(currentUser, tab\\)`));
    assert.ok(mobileSource.includes(`['incident', 'repository', 'contractor', 'ai', 'sync', 'settings']`));
  }
});

test('mobile primary navigation protects every direct module entry point', () => {
  for (const moduleName of ['dashboard', 'inspection', 'hazard', 'map', 'pica']) {
    assert.ok(
      mobileSource.includes(`canAccessModule(currentUser, '${moduleName}') && <button`),
      `Expected ${moduleName} mobile entry to use the shared access policy`
    );
  }
});

test('mobile workspace returns to an authorized default when the active role loses access', () => {
  assert.match(mobileSource, /useEffect\(\(\) => \{\s*if \(!canAccessModule\(currentUser, activeTab\)\) \{\s*setActiveTab\('dashboard'\)/);
  assert.match(mobileSource, /currentUser\?\.roleVerified, roleKey, activeTab/);
});

test('mobile content rendering is guarded independently from navigation visibility', () => {
  for (const moduleName of ['dashboard', 'inspection', 'map', 'repository', 'pica', 'hazard', 'ai', 'incident', 'contractor', 'hse-statistics', 'sync', 'settings']) {
    assert.ok(
      mobileSource.includes(`activeTab === '${moduleName}' && canAccessModule(currentUser, '${moduleName}') &&`),
      `Expected ${moduleName} mobile content to require authorization at render time`
    );
  }
});

test('mobile workspace exposes logout and delegates to the central session handler', () => {
  assert.match(mobileSource, /interface IOSMobileSimulatorProps\s*\{\s*onLogout: \(\) => void/);
  assert.match(mobileSource, /onClick=\{onLogout\}/);
  assert.match(mobileSource, /aria-label="Keluar dari akun"/);
  const appSource = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'App.tsx'),
    'utf8'
  );
  assert.match(appSource, /<IOSMobileSimulator onLogout=\{handleLogout\} \/>/);
});

test('operational modules are lazy-loaded for desktop and mobile workspaces', () => {
  const lazyModules = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'lazyModules.tsx'),
    'utf8'
  );
  const appSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'App.tsx'), 'utf8');
  const wrapperSource = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'components', 'layout', 'WindowWrapper.tsx'),
    'utf8'
  );
  assert.equal((lazyModules.match(/lazy\(\(\) => import\(/g) || []).length, 13);
  assert.match(appSource, /from '\.\/components\/modules\/lazyModules'/);
  assert.match(mobileSource, /from '\.\.\/modules\/lazyModules'/);
  assert.match(wrapperSource, /<Suspense fallback=/);
  assert.match(mobileSource, /<Suspense fallback=/);
});

test('PDF and office parsing libraries are loaded only when their file format is used', () => {
  const parserSource = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'core', 'document-parser.ts'),
    'utf8'
  );
  assert.doesNotMatch(parserSource, /^import\s+(?:\*\s+as\s+)?(?:pdfjsLib|mammoth|XLSX|pdfWorkerUrl).*from\s+['"](?:pdfjs-dist|mammoth|xlsx)/m);
  assert.match(parserSource, /import\('pdfjs-dist'\)/);
  assert.match(parserSource, /import\('mammoth\/mammoth\.browser'\)/);
  assert.match(parserSource, /import\('xlsx'\)/);
});


test('mobile connection and queue indicators react to live sync events and clean up listeners', () => {
  assert.match(mobileSource, /import \{ hdosEvents \} from '\.\.\/\.\.\/core\/events'/);
  assert.match(mobileSource, /useState\(hdosSync\.getIsOnline\(\)\)/);
  assert.match(mobileSource, /useState\(hdosSync\.getQueue\(\)\.length\)/);
  assert.match(mobileSource, /hdosEvents\.on\('sync:queue_updated', updateQueue\)/);
  assert.match(mobileSource, /hdosEvents\.on\('sync:offline_status_changed', updateConnection\)/);
  assert.match(mobileSource, /return \(\) => \{ offQueue\(\); offConnection\(\); \}/);
  assert.match(mobileSource, /online \? <Wifi[\s\S]*: <WifiOff/);
});

test('mobile dynamic island is keyboard-accessible and announces its expanded state', () => {
  assert.match(mobileSource, /<button[\s\S]*aria-expanded=\{islandExpanded\}[\s\S]*aria-label=\{islandExpanded \? 'Tutup status koneksi dan sinkronisasi'/);
  assert.match(mobileSource, /focus-visible:outline-2/);
});
