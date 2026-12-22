import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error',
    };
  }

  private handleRecover = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // ignore cache cleanup failures
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh bg-[#071A3D] text-[#F8FBFF] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-[#0B1F45] border border-[#93C5FD]/50 p-6 text-center space-y-4 shadow-xl">
          <img
            src="/assets/logo-mark.webp?v=20261219b"
            alt="Masjid-e-Bilal"
            width={44}
            height={57}
            className="h-14 w-auto mx-auto object-contain"
          />
          <div className="font-calligraphy text-xl text-[#93C5FD] leading-none" dir="rtl" lang="ar">
            مسجدِ بلال
          </div>
          <h1 className="font-masjid text-base font-bold tracking-[0.09em] text-[#F8FBFF]">
            MASJID-E-BILAL
          </h1>
          <p className="text-sm text-[#DBEAFE] leading-relaxed">
            A display issue occurred while loading the prayer timetable. Reload to refresh the
            latest application files.
          </p>
          <button
            type="button"
            onClick={this.handleRecover}
            className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1d4ed8] transition-colors cursor-pointer shadow-md"
          >
            Reload Timetable
          </button>
        </div>
      </div>
    );
  }
}
