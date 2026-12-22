import React from 'react';
import { Home, Users } from 'lucide-react';
import type { AppRoute } from '../../types/timetable';

interface NotFoundPageProps {
  onNavigate: (route: AppRoute) => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({ onNavigate }) => {
  return (
    <div
      className="min-h-dvh flex items-center justify-center p-6 text-white"
      style={{
        background: 'radial-gradient(circle at 50% 0%, #1746B5 0%, #071A3D 55%, #040E22 100%)',
      }}
    >
      <main className="ios-glass rounded-3xl max-w-md w-full p-8 text-center space-y-5">
        <img
          src="/assets/logo-mark.webp?v=20261219b"
          alt="Masjid-e-Bilal"
          width={53}
          height={68}
          decoding="async"
          className="h-[68px] w-auto mx-auto object-contain"
        />
        <div className="font-mono-tabular text-5xl font-bold text-[#93C5FD]">404</div>
        <h1 className="font-display text-2xl font-bold text-white">Page Not Found</h1>
        <p className="text-sm text-[#DBEAFE]">
          The page you are looking for does not exist or has been moved.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="min-h-[42px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Home className="w-4 h-4" />
            Prayer Times
          </button>
          <button
            type="button"
            onClick={() => onNavigate('community')}
            className="min-h-[42px] px-5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Users className="w-4 h-4" />
            About &amp; Contact
          </button>
        </div>
      </main>
    </div>
  );
};
