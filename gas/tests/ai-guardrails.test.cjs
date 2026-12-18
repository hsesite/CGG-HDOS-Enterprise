const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const ai = fs.readFileSync(path.join(root, 'src', 'core', 'ai.ts'), 'utf8');
const moduleSource = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'AIModule.tsx'), 'utf8');

test('AI vision is explicitly a demo and cannot create operational hazard records', () => {
  assert.match(ai, /DEMO ONLY: this deterministic sample does not inspect imageUrl/);
  assert.match(moduleSource, /DEMO SIMULASI — BUKAN HASIL ANALISIS FOTO/);
  assert.match(moduleSource, /Hasil ini hanya simulasi demonstrasi/);
  assert.doesNotMatch(moduleSource, /await createHazardAction\(/);
  assert.doesNotMatch(moduleSource, /CAM-PIT-JAJA-04 · LIVE SENSOR FEED/);
});

test('AI document parser is not represented as actual file upload or parsing', () => {
  assert.match(moduleSource, /Upload dan parsing dokumen aktual belum tersedia/);
  assert.match(moduleSource, /Contoh Template Formulir \(Simulasi\)/);
});

test('rule-based SMKP guidance does not invent KTT PICA closure approval or generic slope factors', () => {
  assert.match(ai, /Alur PICA HDOS berakhir pada persetujuan SPV HSE; KTT bukan tahap persetujuan penutupan PICA/);
  assert.doesNotMatch(ai, /diverifikasi oleh KTT sebelum penutupan status/);
  assert.match(ai, /Jangan menggunakan angka FK generik sebagai pengganti kajian geoteknik yang disahkan/);
});

test('inspection records never substitute hard-coded sample GPS coordinates', () => {
  const inspection = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'InspectionModule.tsx'), 'utf8');
  assert.match(inspection, /navigator\.geolocation\.getCurrentPosition/);
  assert.match(inspection, /Never substitute hard-coded sample coordinates/);
  assert.doesNotMatch(inspection, /lat: -2\.9395/);
  assert.doesNotMatch(inspection, /51S 385100 mE 9674800 mN/);
});

test('GIS map rejects blank and null coordinate values before numeric coercion', () => {
  const map = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'MapModule.tsx'), 'utf8');
  assert.match(map, /typeof value === 'string' && value\.trim\(\) !== ''/);
  assert.match(map, /typeof value === 'number' && Number\.isFinite\(value\)/);
  assert.match(map, /lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180/);
  assert.doesNotMatch(map, /Number\.isFinite\(Number\(location\.lat\)\)/);
});

test('incident report submission always releases busy state and surfaces save errors', () => {
  const incident = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'IncidentModule.tsx'), 'utf8');
  const start = incident.indexOf('const handleSubmit = async');
  const end = incident.indexOf('\n  return (', start);
  const handler = incident.slice(start, end);
  assert.match(handler, /try \{/);
  assert.match(handler, /catch \(error\)/);
  assert.match(handler, /finally \{\s*submittingRef\.current = false;\s*setSubmitting\(false\);\s*\}/);
  assert.match(handler, /if \(!title\.trim\(\) \|\| !location \|\| !date \|\| !time\)/);
});

test('PICA store allows verified HSE to close without a second approval chain', () => {
  const store = fs.readFileSync(path.join(root, 'src', 'core', 'store.ts'), 'utf8');
  assert.match(store, /const isHSEValidator = sessionUser\?\.roleVerified === true && roles\.some\(candidateRole => \['Foreman Safety', 'SPV HSE'\]\.includes\(candidateRole\)\)/);
  assert.match(store, /if \(!isAdminCGG && !isHSEValidator\) throw new Error\('Penutupan PICA hanya dapat dilakukan HSE terverifikasi atau Admin CGG\.'/);
  assert.doesNotMatch(store, /if \(!isAdminCGG && \(currentStages\.foreman !== true \|\| currentStages\.spvHse !== true\)\)/);
});

test('PICA final closure is available to verified HSE after department submission', () => {
  const pica = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'PICAModule.tsx'), 'utf8');
  assert.match(pica, /const isHSEValidator = isVerifiedReviewer/);
  assert.match(pica, /const canClosePica = isAdminCGG \|\| isHSEValidator/);
  assert.match(pica, /!canClosePica \|\| \(!isAdminCGG && selectedPica\.status !== 'WAITING_HSE'\)/);
  assert.match(pica, /isAdminCGG \? selectedPica\.status !== 'CLOSED' : selectedPica\.status === 'WAITING_HSE'/);
  assert.match(pica, /Pengajuan penyelesaian dapat dilakukan PIC atau Foreman ke atas pada departemen terkait/);
  assert.match(pica, /const isVerifiedReviewer = sessionUser\?\.roleVerified === true && sessionRoles\.some\(\(role\) => \['Foreman Safety', 'SPV HSE'\]\.includes\(role\)\)/);
});

test('dashboard owner-wide data scope follows the verified Admin CGG role', () => {
  const dashboard = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'DashboardModule.tsx'), 'utf8');
  // Admin CGG is the owner-level role; backend authorization remains authoritative
  // for every cloud request and must not be replaced by a client-side tenant check.
  assert.match(dashboard, /const isOwnerAdmin = roles\.includes\('Admin CGG'\)/);
  assert.match(dashboard, /Cakupan data mengikuti otorisasi perusahaan pada server/);
});


test('dashboard PICA KPI reports total, active, closed, and source breakdown separately', () => {
  const dashboard = fs.readFileSync(path.join(root, 'src', 'components', 'modules', 'DashboardModule.tsx'), 'utf8');
  assert.match(dashboard, /const inspectionPicas = dashboardPicas\.filter\(\(p\) => p\.source === 'INSPECTION'\)\.length/);
  assert.match(dashboard, /const hazardPicas = dashboardPicas\.filter\(\(p\) => p\.source === 'HAZARD'\)\.length/);
  assert.match(dashboard, /<span>\{dashboardPicas\.length\}<\/span>/);
  assert.match(dashboard, /\{activePicas\} aktif · \{dashboardPicas\.length - activePicas\} Closed/);
});

test('desktop dashboard tooltip text remains dark on its light tooltip surface', () => {
  const css = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  assert.match(css, /\.hdos-desktop-shell \.hdos-dashboard \.recharts-tooltip-wrapper \.recharts-tooltip-item[\s\S]*?color: #24121b !important/);
  assert.match(css, /\.hdos-desktop-shell \.hdos-dashboard :is\(\.text-neutral-400,\.text-neutral-500,\.text-neutral-300/);
});
