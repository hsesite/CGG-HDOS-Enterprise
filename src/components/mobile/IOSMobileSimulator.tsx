import React, { Suspense, useEffect, useState } from 'react';
import cggLogo from '../../../logo-cgg.png.jpeg';
import {
  LayoutDashboard,
  ClipboardCheck,
  MapPin,
  FolderGit2,
  MoreHorizontal,
  Wifi,
  WifiOff,
  Battery,
  Signal,
  AlertTriangle,
  Plus,
  ShieldCheck,
  CheckSquare,
  Flame,
  Sun,
  ShieldAlert,
  HardHat,
  Activity,
  RefreshCw,
  Settings,
  LogOut,
  Monitor,
} from 'lucide-react';
import { useHDOSStore } from '../../core/store';
import { getCurrentUser } from '../../core/auth-utils';
import { canAccessModule, type HDOSModule } from '../../core/access-policy';
import { hdosSync } from '../../core/sync';
import { hdosEvents } from '../../core/events';
import { ModuleFrame } from '../layout/ModuleFrame';
import { hseApi } from '../../core/api';
import {
  DashboardModule,
  InspectionModule,
  HazardModule,
  PICAModule,
  MapModule,
  RepositoryModule,
  AIModule,
  IncidentModule,
  ContractorModule,
  HSEStatisticsModule,
  SyncModule,
  SettingsModule,
  RoleVerificationPanel,
} from '../modules/lazyModules';

interface IOSMobileSimulatorProps {
  onLogout: () => void;
}

export const IOSMobileSimulator: React.FC<IOSMobileSimulatorProps> = ({ onLogout }) => {
  const store = useHDOSStore();
  const [activeTab, setActiveTab] = useState<'dashboard' | 'inspection' | 'map' | 'repository' | 'pica' | 'hazard' | 'ai' | 'incident' | 'contractor' | 'hse-statistics' | 'sync' | 'settings'>('dashboard');
  const [islandExpanded, setIslandExpanded] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [online, setOnline] = useState(hdosSync.getIsOnline());
  const [queueCount, setQueueCount] = useState(hdosSync.getQueue().length);
  const currentUser = getCurrentUser();
  const roleKey = (currentUser?.roles || []).join('|');

  // Every primary navigation action must close the More menu in the same
  // event, rather than relying on a later effect or a second tap.
  const navigateToTab = (tab: typeof activeTab) => {
    // Navigation inside the phone workspace must never switch the global
    // display mode. Persist the mobile choice before changing the active tab.
    window.localStorage.setItem('hdos_display_mode', 'mobile');
    if (!store.isMobileMode) store.setMobileMode(true);
    setMoreOpen(false);
    setActiveTab(tab);
  };

  // Keep the mobile status surface live when sync runs in the background.
  useEffect(() => {
    const updateQueue = (items?: unknown) => {
      setQueueCount(Array.isArray(items) ? items.length : hdosSync.getQueue().length);
    };
    const updateConnection = (state?: { online?: boolean }) => {
      setOnline(typeof state?.online === 'boolean' ? state.online : hdosSync.getIsOnline());
    };
    updateQueue();
    updateConnection();
    const offQueue = hdosEvents.on('sync:queue_updated', updateQueue);
    const offConnection = hdosEvents.on('sync:offline_status_changed', updateConnection);
    return () => { offQueue(); offConnection(); };
  }, []);


  // Dashboard KPI shortcuts and quick actions use the same tab navigation
  // as the mobile bottom bar instead of opening hidden desktop windows.
  useEffect(() => {
    const unsubscribe = hdosEvents.on<{ tab?: HDOSModule }>('mobile:navigate', (payload) => {
      const tab = payload?.tab;
      if (!tab || !canAccessModule(getCurrentUser(), tab)) return;
      // Route every in-app module shortcut through the same mobile-preserving
      // navigation path. Dashboard cards and repository/PICA shortcuts must
      // not bypass the selected phone workspace.
      navigateToTab(tab as typeof activeTab);
    });
    return unsubscribe;
  }, []);

  // Match desktop authorization and reset stale mobile tabs after role changes.
  useEffect(() => {
    if (!canAccessModule(currentUser, activeTab)) {
      setActiveTab('dashboard');
      setMoreOpen(false);
    }
  }, [currentUser?.id, currentUser?.roleVerified, roleKey, activeTab]);

  return (
    <div className="hdos-iphone-stage fixed inset-0 z-[60] flex items-center justify-center overflow-hidden">
      {/* Device Frame */}
      <div className="hdos-iphone-shell hdos-field-theme relative flex h-[100dvh] w-full min-h-0 max-w-none flex-col overflow-hidden">
        {/* iOS Status Bar */}
        <div className="hdos-iphone-status relative min-h-14 shrink-0 pt-[max(env(safe-area-inset-top),0.65rem)] px-6 flex items-center justify-between text-white text-xs font-semibold select-none z-30">
          <span className="font-semibold text-[11px] tracking-wide">CGG HDOS</span>

          {/* Dynamic Island (Blueprint §8) */}
          <button
            type="button"
            aria-expanded={islandExpanded}
            aria-label={islandExpanded ? 'Tutup status koneksi dan sinkronisasi' : 'Lihat status koneksi dan sinkronisasi'}
            onClick={() => setIslandExpanded(!islandExpanded)}
            className={`hdos-dynamic-island transition-all duration-300 rounded-full bg-black border border-white/15 flex items-center justify-between px-3 cursor-pointer shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
              islandExpanded ? 'w-64 h-18 -mt-1 py-2' : 'w-28 h-7 -mt-1'
            }`}
          >
            {islandExpanded ? (
              <div className="w-full flex items-center justify-between text-[11px] text-white">
                <div className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${online ? 'bg-[#00E676] animate-pulse' : 'bg-amber-400'}`} />
                  <div>
                    <div className="font-bold">GPS belum terhubung</div>
                    <div className="text-[9px] text-neutral-400 font-mono">Lokasi demo tidak digunakan sebagai telemetry</div>
                  </div>
                </div>
                <div className="text-right font-mono text-[10px] text-neutral-300">
                  <div>{!online ? 'Offline Mode' : hseApi.baseUrl && hseApi.isAuthenticated ? 'Cloud Sync' : 'Online lokal'}</div>
                  <div className="text-amber-400">{queueCount} in queue</div>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1">
                  <span className={`w-2 h-2 rounded-full ${online ? 'bg-[#00E676]' : 'bg-amber-400'}`} />
                  <span className="text-[10px] font-mono text-neutral-300">HDOS</span>
                </div>
                <div className="flex items-center gap-1 text-[10px] text-neutral-400 font-mono">
                  {online ? (
                    <span className={hseApi.baseUrl && hseApi.isAuthenticated ? 'text-emerald-400' : 'text-amber-400'}>{hseApi.baseUrl && hseApi.isAuthenticated ? 'Sync' : 'Local'}</span>
                  ) : (
                    <span className="text-amber-400 font-bold">{queueCount}Q</span>
                  )}
                </div>
              </>
            )}
          </button>

          <div className="flex items-center gap-1.5 text-neutral-300">
            <Signal className="w-3.5 h-3.5" />
            {online ? <Wifi className="w-3.5 h-3.5 text-emerald-400" /> : <WifiOff className="w-3.5 h-3.5 text-amber-400" />}
            <Battery className="w-4 h-4" />
          </div>
        </div>

        {/* Scrollable Mobile Viewport */}
        <div className="hdos-iphone-viewport flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 sm:px-5 pt-3 pb-28 space-y-4 overscroll-contain">
          {/* Quick Switch Header */}
          <div className="flex items-center justify-between pb-3 border-b border-white/10 text-xs">
            <div className="flex items-center gap-2">
              <img src={cggLogo} alt="Logo CGG" className="h-5 w-5 rounded bg-transparent object-cover" />
              <span className="font-bold text-[#A51F2B]">HDOS Mobile</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-neutral-500">Mode Lapangan</span>
              <button type="button" onClick={() => { window.localStorage.setItem('hdos_display_mode', 'desktop'); store.setMobileMode(false); }} aria-label="Kembali ke tampilan Desktop" title="Kembali ke tampilan Desktop" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#B3262D]/25 bg-[#B3262D]/10 px-2.5 text-[11px] font-semibold text-[#A51F2B] hover:bg-[#B3262D]/15 active:bg-[#B3262D]/20">
                <Monitor className="h-4 w-4" /><span>Desktop</span>
              </button>
              <button type="button" onClick={onLogout} aria-label="Keluar dari akun" title="Keluar dari akun" className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-neutral-300 hover:bg-red-500/15 hover:text-red-300 active:bg-red-500/20"><LogOut className="h-4 w-4" /></button>
            </div>
          </div>

          {/* Dynamic Module Content inside Mobile */}
          <div key={activeTab} className="hdos-mobile-content min-w-0 w-full relative" data-active-module={activeTab}>
          <Suspense fallback={<div className="flex min-h-40 flex-col items-center justify-center gap-3 text-sm text-neutral-400" role="status" aria-live="polite"><img src={cggLogo} alt="Logo CGG" className="h-12 w-12 rounded-xl bg-transparent object-cover" /><span>Memuat modul operasional...</span></div>}>
          {activeTab === 'dashboard' && canAccessModule(currentUser, 'dashboard') && <ModuleFrame module="dashboard"><DashboardModule /></ModuleFrame>}
          {activeTab === 'inspection' && canAccessModule(currentUser, 'inspection') && <ModuleFrame module="inspection"><InspectionModule /></ModuleFrame>}
          {activeTab === 'map' && canAccessModule(currentUser, 'map') && <ModuleFrame module="map"><MapModule /></ModuleFrame>}
          {activeTab === 'repository' && canAccessModule(currentUser, 'repository') && <ModuleFrame module="repository"><RepositoryModule /></ModuleFrame>}
          {activeTab === 'pica' && canAccessModule(currentUser, 'pica') && <ModuleFrame module="pica"><PICAModule /></ModuleFrame>}
          {activeTab === 'hazard' && canAccessModule(currentUser, 'hazard') && <ModuleFrame module="hazard"><HazardModule /></ModuleFrame>}
          {activeTab === 'ai' && canAccessModule(currentUser, 'ai') && <ModuleFrame module="ai"><AIModule /></ModuleFrame>}
          {activeTab === 'incident' && canAccessModule(currentUser, 'incident') && <ModuleFrame module="incident"><IncidentModule /></ModuleFrame>}
          {activeTab === 'contractor' && canAccessModule(currentUser, 'contractor') && <ModuleFrame module="contractor"><ContractorModule /></ModuleFrame>}
          {activeTab === 'hse-statistics' && canAccessModule(currentUser, 'hse-statistics') && <ModuleFrame module="hse-statistics"><HSEStatisticsModule /></ModuleFrame>}
          {activeTab === 'sync' && canAccessModule(currentUser, 'sync') && <ModuleFrame module="sync"><SyncModule /></ModuleFrame>}
          {activeTab === 'settings' && canAccessModule(currentUser, 'settings') && <ModuleFrame module="settings"><SettingsModule /><RoleVerificationPanel /></ModuleFrame>}
          </Suspense>
          </div>
        </div>

        {/* Mobile quick access for secondary operational modules */}
        {moreOpen && (
          <div className="hdos-field-more-menu absolute bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-3 z-40 w-56 rounded-2xl border border-white/10 bg-[#17171b]/95 p-2 shadow-2xl backdrop-blur-xl">
            {([
              ['incident', 'Investigasi Insiden', ShieldAlert],
              ['repository', 'Repository Dokumen', FolderGit2],
              ['contractor', 'Manajemen Kontraktor', HardHat],
              ['hse-statistics', 'Statistik HSE', Activity],
              ['ai', 'Asisten HSE', Flame],
              ['sync', 'Sinkronisasi Data', RefreshCw],
              ['settings', 'Pengaturan', Settings],
            ] as const).filter(([tab]) => canAccessModule(currentUser, tab)).map(([tab, label, Icon]) => (
              <button key={tab} type="button" onClick={() => { navigateToTab(tab); }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-neutral-200 hover:bg-white/10 active:bg-white/15">
                <Icon className="h-4 w-4 text-[#00E676]" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Mobile bottom navigation */}
        <div className="hdos-iphone-tabbar absolute bottom-0 left-0 right-0 min-h-[4.7rem] pb-[max(env(safe-area-inset-bottom),0.45rem)] bg-[#111319]/95 backdrop-blur-2xl border-t border-white/10 flex items-center justify-around gap-0.5 px-1 text-neutral-400 z-30 select-none">
          {canAccessModule(currentUser, 'dashboard') && <button
            onClick={() => navigateToTab('dashboard')}
            aria-current={activeTab === 'dashboard' ? 'page' : undefined}
            aria-label="Buka Dashboard"
            className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl cursor-pointer transition-colors ${activeTab === 'dashboard' ? 'bg-[#B3262D]/10 text-[#A51F2B] font-semibold' : 'hover:bg-white/5 hover:text-white'}`}
          >
            <LayoutDashboard className="w-4 h-4" />
            <span className="text-[10px]">Dashboard</span>
          </button>}

          {canAccessModule(currentUser, 'inspection') && <button
            onClick={() => navigateToTab('inspection')}
            aria-current={activeTab === 'inspection' ? 'page' : undefined}
            aria-label="Buka Inspeksi"
            className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl cursor-pointer transition-colors ${activeTab === 'inspection' ? 'bg-[#B3262D]/10 text-[#A51F2B] font-semibold' : 'hover:bg-white/5 hover:text-white'}`}
          >
            <ClipboardCheck className="w-4 h-4" />
            <span className="text-[10px]">Inspeksi</span>
          </button>}

          {canAccessModule(currentUser, 'hazard') && <button
            onClick={() => navigateToTab('hazard')}
            aria-current={activeTab === 'hazard' ? 'page' : undefined}
            aria-label="Buka pelaporan Hazard"
            className="flex min-h-12 min-w-0 flex-1 flex-col items-center -mt-5 cursor-pointer group"
          >
            <div className="w-12 h-12 rounded-full bg-[#FF5252] text-white flex items-center justify-center shadow-lg border-2 border-[#121216] group-hover:scale-105 transition-transform">
              <Plus className="w-6 h-6" />
            </div>
            <span className="text-[10px] text-white mt-0.5 font-bold">Lapor</span>
          </button>}

          {canAccessModule(currentUser, 'map') && <button
            onClick={() => navigateToTab('map')}
            aria-current={activeTab === 'map' ? 'page' : undefined}
            aria-label="Buka Peta GIS"
            className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl cursor-pointer transition-colors ${activeTab === 'map' ? 'bg-[#B3262D]/10 text-[#A51F2B] font-semibold' : 'hover:bg-white/5 hover:text-white'}`}
          >
            <MapPin className="w-4 h-4" />
            <span className="text-[10px]">Peta GIS</span>
          </button>}

          {canAccessModule(currentUser, 'pica') && <button
            type="button"
            onClick={(event) => { event.preventDefault(); event.stopPropagation(); navigateToTab('pica'); }}
            aria-current={activeTab === 'pica' ? 'page' : undefined}
            aria-label="Buka PICA"
            className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl cursor-pointer transition-colors ${activeTab === 'pica' ? 'bg-[#B3262D]/10 text-[#A51F2B] font-semibold' : 'hover:bg-white/5 hover:text-white'}`}
          >
            <CheckSquare className="w-4 h-4" />
            <span className="text-[10px]">PICA</span>
          </button>}
          {(['incident', 'repository', 'contractor', 'ai', 'sync', 'settings'] as HDOSModule[]).some(tab => canAccessModule(currentUser, tab)) && <button
            type="button"
            onClick={() => setMoreOpen((open) => !open)}
            aria-expanded={moreOpen}
            aria-label="Modul lainnya"
            className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl cursor-pointer transition-colors ${moreOpen ? 'bg-[#B3262D]/10 text-[#A51F2B]' : 'hover:bg-white/5 hover:text-white'}`}
          >
            <MoreHorizontal className="w-4 h-4" />
            <span className="text-[10px]">Lainnya</span>
          </button>}
        </div>

        <div className="hdos-home-indicator-wrap pointer-events-none absolute bottom-0 left-0 right-0 z-40 flex justify-center pb-[max(env(safe-area-inset-bottom),0.35rem)]"><span className="hdos-home-indicator h-1 w-28 rounded-full bg-white/80 shadow-[0_1px_8px_rgba(0,0,0,0.45)]" /></div>
      </div>
    </div>
  );
};
