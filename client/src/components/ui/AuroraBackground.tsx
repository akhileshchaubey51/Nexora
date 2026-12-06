import React from 'react';

export type BackgroundIntensity = 'auth' | 'dashboard' | 'meeting' | 'whiteboard' | 'settings';

interface AuroraBackgroundProps {
  paused?: boolean;
  subtle?: boolean;
  intensity?: BackgroundIntensity;
}

/**
 * Multi-layer oceanic aurora + mesh + subtle noise + architectural dot grid.
 * Automatically dims or pauses during active video calls and whiteboard sessions.
 */
export const AuroraBackground: React.FC<AuroraBackgroundProps> = ({
  paused = false,
  subtle = false,
  intensity = 'dashboard',
}) => {
  const isQuiet = paused || subtle || intensity === 'meeting' || intensity === 'whiteboard';
  const isHigh = intensity === 'auth';

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {/* Primary Aurora Orb */}
      <div
        className={`absolute -top-[20%] -left-[10%] h-[540px] w-[540px] rounded-full blur-[120px] transition-opacity duration-700 ${
          isQuiet ? 'opacity-20' : isHigh ? 'opacity-50 nexora-aurora-animated' : 'opacity-35 nexora-aurora-animated'
        }`}
        style={{
          background: 'radial-gradient(circle, var(--aurora-1) 0%, transparent 72%)',
        }}
      />

      {/* Secondary Sky/Ocean Orb */}
      <div
        className={`absolute top-[16%] -right-[10%] h-[480px] w-[480px] rounded-full blur-[130px] transition-opacity duration-700 ${
          isQuiet ? 'opacity-15' : isHigh ? 'opacity-45' : 'opacity-30'
        }`}
        style={{
          background: 'radial-gradient(circle, var(--aurora-2) 0%, transparent 72%)',
        }}
      />

      {/* Deep Horizon Ambient Mesh */}
      <div
        className={`absolute -bottom-[22%] left-[22%] h-[460px] w-[660px] rounded-full blur-[140px] transition-opacity duration-700 ${
          isQuiet ? 'opacity-10' : 'opacity-25'
        }`}
        style={{
          background: 'radial-gradient(circle, var(--aurora-3) 0%, transparent 74%)',
        }}
      />

      {/* Subtle architectural dot grid & fine noise texture */}
      {!isQuiet && <div className="nexora-bg-grid absolute inset-0 opacity-[0.045]" />}
      <div className="nexora-noise-overlay absolute inset-0" />

      {/* Minimal ambient particles on Auth / Showcase only */}
      {isHigh && (
        <div className="hidden sm:block">
          <span
            className="nexora-ambient-particle absolute top-[22%] left-[18%] h-2 w-2 rounded-full opacity-40"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          />
          <span
            className="nexora-ambient-particle absolute top-[68%] right-[16%] h-2.5 w-2.5 rounded-full opacity-35"
            style={{ backgroundColor: 'var(--accent-secondary)', animationDelay: '1.6s' }}
          />
          <span
            className="nexora-ambient-particle absolute bottom-[18%] left-[44%] h-1.5 w-1.5 rounded-full opacity-40"
            style={{ backgroundColor: 'var(--accent-primary)', animationDelay: '2.8s' }}
          />
        </div>
      )}
    </div>
  );
};
