import React from 'react';
import {
  LayoutDashboard, ClipboardCheck, AlertTriangle, CheckSquare, ShieldAlert,
  FolderGit2, HardHat, Compass, Cpu, RefreshCw, Settings, Activity,
} from 'lucide-react';
import type { HDOSModule } from '../../core/access-policy';

const MODULE_META: Record<HDOSModule, { title: string; description: string; icon: React.ElementType }> = {
  dashboard: { title: 'Dashboard Operasional', description: 'Ringkasan kinerja keselamatan, kondisi lapangan, dan tindak lanjut operasional.', icon: LayoutDashboard },
  inspection: { title: 'Inspeksi Keselamatan', description: 'Pemeriksaan lapangan, checklist, dokumentasi temuan, dan riwayat inspeksi.', icon: ClipboardCheck },
  hazard: { title: 'Pelaporan Hazard', description: 'Identifikasi bahaya, penilaian risiko, tindakan pengendalian, dan register temuan.', icon: AlertTriangle },
  pica: { title: 'PICA & Tindakan Koreksi', description: 'Pantau penanggung jawab, progres perbaikan, bukti penyelesaian, dan validasi HSE.', icon: CheckSquare },
  incident: { title: 'Investigasi Insiden', description: 'Pelaporan, analisis akar penyebab, tindakan korektif, dan proses persetujuan.', icon: ShieldAlert },
  repository: { title: 'Repository Dokumen SMKP', description: 'Akses dokumen terkendali, formulir, dan referensi sistem manajemen keselamatan.', icon: FolderGit2 },
  contractor: { title: 'Manajemen Kontraktor', description: 'Pemantauan kepatuhan perusahaan, personel, armada, dan kelengkapan keselamatan.', icon: HardHat },\n  'hse-statistics': { title: 'Data Operasional & Statistik HSE', description: 'Rekap manpower, perizinan, unit, pelanggaran, dan jam kerja per perusahaan.', icon: Activity },
  map: { title: 'Peta GIS Operasional', description: 'Informasi lokasi kerja, area operasional, dan pemetaan potensi bahaya.', icon: Compass },
  ai: { title: 'HDOS AI Assistant', description: 'Dukungan analisis visual dan referensi awal SMKP untuk petugas HSE.', icon: Cpu },
  sync: { title: 'Sinkronisasi & Backup', description: 'Status koneksi, antrean offline, konflik data, dan kesiapan sinkronisasi.', icon: RefreshCw },
  settings: { title: 'Pengaturan Sistem', description: 'Pengelolaan master data, lokasi, perusahaan, dan verifikasi akses.', icon: Settings },
};

export const ModuleFrame: React.FC<{ module: HDOSModule; children: React.ReactNode }> = ({ module, children }) => {
  const meta = MODULE_META[module];
  const Icon = meta.icon;
  return (
    <section className="hdos-module-frame min-w-0 w-full space-y-4" data-hdos-module={module}>
      <header className="hdos-module-heading relative overflow-hidden rounded-2xl border border-white/10 px-4 py-4 sm:px-5 sm:py-5">
        <div className="pointer-events-none absolute -right-8 -top-12 h-36 w-36 rounded-full bg-[#b3262d]/10 blur-3xl" />
        <div className="relative flex min-w-0 items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#b3262d]/20 bg-[#b3262d]/10 text-[#a51f2b]">
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1 text-[9px] font-bold uppercase tracking-[.18em] text-[#a51f2b]">CGG HDOS · Modul Operasional</div>
            <h2 className="text-base font-bold tracking-tight text-white sm:text-lg">{meta.title}</h2>
            <p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-neutral-400 sm:text-xs">{meta.description}</p>
          </div>
          <span className="hidden shrink-0 rounded-full border border-white/10 bg-white/[.04] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-wider text-neutral-400 sm:inline-flex">Workspace</span>
        </div>
      </header>
      <div className="hdos-module-body min-w-0 space-y-4">{children}</div>
    </section>
  );
};
