import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  ClipboardList,
  CheckCircle2,
  Clock,
  Activity,
  Flame,
  CloudLightning,
  MapPin,
  ArrowRight,
  Plus,
  TrendingUp,
  LocateFixed,
  RefreshCw,
  Wind,
  Droplets,
  ThermometerSun,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { useHDOSStore } from '../../core/store';
import { hdosSync } from '../../core/sync';
import { AuthState } from '../../core/auth-state';
import { hdosEvents } from '../../core/events';
import { hseApi } from '../../core/api';

export const DashboardModule: React.FC = () => {
  const store = useHDOSStore();
  const sessionUser = AuthState.getUser();
  const roles = sessionUser?.roles || [];
  const companyCode = String(sessionUser?.companyCode || '').trim().toUpperCase();
  // Match backend Admin CGG identity requirements; a role label alone must not
  // unlock enterprise-wide dashboard aggregation for another tenant.
  const isOwnerAdmin = roles.includes('Admin CGG');
  const isOversight = companyCode === 'CGG' && sessionUser?.roleVerified === true && roles.some((role) => ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].includes(role));
  // Use server-assigned account roles to decide whether the comparison panel
  // is applicable. The company master determines only which child tenants may
  // appear; a delayed or incomplete master must not hide the entire chart.
  const isSubcontractor = Boolean(sessionUser?.parentCompanyCode) ||
    roles.includes('Subkon') ||
    store.contractors.some(company => company.code.toUpperCase() === companyCode && company.companyRole === 'Subkon');
  const isContractor = !isSubcontractor && (
    roles.includes('Contractor') ||
    roles.includes('Contractor PIC') ||
    roles.includes('Company Admin') ||
    store.contractors.some(company => company.code.toUpperCase() === companyCode && company.companyRole === 'Contractor')
  );
  const childSubcontractors = isContractor
    ? store.contractors.filter(company =>
        company.companyRole === 'Subkon' &&
        String(company.parentCompanyCode || '').trim().toUpperCase() === companyCode &&
        company.status !== 'SUSPENDED'
      )
    : [];
  const tenantDashboardCodes = isContractor
    ? [...new Set([companyCode, ...childSubcontractors.map(company => company.code.trim().toUpperCase())].filter(Boolean))]
    : isSubcontractor && companyCode ? [companyCode] : [];
  const dashboardTitle = isOwnerAdmin ? 'Dashboard Owner CGG' : isOversight ? 'Dashboard Pengawasan CGG' : isContractor ? `Dashboard ${companyCode}` : isSubcontractor ? `Dashboard Subkon ${companyCode}` : `Dashboard ${companyCode || 'Perusahaan'}`;
  const cloudRefreshLabel = store.lastCloudRefreshAt ? new Date(store.lastCloudRefreshAt).toLocaleString('id-ID') : 'Belum ada snapshot cloud pada sesi ini';
  const cloudRefreshWarning = store.cloudRefreshFailedSources.length > 0 ? ` · Sumber gagal: ${store.cloudRefreshFailedSources.join(', ')}` : '';

  const dashboardDescription = isOwnerAdmin
    ? 'Konsolidasi seluruh perusahaan dan wilayah dalam HDOS.'
    : isOversight
      ? 'Cakupan pengawasan seluruh kontraktor aktif dan subkontraktor terdaftar sesuai master perusahaan.'
      : isContractor
        ? `Data ${companyCode} dan subkontraktor yang terdaftar di bawah perusahaan ini.`
        : isSubcontractor
          ? 'Data terbatas pada perusahaan subkontraktor Anda.'
          : 'Data operasional sesuai perusahaan dan hak akses akun Anda.';

  // Dashboard summaries are filtered again in the browser for offline data already cached on this device.
  // Server-side tenant filtering remains authoritative for every API request.
  const recordInDashboardScope = (record: unknown): boolean => {
    if (isOwnerAdmin) return true;
    const item = record as Record<string, unknown>;
    const recordCompany = String(item.companyCode || item.contractorCode || item.ownerCompanyCode || '').trim().toUpperCase();
    const recordSubkon = String(item.subcontractorCode || item.subkonCode || '').trim().toUpperCase();
    const recordParent = String(item.parentCompanyCode || '').trim().toUpperCase();
    if (isOversight) { const allowed = new Set(store.contractors.flatMap(company => [company.code, company.parentCompanyCode || '']).map(code => String(code).trim().toUpperCase()).filter(Boolean)); return allowed.has(recordCompany) || allowed.has(recordParent) || allowed.has(recordSubkon); }
    if (!companyCode) return false;
    if (isSubcontractor) return recordCompany === companyCode || recordSubkon === companyCode;
    if (isContractor) { const allowed = new Set(tenantDashboardCodes); return allowed.has(recordCompany) || allowed.has(recordParent) || allowed.has(recordSubkon); }
    return recordCompany === companyCode || recordSubkon === companyCode;
  };
  const dashboardInspections = store.inspections.filter(recordInDashboardScope);
  const dashboardHazards = store.hazards.filter(recordInDashboardScope);
  const dashboardPicas = store.picas.filter(recordInDashboardScope);

  const completedInspections = dashboardInspections.filter(record => record.status === 'COMPLETED' || record.status === 'PICA_TRIGGERED');
  const totalInspections = completedInspections.length;
  const complianceScore = totalInspections > 0 ? completedInspections.reduce((total, record) => total + Number(record.scorePercent || 0), 0) / totalInspections : null;
  const openHazards = dashboardHazards.filter((h) => h.status !== 'CLOSED').length;
  const criticalHazards = dashboardHazards.filter((h) => h.status !== 'CLOSED' && h.riskMatrix?.level === 'CRITICAL').length;
  const activePicas = dashboardPicas.filter((p) => p.status !== 'CLOSED').length;
  const inspectionPicas = dashboardPicas.filter((p) => p.source === 'INSPECTION').length;
  const hazardPicas = dashboardPicas.filter((p) => p.source === 'HAZARD').length;
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const overduePicas = dashboardPicas.filter((p) =>
    p.status !== 'CLOSED' && p.status !== 'WAITING_HSE' &&
    Boolean(p.targetDate) && String(p.targetDate).slice(0, 10) < todayKey
  ).length;

  const isCompanyAdmin = roles.includes('Company Admin');
  const canSeeHSERegister = isOwnerAdmin || isCompanyAdmin;
  const [hseStatistics, setHseStatistics] = useState<Array<Record<string, any>>>([]);
  const [hseStatisticsLoading, setHseStatisticsLoading] = useState(false);
  useEffect(() => {
    if (!canSeeHSERegister) return;
    let active = true;
    setHseStatisticsLoading(true);
    hseApi.listHSEStatistics()
      .then(rows => { if (active) setHseStatistics(rows as Array<Record<string, any>>); })
      .catch(error => { console.warn('[HDOS Dashboard] Statistik HSE tidak dapat dimuat:', error); })
      .finally(() => { if (active) setHseStatisticsLoading(false); });
    return () => { active = false; };
  }, [canSeeHSERegister, companyCode]);
  const hseSummary = useMemo(() => hseStatistics.reduce((acc, row) => {
    const manpower = Array.isArray(row.manpowerByDepartment) ? row.manpowerByDepartment.reduce((sum: number, item: any) => sum + Number(item.count || 0), 0) : 0;
    const parent = String(row.parentCompanyCode || row.companyCode || '').toUpperCase();
    acc.manpower += manpower;
    (Array.isArray(row.manpowerByDepartment) ? row.manpowerByDepartment : []).forEach((item: any) => { const department = String(item.department || 'Lainnya'); acc.departments[department] = (acc.departments[department] || 0) + Number(item.count || 0); });
    acc.hours += manpower * (parent === 'CGG' ? 8 : parent === 'VIP' ? 10 : parent === 'SLS' ? 11 : 0);
    acc.permits += Array.isArray(row.permitRecords) ? row.permitRecords.length : 0;
    acc.fleet += Array.isArray(row.fleetRecords) ? row.fleetRecords.length : 0;
    acc.violations += Array.isArray(row.violationRecords) ? row.violationRecords.length : 0;
    (Array.isArray(row.permitRecords) ? row.permitRecords : []).forEach((item: any) => { const key = item.type === 'SIMPER' ? 'SIMPER' : 'Mine Permit'; acc.permitTypes[key] = (acc.permitTypes[key] || 0) + 1; });
    (Array.isArray(row.fleetRecords) ? row.fleetRecords : []).forEach((item: any) => { const key = item.category === 'LV' ? 'LV' : item.category === 'DT' ? 'DT' : 'Alat Berat'; acc.fleetTypes[key] = (acc.fleetTypes[key] || 0) + 1; });
    (Array.isArray(row.violationRecords) ? row.violationRecords : []).forEach((item: any) => { const key = String(item.sanction || 'Belum ditentukan'); acc.sanctions[key] = (acc.sanctions[key] || 0) + 1; });
    const code = String(row.companyCode || 'UNKNOWN').toUpperCase();
    if (!acc.companies[code]) acc.companies[code] = { manpower: 0, hours: 0, permits: 0, fleet: 0, violations: 0 };
    acc.companies[code].manpower += manpower;
    acc.companies[code].hours += manpower * (parent === 'CGG' ? 8 : parent === 'VIP' ? 10 : parent === 'SLS' ? 11 : 0);
    acc.companies[code].permits += Array.isArray(row.permitRecords) ? row.permitRecords.length : 0;
    acc.companies[code].fleet += Array.isArray(row.fleetRecords) ? row.fleetRecords.length : 0;
    acc.companies[code].violations += Array.isArray(row.violationRecords) ? row.violationRecords.length : 0;
    return acc;
  }, { manpower: 0, hours: 0, permits: 0, fleet: 0, violations: 0, companies: {} as Record<string, {manpower:number;hours:number;permits:number;fleet:number;violations:number}>, departments: {} as Record<string, number>, permitTypes: {} as Record<string, number>, fleetTypes: {} as Record<string, number>, sanctions: {} as Record<string, number> }), [hseStatistics]);

  const [timeRange, setTimeRange] = useState<'7D' | '14D' | '30D'>('30D');

  const [deviceClock, setDeviceClock] = useState(() => new Date());
  const [fieldPosition, setFieldPosition] = useState<{ lat: number; lon: number; accuracy: number } | null>(null);
  const [fieldWeather, setFieldWeather] = useState<{ temperature: number; humidity: number; feelsLike: number; wind: number; rain: number; weatherCode: number; observedAt: string } | null>(null);
  const [fieldConditionStatus, setFieldConditionStatus] = useState<'idle' | 'locating' | 'loading' | 'ready' | 'error'>('idle');
  const [fieldConditionError, setFieldConditionError] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setDeviceClock(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const loadFieldConditions = () => {
    if (!('geolocation' in navigator)) {
      setFieldConditionStatus('error');
      setFieldConditionError('Browser ini tidak mendukung GPS.');
      return;
    }
    if (!window.isSecureContext) {
      setFieldConditionStatus('error');
      setFieldConditionError('GPS memerlukan koneksi HTTPS.');
      return;
    }
    setFieldConditionStatus('locating');
    setFieldConditionError('');
    navigator.geolocation.getCurrentPosition(async (position) => {
      const coords = {
        lat: position.coords.latitude,
        lon: position.coords.longitude,
        accuracy: position.coords.accuracy,
      };
      setFieldPosition(coords);
      setFieldConditionStatus('loading');
      try {
        const params = new URLSearchParams({
          latitude: String(coords.lat),
          longitude: String(coords.lon),
          current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,weather_code',
          timezone: 'auto',
        });
        const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`Layanan cuaca merespons ${response.status}`);
        const payload = await response.json();
        const current = payload?.current;
        if (!current || typeof current.temperature_2m !== 'number') throw new Error('Data cuaca saat ini belum tersedia.');
        setFieldWeather({
          temperature: current.temperature_2m,
          humidity: current.relative_humidity_2m,
          feelsLike: current.apparent_temperature,
          wind: current.wind_speed_10m,
          rain: current.precipitation,
          weatherCode: current.weather_code,
          observedAt: String(current.time || new Date().toISOString()),
        });
        setFieldConditionStatus('ready');
      } catch (error) {
        setFieldConditionStatus('error');
        setFieldConditionError(error instanceof Error ? error.message : 'Gagal mengambil data cuaca.');
      }
    }, (error) => {
      setFieldConditionStatus('error');
      const message = error.code === error.PERMISSION_DENIED
        ? 'Izin lokasi ditolak. Aktifkan izin lokasi untuk HDOS di browser.'
        : error.code === error.POSITION_UNAVAILABLE
          ? 'GPS belum mendapatkan posisi. Coba di area terbuka.'
          : 'GPS terlalu lama merespons. Silakan coba lagi.';
      setFieldConditionError(message);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 300000 });
  };

  const weatherDescription = (code: number) => {
    if (code === 0) return 'Cerah';
    if ([1, 2].includes(code)) return 'Cerah berawan';
    if (code === 3) return 'Berawan';
    if ([45, 48].includes(code)) return 'Berkabut';
    if ([51, 53, 55, 56, 57].includes(code)) return 'Gerimis';
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'Hujan';
    if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Salju';
    if ([95, 96, 99].includes(code)) return 'Badai petir';
    return 'Kondisi tidak diketahui';
  };


  // Route dashboard shortcuts to the mobile tab shell in field mode.
  // Desktop continues using the window manager.
  const openDashboardModule = (id: 'inspection' | 'hazard' | 'pica' | 'ai' | 'sync' | 'map') => {
    if (store.isMobileMode) {
      hdosEvents.emit('mobile:navigate', { tab: id });
      return;
    }
    store.openWindow(id);
  };


  // Show contractor/subcontractor comparison to CGG oversight and each contractor.
  // A contractor sees itself plus registered child subcontractors; a subkon sees only itself.
  const canSeeCompanyComparison = isOwnerAdmin || isOversight || isContractor || isSubcontractor;
  const dashboardCompanyCodes = isOwnerAdmin
    ? ['CGG', ...store.contractors.filter(company => company.status !== 'SUSPENDED').map(company => company.code.trim().toUpperCase()).filter(Boolean)]
    : isOversight
      ? store.contractors.filter(company => company.status !== 'SUSPENDED').map(company => company.code.trim().toUpperCase()).filter(Boolean)
      : tenantDashboardCodes;
  const companyDashboardRows = canSeeCompanyComparison
    ? [...new Set(dashboardCompanyCodes)].map((code) => {
        const ownedBy = (record: unknown) => {
          const item = record as Record<string, unknown>;
          return String(item.subcontractorCode || item.subkonCode || item.companyCode || item.contractorCode || item.ownerCompanyCode || '').trim().toUpperCase();
        };
        const inspections = dashboardInspections.filter((record) => ownedBy(record) === code).length;
        const hazards = dashboardHazards.filter((record) => ownedBy(record) === code).length;
        const picas = dashboardPicas.filter((record) => ownedBy(record) === code).length;
        return { code, inspections, hazards, picas, total: inspections + hazards + picas };
      })
    : [];


  // Build daily activity from actual records in the selected period; never synthesize values.
  const activeTrendData = useMemo(() => {
    const days = Number(timeRange.replace('D', ''));
    const todayLocal = new Date();
    todayLocal.setHours(0, 0, 0, 0);
    const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const buckets = new Map<string, { date: string; inspections: number; hazards: number; incidents: number; picas: number }>();
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      const date = new Date(todayLocal);
      date.setDate(todayLocal.getDate() - offset);
      const key = dateKey(date);
      buckets.set(key, { date: key.slice(5).replace('-', '/'), inspections: 0, hazards: 0, incidents: 0, picas: 0 });
    }
    const add = (records: Array<{ date?: string; createdAt?: string }>, metric: 'inspections' | 'hazards' | 'incidents' | 'picas') => {
      records.forEach(record => {
        const key = String(record.date || record.createdAt || '').slice(0, 10);
        const bucket = buckets.get(key);
        if (bucket) bucket[metric] += 1;
      });
    };
    add(dashboardInspections, 'inspections');
    add(dashboardHazards, 'hazards');
    add(store.incidents.filter(recordInDashboardScope), 'incidents');
    add(dashboardPicas, 'picas');
    return [...buckets.values()];
  }, [timeRange, dashboardInspections, dashboardHazards, dashboardPicas, store.incidents]);

  return (
    <div className={`hdos-dashboard ${store.isMobileMode ? 'space-y-3' : 'space-y-6'} w-full min-w-0 max-w-7xl mx-auto`}>

      <header className={`hdos-dashboard-header apple-glass-card rounded-2xl border border-[#00E676]/20 ${store.isMobileMode ? 'p-3.5' : 'p-5'} space-y-1 min-w-0`}><h2 className="text-lg font-bold text-white">{dashboardTitle}</h2><p className="text-xs text-neutral-400">{dashboardDescription}</p><p className="text-[10px] text-neutral-500 hidden sm:block">Cakupan data mengikuti otorisasi perusahaan pada server.</p><p className="text-[10px] text-neutral-500 hdos-dashboard-sync-meta">{cloudRefreshLabel}{cloudRefreshWarning}</p></header>

      {canSeeHSERegister && <section className="apple-glass-card rounded-2xl border border-emerald-400/20 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-white">Ringkasan Data Operasional & Statistik HSE</h3><p className="text-[10px] text-neutral-400">{isOwnerAdmin ? 'Konsolidasi CGG, seluruh kontraktor, dan subkontraktor.' : 'Data perusahaan Anda sesuai kewenangan Admin Perusahaan.'}</p></div><span className="text-[10px] text-neutral-400">{hseStatisticsLoading ? 'Memuat...' : hseStatistics.length + ' laporan'}</span></div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
          {[['Manpower',hseSummary.manpower],['Jam kerja',hseSummary.hours.toLocaleString('id-ID')],['Permit/SIMPER',hseSummary.permits],['Unit',hseSummary.fleet],['Pelanggaran',hseSummary.violations]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-white/10 bg-white/[.04] p-3"><div className="text-[10px] text-neutral-400">{label}</div><div className="mt-1 text-xl font-bold text-white tabular-nums">{value}</div></div>)}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <div className="rounded-xl border border-white/10 bg-white/[.025] p-3"><h4 className="text-xs font-semibold text-neutral-200 mb-2">Komposisi Manpower per Departemen</h4>{Object.keys(hseSummary.departments).length ? <ResponsiveContainer width="100%" height={250}><PieChart><Pie data={Object.entries(hseSummary.departments).map(([name,value])=>({name,value}))} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={82} label={({name,percent})=>String(name)+' '+(Number(percent)*100).toFixed(0)+'%'}><Cell fill="#34d399"/><Cell fill="#60a5fa"/><Cell fill="#fbbf24"/><Cell fill="#c084fc"/><Cell fill="#fb7185"/><Cell fill="#22d3ee"/></Pie><Tooltip/><Legend/></PieChart></ResponsiveContainer> : <p className="text-xs text-neutral-500 py-8 text-center">Belum ada data manpower per departemen.</p>}</div>
          <div className="rounded-xl border border-white/10 bg-white/[.025] p-3"><h4 className="text-xs font-semibold text-neutral-200 mb-2">Komposisi Register Operasional</h4>{hseSummary.permits+hseSummary.fleet+hseSummary.violations>0 ? <ResponsiveContainer width="100%" height={250}><PieChart><Pie data={[{name:'Mine Permit',value:hseSummary.permitTypes['Mine Permit']||0},{name:'SIMPER',value:hseSummary.permitTypes.SIMPER||0},{name:'LV',value:hseSummary.fleetTypes.LV||0},{name:'DT',value:hseSummary.fleetTypes.DT||0},{name:'Alat Berat',value:hseSummary.fleetTypes['Alat Berat']||0},{name:'Pelanggaran',value:hseSummary.violations}].filter(x=>x.value>0)} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={82} label={({name,value})=>String(name)+': '+String(value)}/><Tooltip/><Legend/></PieChart></ResponsiveContainer> : <p className="text-xs text-neutral-500 py-8 text-center">Belum ada data register operasional.</p>}</div>
          <div className="rounded-xl border border-white/10 bg-white/[.025] p-3 xl:col-span-2"><h4 className="text-xs font-semibold text-neutral-200 mb-2">Jumlah Karyawan per Departemen</h4>{Object.keys(hseSummary.departments).length ? <ResponsiveContainer width="100%" height={220}><BarChart data={Object.entries(hseSummary.departments).map(([department,total])=>({department,total}))}><CartesianGrid strokeDasharray="3 3" stroke="#ffffff18"/><XAxis dataKey="department" tick={{fill:'#cbd5e1',fontSize:11}}/><YAxis allowDecimals={false} tick={{fill:'#cbd5e1',fontSize:11}}/><Tooltip/><Bar dataKey="total" name="Karyawan" fill="#34d399" radius={[6,6,0,0]}/></BarChart></ResponsiveContainer> : <p className="text-xs text-neutral-500">Belum ada data.</p>}</div>
        </div>
        {isOwnerAdmin && Object.keys(hseSummary.companies).length > 0 && <div className="overflow-x-auto rounded-xl border border-white/10"><table className="w-full min-w-[620px] text-xs text-left"><thead className="bg-white/[.05] text-neutral-300"><tr><th className="p-2.5">Perusahaan</th><th className="p-2.5">Manpower</th><th className="p-2.5">Jam kerja</th><th className="p-2.5">Permit</th><th className="p-2.5">Unit</th><th className="p-2.5">Pelanggaran</th></tr></thead><tbody>{(Object.entries(hseSummary.companies) as Array<[string, {manpower:number;hours:number;permits:number;fleet:number;violations:number}]>).sort(([a],[b])=>a.localeCompare(b)).map(([code,stats])=><tr key={code} className="border-t border-white/10"><td className="p-2.5 font-semibold">{code}</td><td className="p-2.5">{stats.manpower}</td><td className="p-2.5">{stats.hours.toLocaleString('id-ID')}</td><td className="p-2.5">{stats.permits}</td><td className="p-2.5">{stats.fleet}</td><td className="p-2.5">{stats.violations}</td></tr>)}</tbody></table></div>}
        {hseStatistics.length === 0 && !hseStatisticsLoading && <p className="text-xs text-neutral-400">Belum ada laporan statistik HSE yang tersimpan.</p>}
      </section>}

      {/* Executive KPI Grid */}
      <div className={`hdos-dashboard-kpi-grid grid ${store.isMobileMode ? 'grid-cols-2 gap-2.5' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'} min-w-0`}>
        {/* KPI 1: Safe Man Hours */}
        <div className={`hdos-dashboard-kpi apple-glass-card ${store.isMobileMode ? 'p-3' : 'p-4'} rounded-2xl relative overflow-hidden group min-w-0`}>
          <div className="flex items-center justify-between text-neutral-400 text-xs mb-2">
            <span className="font-medium">Jam Kerja Selamat (LTI-Free)</span>
            <ShieldCheck className="w-4 h-4 text-[#00E676]" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-mono tabular-nums">
            {isOwnerAdmin && store.safeHours > 0 ? store.safeHours.toLocaleString('id-ID') : '—'}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-neutral-400">
            <span className={`w-2 h-2 rounded-full ${isOwnerAdmin && store.safeHours > 0 ? "bg-[#00E676]" : "bg-neutral-500"}`} />
            <span>{isOwnerAdmin && store.safeHours > 0 ? 'Data jam kerja konsolidasi' : 'Menunggu data jam kerja per perusahaan'}</span>
          </div>
        </div>

        {/* KPI 2: Active Inspections */}
        <div className={`hdos-dashboard-kpi apple-glass-card ${store.isMobileMode ? 'p-3' : 'p-4'} rounded-2xl relative overflow-hidden min-w-0`}>
          <div className="flex items-center justify-between text-neutral-400 text-xs mb-2">
            <span className="font-medium">Inspeksi Lapangan Selesai</span>
            <ClipboardList className="w-4 h-4 text-[#42A5F5]" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-mono tabular-nums">
            {totalInspections}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-neutral-400">
            <span>Tingkat Kepatuhan: <strong className="text-white font-mono">{complianceScore === null ? '—' : `${complianceScore.toFixed(1)}%`}</strong></span>
            <button
              onClick={() => openDashboardModule('inspection')}
              className="text-[#42A5F5] hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              Detail <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* KPI 3: Open Hazards */}
        <div className={`hdos-dashboard-kpi apple-glass-card ${store.isMobileMode ? 'p-3' : 'p-4'} rounded-2xl relative overflow-hidden min-w-0`}>
          <div className="flex items-center justify-between text-neutral-400 text-xs mb-2">
            <span className="font-medium">Hazard Aktif (Belum Tutup)</span>
            <AlertTriangle className="w-4 h-4 text-[#FF5252]" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-mono tabular-nums flex items-baseline gap-2">
            <span>{openHazards}</span>
            {criticalHazards > 0 && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-500/20 text-red-400 border border-red-500/30">
                {criticalHazards} Kritis
              </span>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-neutral-400">
            <span>Unsafe Condition / Action</span>
            <button
              onClick={() => openDashboardModule('hazard')}
              className="text-[#FF5252] hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              Tinjau <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* KPI 4: Active PICA */}
        <div className={`hdos-dashboard-kpi apple-glass-card ${store.isMobileMode ? 'p-3' : 'p-4'} rounded-2xl relative overflow-hidden min-w-0`}>
          <div className="flex items-center justify-between text-neutral-400 text-xs mb-2">
            <span className="font-medium">Tindakan Koreksi (PICA)</span>
            <CheckCircle2 className="w-4 h-4 text-[#FFC107]" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-mono tabular-nums flex items-baseline gap-2">
            <span>{dashboardPicas.length}</span>
            <span className="text-xs text-neutral-300 font-normal">total</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-neutral-400">
            <span>{activePicas} aktif · {dashboardPicas.length - activePicas} Closed</span>
            <span className="text-neutral-200">Inspeksi: {inspectionPicas} · Hazard: {hazardPicas}</span>
            <span>Overdue: <strong className={overduePicas > 0 ? 'text-red-400' : 'text-emerald-400'}>{overduePicas}</strong></span>
            <button
              onClick={() => openDashboardModule('pica')}
              className="text-[#FFC107] hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              Lacak <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {canSeeCompanyComparison && (
        <section className={`apple-glass-card ${store.isMobileMode ? 'p-3.5 space-y-3' : 'p-5 space-y-4'} rounded-2xl border border-white/10 min-w-0`}>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">Rekapitulasi Data HSE per Perusahaan</h3>
              <p className="text-[11px] text-neutral-400">{isOwnerAdmin ? 'Konsolidasi perusahaan pada master pusat.' : isOversight ? 'Perbandingan kontraktor dan subkontraktor aktif dalam cakupan pengawasan CGG.' : isContractor ? 'Perbandingan aktivitas perusahaan Anda dengan subkontraktor yang terdaftar di bawahnya.' : 'Ringkasan aktivitas perusahaan subkontraktor Anda.'}</p>
            </div>
            <span className="text-[10px] text-emerald-300 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-2 py-1">{isOwnerAdmin ? 'Admin CGG' : isOversight ? 'Cakupan Pengawasan' : isContractor ? 'Contractor + Subkon' : 'Subkon'}</span>
          </div>
          {companyDashboardRows.length > 0 ? <div className={`w-full ${store.isMobileMode ? 'h-[260px]' : 'h-[340px] sm:h-[380px]'}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={companyDashboardRows}
                layout="vertical"
                margin={{ top: 8, right: 20, left: 8, bottom: 8 }}
                barCategoryGap="24%"
              >
                <CartesianGrid horizontal={false} stroke="rgba(104,83,65,0.22)" />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  stroke="#76695d"
                  tick={{ fill: '#51463d', fontSize: 12, fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="code"
                  width={52}
                  stroke="#76695d"
                  tick={{ fill: '#302d2a', fontSize: 12, fontWeight: 700 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(165,31,43,0.08)' }}
                  contentStyle={{ background: '#fffaf2', border: '1px solid rgba(104,83,65,0.38)', borderRadius: 12, color: '#302d2a', fontSize: 12, boxShadow: '0 8px 24px rgba(76,57,43,0.20)', padding: '10px 12px' }}
                  labelStyle={{ color: '#241a16', fontWeight: 800, marginBottom: 6 }}
                  itemStyle={{ color: '#302d2a', fontWeight: 700, paddingTop: 3 }}
                  wrapperStyle={{ zIndex: 50, outline: 'none' }}
                  formatter={(value, name) => [Number(value ?? 0).toLocaleString('id-ID'), String(name)]}
                  labelFormatter={(label) => `Perusahaan: ${label}`}
                />
                <Legend wrapperStyle={{ fontSize: 12, color: '#51463d', paddingTop: 8 }} formatter={(value) => <span style={{ color: '#51463d', fontWeight: 600 }}>{value}</span>} />
                <Bar dataKey="inspections" name="Inspeksi" fill="#42A5F5" radius={[0, 4, 4, 0]} maxBarSize={16} />
                <Bar dataKey="hazards" name="Hazard" fill="#FF6B6B" radius={[0, 4, 4, 0]} maxBarSize={16} />
                <Bar dataKey="picas" name="PICA" fill="#FFC107" radius={[0, 4, 4, 0]} maxBarSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div> : <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.035] px-4 py-8 text-center space-y-2"><p className="text-sm font-semibold text-white">Grafik siap — menunggu master perusahaan</p><p className="text-xs text-neutral-400">Akun memiliki akses ke panel ini, tetapi daftar perusahaan yang dapat dibandingkan belum tersedia pada perangkat. Perbarui data cloud/master perusahaan untuk memuat daftar kontraktor dan subkontraktor.</p><p className="text-[10px] text-neutral-500">Kode perusahaan akun: {companyCode || 'Belum terpasang'}</p></div>}
          <p className="text-[10px] text-neutral-500">Grafik menampilkan jumlah inspeksi, temuan bahaya, dan PICA berdasarkan data aktual yang tersedia. Perusahaan tanpa data tetap ditampilkan dengan nilai nol.</p>
        </section>
      )}

      {/* Performance Trends Card (Recharts + Custom macOS Glass Tooltips) */}
      <div className={`apple-glass-card ${store.isMobileMode ? 'p-3.5 space-y-3 rounded-2xl' : 'p-4 sm:p-6 space-y-4 rounded-[24px]'} border border-white/10 shadow-2xl relative overflow-hidden min-w-0`}>
        {/* Header with Title, Period Telemetry & Segmented Controls */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center">
                <TrendingUp className="w-3.5 h-3.5 text-[#00E676]" />
              </span>
              <h3 className="text-sm sm:text-base font-bold text-white tracking-wide">
                Performance Trends
              </h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-neutral-300">
                Data Historis
              </span>
            </div>
            <p className="text-xs text-neutral-400">
              Tren hanya akan tersedia setelah data aktual dan historis tercatat.
            </p>
          </div>

          {/* Timeframe Segmented Control & Live Badges */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full md:w-auto justify-between md:justify-end">
            {/* Range Toggle Buttons */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-black/40 border border-white/10 text-xs">
              <button
                type="button"
                onClick={() => setTimeRange('7D')}
                className={`px-2.5 py-1 rounded-lg transition-all font-medium cursor-pointer ${
                  timeRange === '7D'
                    ? 'bg-white/20 text-white font-bold shadow-sm'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                7 Hari
              </button>
              <button
                type="button"
                onClick={() => setTimeRange('14D')}
                className={`px-2.5 py-1 rounded-lg transition-all font-medium cursor-pointer ${
                  timeRange === '14D'
                    ? 'bg-white/20 text-white font-bold shadow-sm'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                14 Hari
              </button>
              <button
                type="button"
                onClick={() => setTimeRange('30D')}
                className={`px-2.5 py-1 rounded-lg transition-all font-medium cursor-pointer ${
                  timeRange === '30D'
                    ? 'bg-white/20 text-white font-bold shadow-sm'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                30 Hari
              </button>
            </div>

            {/* Metric Pills */}
            <div className="flex items-center gap-2 text-xs font-mono">
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-red-500/10 border border-red-500/25">
                <span className="w-2 h-2 rounded-full bg-[#FF5252] shadow-[0_0_6px_#FF5252]" />
                <span className="text-neutral-300 hidden sm:inline">Hazards:</span>
                <strong className="text-red-400 tabular-nums">{openHazards} Open</strong>
              </div>
            </div>
          </div>
        </div>

        {/* Recharts Responsive Canvas */}
        <div className={`w-full ${store.isMobileMode ? 'h-[230px]' : 'h-64 sm:h-76 md:h-80'} pt-1 -ml-2 sm:ml-0`}>
          {activeTrendData.every((item) => item.inspections + item.hazards + item.incidents + item.picas === 0) ? <div className="flex h-full items-center justify-center text-xs text-neutral-500">Belum ada data aktual pada periode ini.</div> : <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={activeTrendData}
              margin={{ top: 12, right: 12, left: -10, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(104,83,65,0.22)" vertical={false} />
              <XAxis
                dataKey="date"
                stroke="rgba(255,255,255,0.35)"
                tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 10, fontFamily: 'monospace' }}
                tickLine={false}
                axisLine={{ stroke: 'rgba(255,255,255,0.12)' }}
                interval={timeRange === '7D' ? 0 : timeRange === '14D' ? 1 : 4}
              />
              <YAxis
                allowDecimals={false}
                stroke="#76695d"
                tick={{ fill: '#51463d', fontSize: 11, fontWeight: 600 }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{ background: '#171717', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 12, color: '#fff', fontSize: 11 }}
                labelStyle={{ color: '#fff', fontWeight: 700 }}
              />
              <Legend wrapperStyle={{ fontSize: 11, color: '#51463d', paddingTop: 8 }} formatter={(value) => <span style={{ color: '#51463d', fontWeight: 600 }}>{value}</span>} />
              <Bar dataKey="inspections" name="Inspeksi" fill="#42A5F5" radius={[3, 3, 0, 0]} />
              <Bar dataKey="hazards" name="Hazard" fill="#FF5252" radius={[3, 3, 0, 0]} />
              <Bar dataKey="incidents" name="Insiden" fill="#F59E0B" radius={[3, 3, 0, 0]} />
              <Bar dataKey="picas" name="PICA" fill="#A78BFA" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>}
        </div>
      </div>

      {/* Operations Overview & Realtime Live Feed */}
      <div className={`grid ${store.isMobileMode ? 'grid-cols-1 gap-4' : 'grid-cols-1 lg:grid-cols-3 gap-6'} min-w-0`}>
        {/* Left 2 Cols: Mining Zones & Operations Status */}
        <div className={`${store.isMobileMode ? 'space-y-4' : 'lg:col-span-2 space-y-6'} min-w-0`}>
          {/* Mining Site Zones Telemetry */}
          <div className={`apple-glass-card ${store.isMobileMode ? 'p-3.5' : 'p-5'} rounded-2xl min-w-0`}>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#00E676]" />
                <h3 className="font-semibold text-sm text-white">Status Zona Operasi Pertambangan CGG</h3>
              </div>
              <button
                onClick={() => openDashboardModule('map')}
                className="text-xs text-[#00E676] hover:underline flex items-center gap-1 cursor-pointer font-medium"
              >
                Buka Peta GIS Lengkap <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className={`grid ${store.isMobileMode ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'} gap-3`}>
              {(isOwnerAdmin || isOversight ? store.locations : []).map((loc) => (
                <div
                  key={loc.id}
                  onClick={() => openDashboardModule('map')}
                  className="p-3 rounded-xl bg-white/5 border border-white/10 hover:border-white/20 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            loc.safetyStatus === 'SAFE'
                              ? 'bg-emerald-400'
                              : loc.safetyStatus === 'WARNING'
                              ? 'bg-amber-400'
                              : 'bg-red-400 animate-ping'
                          }`}
                        />
                        {loc.name}
                      </div>
                      <div className="text-[10px] text-neutral-400 font-mono mt-0.5">{loc.utm}</div>
                    </div>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                        loc.activeHazards > 0
                          ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                          : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {loc.activeHazards} Bahaya
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-300 mt-2 line-clamp-1">{loc.description}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Action Matrix */}
          <div className={`hdos-dashboard-quick-actions apple-glass-card p-5 rounded-2xl ${store.isMobileMode ? 'hidden' : ''}`}>
            <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#42A5F5]" />
              Aksi Cepat Operasional HSE Lapangan
            </h3>
            <div className={`grid ${store.isMobileMode ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'} gap-2.5`}>
              <button
                onClick={() => openDashboardModule('inspection')}
                className="p-3 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-200 text-left transition-all cursor-pointer group"
              >
                <Plus className="w-4 h-4 text-blue-400 mb-1 group-hover:scale-110 transition-transform" />
                <div className="text-xs font-semibold text-white">Input Inspeksi</div>
                <div className="text-[10px] text-blue-300">Form digital APAR, P2H</div>
              </button>

              <button
                onClick={() => openDashboardModule('hazard')}
                className="p-3 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-200 text-left transition-all cursor-pointer group"
              >
                <AlertTriangle className="w-4 h-4 text-red-400 mb-1 group-hover:scale-110 transition-transform" />
                <div className="text-xs font-semibold text-white">Lapor Hazard</div>
                <div className="text-[10px] text-red-300">5x5 Risk Matrix & Foto</div>
              </button>

              <button
                onClick={() => openDashboardModule('ai')}
                className="p-3 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-200 text-left transition-all cursor-pointer group"
              >
                <Flame className="w-4 h-4 text-purple-400 mb-1 group-hover:scale-110 transition-transform" />
                <div className="text-xs font-semibold text-white">AI Hazard Scan</div>
                <div className="text-[10px] text-purple-300">Deteksi APD & Wheel Chock</div>
              </button>

              <button
                onClick={() => openDashboardModule('sync')}
                className="p-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-left transition-all cursor-pointer group"
              >
                <CloudLightning className="w-4 h-4 text-emerald-400 mb-1 group-hover:scale-110 transition-transform" />
                <div className="text-xs font-semibold text-white">Cloud Sync</div>
                <div className="text-[10px] text-emerald-300">Google Sheets Sync</div>
              </button>
            </div>
          </div>
        </div>

        {/* Right 1 Col: Weather & Live Feed Widgets */}
        <div className={`${store.isMobileMode ? 'space-y-4' : 'space-y-6'} min-w-0`}>
          {/* Live device time, GPS and weather from current coordinates */}
          <section className={`hdos-field-conditions apple-glass-card ${store.isMobileMode ? 'p-3.5' : 'p-5'} rounded-2xl`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Clock className="w-4 h-4 text-emerald-300" />
                  Kondisi Lapangan
                </div>
                <div className="mt-1 text-2xl font-semibold tracking-tight text-white tabular-nums">
                  {deviceClock.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </div>
                <div className="text-[11px] text-neutral-400">
                  {deviceClock.toLocaleDateString('id-ID', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}
                </div>
              </div>
              <div className="hdos-live-indicator"><span /> Waktu perangkat</div>
            </div>

            <div className="hdos-location-strip">
              <div className="min-w-0 flex items-center gap-2">
                <LocateFixed className="w-4 h-4 text-emerald-300 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white">Lokasi GPS</div>
                  <div className="text-[10px] text-neutral-400 truncate">
                    {fieldPosition ? `${fieldPosition.lat.toFixed(5)}, ${fieldPosition.lon.toFixed(5)} · akurasi ±${Math.round(fieldPosition.accuracy)} m` : 'Belum diambil dari perangkat'}
                  </div>
                </div>
              </div>
              <button type="button" onClick={loadFieldConditions} disabled={fieldConditionStatus === 'locating' || fieldConditionStatus === 'loading'} className="hdos-location-button">
                <RefreshCw className={`w-3.5 h-3.5 ${fieldConditionStatus === 'locating' || fieldConditionStatus === 'loading' ? 'animate-spin' : ''}`} />
                {fieldConditionStatus === 'locating' ? 'Mencari GPS' : fieldConditionStatus === 'loading' ? 'Memuat' : 'Ambil lokasi'}
              </button>
            </div>

            {fieldConditionStatus === 'error' && (
              <p role="status" className="mt-2 text-[10px] leading-relaxed text-amber-300">{fieldConditionError}</p>
            )}

            <div className="hdos-weather-grid mt-3">
              <div className="hdos-weather-main">
                <div className="flex items-center gap-2 text-[11px] text-neutral-300">
                  <ThermometerSun className="w-4 h-4 text-amber-300" />
                  Cuaca saat ini
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <strong className="text-3xl font-semibold tracking-tight tabular-nums">{fieldWeather ? `${Math.round(fieldWeather.temperature)}°` : '—'}</strong>
                  <span className="text-xs text-neutral-300">{fieldWeather ? weatherDescription(fieldWeather.weatherCode) : 'Menunggu GPS'}</span>
                </div>
                <div className="mt-1 text-[10px] text-neutral-400">
                  {fieldWeather ? `Terasa ${Math.round(fieldWeather.feelsLike)}°C · diperbarui ${new Date(fieldWeather.observedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` : 'Tekan Ambil lokasi untuk memuat cuaca di titik Anda.'}
                </div>
              </div>
              <div className="hdos-weather-metrics">
                <div><Droplets className="w-3.5 h-3.5 text-sky-300" /><span>Kelembapan</span><strong>{fieldWeather ? `${Math.round(fieldWeather.humidity)}%` : '—'}</strong></div>
                <div><Wind className="w-3.5 h-3.5 text-teal-300" /><span>Angin</span><strong>{fieldWeather ? `${Math.round(fieldWeather.wind)} km/j` : '—'}</strong></div>
                <div><CloudLightning className="w-3.5 h-3.5 text-indigo-300" /><span>Hujan</span><strong>{fieldWeather ? `${fieldWeather.rain} mm` : '—'}</strong></div>
              </div>
            </div>
            <div className="mt-3 flex items-start justify-between gap-3 border-t border-white/10 pt-2.5">
              <p className="text-[10px] leading-relaxed text-neutral-400">
                Cuaca memakai koordinat GPS dan layanan Open-Meteo. WBGT tetap harus diukur dengan alat WBGT di lapangan; suhu udara bukan pengganti pengukuran WBGT.
              </p>
              {store.weather.wbgt != null && <span className="shrink-0 text-[10px] text-amber-300">WBGT alat: {store.weather.wbgt}</span>}
            </div>
          </section>

          {/* Section 9: Live Feed Widget */}
          <div className="apple-glass-card p-5 rounded-2xl">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-white/10">
              <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#00E676]" />
                Live Operational Feed
              </span>
              <span className="text-[10px] text-neutral-400 font-mono">Real-time</span>
            </div>

            <div className="space-y-3">
              {(isOwnerAdmin ? store.liveFeed : []).map((feed) => (
                <div key={feed.id} className="flex items-start gap-2.5 text-xs">
                  <span className="font-mono text-[11px] text-neutral-400 tabular-nums shrink-0 pt-0.5">
                    {feed.time}
                  </span>
                  <div>
                    <span
                      className={`inline-block text-[10px] font-semibold px-1.5 py-0.2 rounded mr-1.5 ${
                        feed.category === 'PICA'
                          ? 'bg-amber-500/20 text-amber-300'
                          : feed.category === 'Hazard'
                          ? 'bg-red-500/20 text-red-300'
                          : feed.category === 'Inspection'
                          ? 'bg-blue-500/20 text-blue-300'
                          : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {feed.category}
                    </span>
                    <span className="text-neutral-200 leading-snug">{feed.text}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
