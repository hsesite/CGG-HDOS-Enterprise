import React from 'react';
import {
  LayoutDashboard, ClipboardCheck, AlertTriangle, CheckSquare, ShieldAlert,
  FolderGit2, MapPin, HardHat, Cpu, RefreshCw, Settings, Activity,
} from 'lucide-react';
import { useHDOSStore } from '../../core/store';
import type { WindowId } from '../../core/types';
import { getCurrentUser } from '../../core/auth-utils';
import { canAccessModule } from '../../core/access-policy';

interface DockItem {
  id: WindowId;
  label: string;
  icon: React.ElementType;
  accentColor: string;
  badge?: number;
}

export const Dock: React.FC = () => {
  const store = useHDOSStore();
  const openHazardCount = store.hazards.filter(h => h.status === 'OPEN' || h.status === 'PICA_ISSUED').length;
  const openPicaCount = store.picas.filter(p => p.status === 'OPEN' || p.status === 'PROGRESS').length;
  const allItems: DockItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, accentColor: '#00E676' },
    { id: 'inspection', label: 'Inspeksi', icon: ClipboardCheck, accentColor: '#42A5F5' },
    { id: 'hazard', label: 'Hazard', icon: AlertTriangle, accentColor: '#FF5252', badge: openHazardCount },
    { id: 'pica', label: 'PICA', icon: CheckSquare, accentColor: '#FFC107', badge: openPicaCount },
    { id: 'incident', label: 'Insiden', icon: ShieldAlert, accentColor: '#EF4444' },
    { id: 'repository', label: 'Dokumen SMKP', icon: FolderGit2, accentColor: '#A855F7' },
    { id: 'map', label: 'Peta GIS', icon: MapPin, accentColor: '#06B6D4' },
    { id: 'contractor', label: 'Kontraktor', icon: HardHat, accentColor: '#F59E0B' },
    { id: 'hse-statistics', label: 'Statistik HSE', icon: Activity, accentColor: '#00E676' },
    { id: 'ai', label: 'AI Assistant', icon: Cpu, accentColor: '#EC4899' },
    { id: 'sync', label: 'Sinkronisasi', icon: RefreshCw, accentColor: '#10B981' },
    { id: 'settings', label: 'Pengaturan', icon: Settings, accentColor: '#E5E7EB' },
  ];
  const items = allItems.filter(item => canAccessModule(getCurrentUser(), item.id));

  const openModule = (id: WindowId) => {
    const win = store.windows.find(item => item.id === id);
    if (win?.isOpen && !win.isMinimized && store.focusedWindowId === id) {
      store.minimizeWindow(id);
      return;
    }
    store.openWindow(id);
  };

  return (
    <nav aria-label="Navigasi modul HDOS" className="hdos-macos-dock fixed bottom-3 left-1/2 z-40 w-[calc(100%-1.25rem)] max-w-[min(900px,calc(100%-2rem))] -translate-x-1/2 select-none">
      <div className="apple-glass-dock flex items-end gap-1.5 overflow-x-auto overscroll-x-contain rounded-[24px] border border-white/20 px-2.5 py-2.5 shadow-2xl sm:justify-center sm:gap-2 sm:px-3">
        {items.map(item => {
          const Icon = item.icon;
          const win = store.windows.find(w => w.id === item.id);
          const isOpen = Boolean(win?.isOpen && !win?.isMinimized);
          const isFocused = isOpen && store.focusedWindowId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={`Buka modul ${item.label}`}
              aria-pressed={isFocused}
              title={item.label}
              onClick={() => openModule(item.id)}
              className={`group relative flex h-12 min-w-12 shrink-0 flex-col items-center justify-center rounded-xl border transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 sm:h-[3.25rem] sm:min-w-[3.25rem] ${isFocused ? 'border-emerald-400/50 bg-emerald-400/15 shadow-[0_0_18px_rgba(0,230,118,.12)]' : 'border-white/10 bg-white/[.06] hover:border-white/25 hover:bg-white/[.12] active:scale-95'}`}
            >
              <Icon className="h-5 w-5" style={{ color: item.accentColor }} />
              {Boolean(item.badge && item.badge > 0) && (
                <span className="absolute -right-1 -top-1 flex min-h-4 min-w-4 items-center justify-center rounded-full border border-[#17191f] bg-red-500 px-1 text-[9px] font-bold leading-none text-white">
                  {item.badge}
                </span>
              )}
              <span className="mt-0.5 max-w-14 truncate text-[8px] leading-none text-neutral-300 sm:hidden">{item.label}</span>
              <span className="pointer-events-none absolute -top-9 hidden whitespace-nowrap rounded-lg border border-white/10 bg-neutral-900/95 px-2 py-1 text-[10px] font-medium text-white opacity-0 shadow-xl transition-opacity group-hover:opacity-100 sm:block">{item.label}</span>
              <span className={`absolute -bottom-1 h-1 w-1 rounded-full ${isOpen ? 'bg-emerald-400' : 'bg-transparent'}`} />
            </button>
          );
        })}
      </div>
    </nav>
  );
};
