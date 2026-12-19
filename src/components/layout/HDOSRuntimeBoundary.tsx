import React from 'react';

interface HDOSRuntimeBoundaryProps {
  children: React.ReactNode;
  scope?: string;
}

interface HDOSRuntimeBoundaryState {
  error: Error | null;
}

export class HDOSRuntimeBoundary extends React.Component<HDOSRuntimeBoundaryProps, HDOSRuntimeBoundaryState> {
  state: HDOSRuntimeBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): HDOSRuntimeBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[HDOS Runtime] Render failure:', this.props.scope || 'application', error, info.componentStack);
  }

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div className="flex min-h-56 h-full w-full flex-col items-center justify-center gap-3 bg-[#090909] px-5 py-8 text-center text-white" role="alert">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-red-400/30 bg-red-500/10 text-xl font-bold text-red-300">!</div>
          <h2 className="text-sm font-bold">Modul HDOS mengalami kesalahan</h2>
          <p className="max-w-xl break-words text-xs text-neutral-300">{this.state.error.message || 'Kesalahan JavaScript tidak diketahui.'}</p>
          <p className="text-[11px] text-neutral-500">Bagian lain aplikasi tetap dapat digunakan. Muat ulang modul dengan tombol di bawah.</p>
          <button type="button" onClick={() => this.setState({ error: null })} className="rounded-lg bg-[#00E676] px-4 py-2 text-xs font-bold text-black">Coba muat ulang modul</button>
        </div>
      );
    }
    return this.props.children;
  }
}
