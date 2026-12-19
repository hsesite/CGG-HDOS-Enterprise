import React, { useEffect, useState } from 'react';
import cggLogo from '../logo-cgg.png.jpeg';
import { bootHDOS } from './core/boot';
import { useHDOSStore } from './core/store';
import { MenuBar } from './components/layout/MenuBar';
import { Dock } from './components/layout/Dock';
import { WindowWrapper } from './components/layout/WindowWrapper';
import { ModuleFrame } from './components/layout/ModuleFrame';
import { MissionControl } from './components/layout/MissionControl';
import { LoginScreen } from './components/auth/LoginScreen';
import { getCurrentUser, logoutUser } from './core/auth-utils';
import { AuthState } from './core/auth-state';
import { ApiError, hseApi } from './core/api';
import { hdosEvents } from './core/events';
import { hdosStore } from './core/store';
import { HDOSRuntimeBoundary } from './components/layout/HDOSRuntimeBoundary';

// Keep the mobile workspace and its UI dependencies out of the desktop entry chunk.
const IOSMobileSimulator = React.lazy(() =>
  import('./components/mobile/IOSMobileSimulator').then(module => ({ default: module.IOSMobileSimulator }))
);

// Lazy-loaded operational modules keep the initial application bundle small.
import {
  DashboardModule,
  InspectionModule,
  HazardModule,
  PICAModule,
  IncidentModule,
  RepositoryModule,
  ContractorModule,
  MapModule,
  AIModule,
  SyncModule,
  SettingsModule,
  HSEStatisticsModule,
  RoleVerificationPanel,
} from './components/modules/lazyModules';

// Module Icons
import {
  LayoutDashboard,
  ClipboardCheck,
  AlertTriangle,
  CheckSquare,
  ShieldAlert,
  FolderGit2,
  HardHat,
  Compass,
  Cpu,
  RefreshCw,
  Settings,
  Activity,
} from 'lucide-react';

export default function App() {
  const store = useHDOSStore();
  const [booted, setBooted] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [currentUser, setCurrentUser] = useState(getCurrentUser());

  // Expose the selected workspace mode to shared modal/pop-up styling.
  useEffect(() => {
    document.body.classList.toggle('hdos-mobile-mode', store.isMobileMode);
    return () => document.body.classList.remove('hdos-mobile-mode');
  }, [store.isMobileMode]);

  // Respect an explicit user-selected display mode across reloads.
  // Automatic viewport selection is used only until the user chooses a mode.
  useEffect(() => {
    const preferenceKey = 'hdos_display_mode';
    const viewport = window.matchMedia('(max-width: 767px)');
    const syncViewportMode = () => {
      const preference = window.localStorage.getItem(preferenceKey);
      if (preference === 'desktop') store.setMobileMode(false);
      else if (preference === 'mobile') store.setMobileMode(true);
      else store.setMobileMode(viewport.matches);
    };
    syncViewportMode();
    viewport.addEventListener('change', syncViewportMode);
    window.addEventListener('storage', syncViewportMode);
    return () => {
      viewport.removeEventListener('change', syncViewportMode);
      window.removeEventListener('storage', syncViewportMode);
    };
  }, [store]);

  useEffect(() => {
    let requestVersion = 0;
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== 'hdos_api_session' && event.key !== 'hdos_current_user' && event.key !== null) return;
      const version = ++requestVersion;
      const token = hseApi.authToken;

      if (event.key === 'hdos_api_session') {
        // Do not expose the previous tab's tenant while a different session is being verified.
        setIsAuthenticated(false);
        setCurrentUser(null);
        AuthState.clear();
      }

      if (!token) {
        AuthState.clear();
        setIsAuthenticated(false);
        setCurrentUser(null);
        void hdosStore.init();
        return;
      }

      void (async () => {
        try {
          const serverProfile = await hseApi.me(token);
          if (version !== requestVersion || hseApi.authToken !== token) return;
          AuthState.saveUser(serverProfile);
          setIsAuthenticated(true);
          setCurrentUser(getCurrentUser());
          await hdosStore.init();
        } catch (error) {
          if (version !== requestVersion || hseApi.authToken !== token) return;
          if (error instanceof ApiError && error.status === 401) {
            try { await hseApi.logout(token); } catch { /* revoke only the captured session */ }
            if (hseApi.authToken === null) {
              AuthState.clear();
              setIsAuthenticated(false);
              setCurrentUser(null);
              await hdosStore.init();
            }
          } else {
            // Fail closed on cross-tab account changes if the new session cannot be verified.
            setIsAuthenticated(false);
            setCurrentUser(null);
            console.warn('[HDOS] Cross-tab session refresh unavailable; sign in again when connected.', error);
          }
        }
      })();
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    const unsubscribeInvalid = hdosEvents.on('auth:session_invalid', () => {
      AuthState.clear();
      setIsAuthenticated(false);
      setCurrentUser(null);
      void hdosStore.init();
    });
    const unsubscribeProfile = hdosEvents.on('auth:profile_refreshed', () => {
      setCurrentUser(getCurrentUser());
      void hdosStore.init();
    });
    return () => {
      unsubscribeInvalid();
      unsubscribeProfile();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function initializeApp(): Promise<void> {
      setCheckingSession(true);
      setBootError(null);

      try {
        await bootHDOS();
        if (cancelled) return;

        // Validate the persisted session before exposing cached tenant data or
        // allowing any queued write to reach the server.
        const bootToken = hseApi.authToken;
        if (bootToken) {
          try {
            const serverProfile = await hseApi.me(bootToken);
            // A response from a prior account must never overwrite a newer login.
            if (hseApi.authToken === bootToken) AuthState.saveUser(serverProfile);
          } catch (sessionRefreshError) {
            if (sessionRefreshError instanceof ApiError && sessionRefreshError.status === 401) {
              // A server-side revocation/deactivation is authoritative, but only
              // for the exact session token used by this boot attempt.
              if (hseApi.authToken === bootToken) {
                try { await hseApi.logout(bootToken); } catch { /* logout clears only this token */ }
                if (hseApi.authToken === null) AuthState.clear();
              }
            } else if (hseApi.authToken === bootToken) {
              // A network/server outage may be a genuine offline start; retain
              // the cached profile so the user can continue working offline.
              console.warn('[HDOS] Session refresh unavailable; retaining cached profile for offline use.', sessionRefreshError);
            }
          }
        } else if (AuthState.getUser()) {
          // A cached profile without its corresponding session token is not an
          // authenticated offline session.
          AuthState.clear();
        }
        if (cancelled) return;

        // Tenant-filter local records only after the server profile has been
        // refreshed (or a genuine offline fallback has been selected).
        await hdosStore.init();
        if (cancelled) return;

        setBooted(true);
        const user = getCurrentUser();
        setIsAuthenticated(Boolean(user));
        setCurrentUser(user);
      } catch (error) {
        if (cancelled) return;
        console.error('[HDOS] Application initialization failed:', error);
        setBootError(
          error instanceof Error
            ? error.message
            : 'Terjadi kesalahan saat menyiapkan aplikasi.'
        );
      } finally {
        if (!cancelled) setCheckingSession(false);
      }
    }

    void initializeApp();
    return () => { cancelled = true; };
  }, [bootAttempt]);

  async function handleLoggedIn(): Promise<void> {
    const user = getCurrentUser();
    const loginToken = hseApi.authToken;
    if (!user || !loginToken) return;

    // Keep the login screen visible until the newly authenticated tenant's
    // local cache and queue have both been scoped to that identity. This
    // prevents the previous account's in-memory records flashing on screen.
    setIsAuthenticated(false);
    setCurrentUser(null);
    setCheckingSession(true);
    try {
      await hdosStore.init();

      const activeUser = getCurrentUser();
      if (
        hseApi.authToken !== loginToken ||
        !activeUser ||
        activeUser.id !== user.id
      ) return;

      setCurrentUser(activeUser);
      setIsAuthenticated(true);
    } finally {
      if (hseApi.authToken === loginToken && getCurrentUser()?.id === user.id) {
        setCheckingSession(false);
      }
    }
  }

  async function handleLogout(): Promise<void> {
    try {
      await logoutUser();
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      if (hseApi.authToken === null) {
        setIsAuthenticated(false);
        setCurrentUser(null);
        AuthState.clear();
      } else {
        const activeUser = getCurrentUser();
        setIsAuthenticated(Boolean(activeUser));
        setCurrentUser(activeUser);
      }
      void hdosStore.init();
    }
  }

  if (!booted || checkingSession) {
    if (bootError && !checkingSession) {
      return (
        <div className="fixed inset-0 bg-[#090909] text-white flex flex-col items-center justify-center px-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-red-500/15 text-red-400 border border-red-400/30 font-black flex items-center justify-center text-xl">!</div>
          <div className="space-y-2 max-w-md">
            <div className="font-bold text-sm tracking-wider">HDOS BELUM SIAP DIGUNAKAN</div>
            <p className="text-sm text-neutral-300">Inisialisasi penyimpanan atau sesi aplikasi gagal.</p>
            <p className="text-xs text-neutral-500 break-words">{bootError}</p>
          </div>
          <button
            type="button"
            onClick={() => setBootAttempt((attempt) => attempt + 1)}
            className="rounded-xl bg-[#00E676] px-4 py-2.5 text-sm font-semibold text-black hover:bg-[#5cffab] focus:outline-none focus:ring-2 focus:ring-[#00E676] focus:ring-offset-2 focus:ring-offset-[#090909]"
          >
            Coba lagi
          </button>
        </div>
      );
    }

    return (
      <div className="fixed inset-0 bg-[#090909] text-white flex flex-col items-center justify-center space-y-4" role="status" aria-live="polite">
        <div className="w-16 h-16 rounded-2xl bg-transparent flex items-center justify-center overflow-hidden"><img src={cggLogo} alt="Logo CGG" className="w-full h-full object-cover" /></div>
        <div className="text-center space-y-1">
          <div className="font-bold text-sm tracking-wider">CGG HDOS ENTERPRISE v3.0</div>
          <div className="text-xs text-neutral-400 font-mono">Menyiapkan penyimpanan lokal &amp; sesi aplikasi...</div>
        </div>
        <div className="w-48 h-1 bg-white/10 rounded-full overflow-hidden">
          <div className="h-full bg-[#00E676] rounded-full animate-pulse w-3/4" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen onLoggedIn={handleLoggedIn} />;
  }

  return (
    <div className="hdos-desktop-shell relative h-[100dvh] w-screen bg-[#090909] text-neutral-100 overflow-hidden select-none font-sans">
      {/* Background Operative Ambient Gradient */}
      <div className="hdos-desktop-wallpaper fixed inset-0 pointer-events-none z-0" />

      <MenuBar onLogout={handleLogout} />

      {/* Floating Workspaces & Windows (Blueprint §7) */}
      <main className="relative h-[calc(100vh-2.5rem)] w-full overflow-hidden">
        {/* Dashboard Window */}
        <WindowWrapper id="dashboard" title="HDOS Executive Dashboard & Operations Center" icon={LayoutDashboard}>
          <ModuleFrame module="dashboard"><DashboardModule /></ModuleFrame>
        </WindowWrapper>

        {/* Inspection Runtime Window */}
        <WindowWrapper id="inspection" title="Inspection Runtime & Digital Forms (Blueprint §12)" icon={ClipboardCheck}>
          <ModuleFrame module="inspection"><InspectionModule /></ModuleFrame>
        </WindowWrapper>

        {/* Hazard Module Window */}
        <WindowWrapper id="hazard" title="Hazard Management & 5x5 Mining Risk Matrix" icon={AlertTriangle}>
          <ModuleFrame module="hazard"><HazardModule /></ModuleFrame>
        </WindowWrapper>

        {/* PICA Module Window */}
        <WindowWrapper id="pica" title="PICA & Aging Corrective Action Tracking" icon={CheckSquare}>
          <ModuleFrame module="pica"><PICAModule /></ModuleFrame>
        </WindowWrapper>

        {/* Incident Module Window */}
        <WindowWrapper id="incident" title="Mining Incident Investigation & 5-Why Engine" icon={ShieldAlert}>
          <ModuleFrame module="incident"><IncidentModule /></ModuleFrame>
        </WindowWrapper>

        {/* Repository Window */}
        <WindowWrapper id="repository" title="SMKP Master Document Control (Single Source of Truth)" icon={FolderGit2}>
          <ModuleFrame module="repository"><RepositoryModule /></ModuleFrame>
        </WindowWrapper>

        {/* Contractor Passport Window */}
        <WindowWrapper id="contractor" title="Contractor Passport & Compliance Registry" icon={HardHat}>
          <ModuleFrame module="contractor"><ContractorModule /></ModuleFrame>
        </WindowWrapper>

        <WindowWrapper id="hse-statistics" title="Data Operasional & Statistik HSE" icon={Activity}>
          <ModuleFrame module="hse-statistics"><HSEStatisticsModule /></ModuleFrame>
        </WindowWrapper>

        {/* Mining GIS Map Window */}
        <WindowWrapper id="map" title="Mining GIS & Offline Area Map" icon={Compass}>
          <ModuleFrame module="map"><MapModule /></ModuleFrame>
        </WindowWrapper>

        {/* AI Vision & Assistant Window */}
        <WindowWrapper id="ai" title="HDOS AI Vision & SMKP Assistant" icon={Cpu}>
          <ModuleFrame module="ai"><AIModule /></ModuleFrame>
        </WindowWrapper>

        {/* Offline Queue & Sync Window */}
        <WindowWrapper id="sync" title="Offline Queue & Google Sheets Sync Engine" icon={RefreshCw}>
          <ModuleFrame module="sync"><SyncModule /></ModuleFrame>
        </WindowWrapper>

        <WindowWrapper id="settings" title="Pengaturan Sistem & Master Data" icon={Settings}>
          <ModuleFrame module="settings"><SettingsModule />
          <RoleVerificationPanel /></ModuleFrame>
        </WindowWrapper>
      </main>

      {/* macOS Dock (Blueprint §7) */}
      <Dock />

      {/* Mission Control (Ctrl+Space) */}
      <MissionControl />

      {/* iOS 18 Mobile Simulator (Blueprint §8) */}
      {store.isMobileMode && (
        <HDOSRuntimeBoundary scope="mobile-workspace">
          <React.Suspense fallback={<div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#090909] text-sm text-neutral-300" role="status">Memuat workspace mobile...</div>}>
            <IOSMobileSimulator onLogout={handleLogout} />
          </React.Suspense>
        </HDOSRuntimeBoundary>
      )}
    </div>
  );
}
