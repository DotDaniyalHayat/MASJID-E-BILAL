import React from 'react';

interface MosqueEmblemProps {
  className?: string;
  variant?: 'emerald' | 'gold' | 'glass';
}

export const MosqueEmblem: React.FC<MosqueEmblemProps> = ({
  className = 'w-11 h-11',
}) => {
  return (
    <div className={`${className} rounded-2xl ios-glass-card flex items-center justify-center p-1 overflow-hidden shadow-md border border-blue-300/30`}>
      <img
        src="/assets/logo-mark.webp?v=20261219b"
        alt="Masjid-e-Bilal Official Logo"
        width={44}
        height={57}
        decoding="async"
        className="w-full h-full object-contain filter drop-shadow-[0_2px_8px_rgba(37,99,235,0.4)]"
      />
    </div>
  );
};
