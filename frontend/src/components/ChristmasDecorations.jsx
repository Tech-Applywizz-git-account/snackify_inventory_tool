import { useMemo } from 'react';

const FLAKES = [
  { glyph: '❄', color: '#0ea5e9' },
  { glyph: '❅', color: '#166534' },
  { glyph: '❆', color: '#64748b' },
  { glyph: '✦', color: '#d97706' },
  { glyph: '❄', color: '#94a3b8' },
];

const BULB_COLORS = ['#ef4444', '#fbbf24', '#22c55e', '#38bdf8', '#f43f5e', '#eab308'];

export function ChristmasStringLights({ enabled = false }) {
  const bulbs = useMemo(() => {
    return Array.from({ length: 24 }, (_, idx) => {
      const x = 20 + idx * 50;
      const y = idx % 2 === 0 ? 14 : 18;
      const color = BULB_COLORS[idx % BULB_COLORS.length];
      const delay = `${((idx % 6) * 0.32).toFixed(2)}s`;
      return { id: idx, x, y, color, delay };
    });
  }, []);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none w-full overflow-hidden leading-none select-none bg-transparent"
    >
      <svg
        viewBox="0 0 1200 26"
        preserveAspectRatio="none"
        className="w-full h-5 sm:h-6 block"
      >
        <path
          d="M0,4 Q30,18 60,4 T120,4 T180,4 T240,4 T300,4 T360,4 T420,4 T480,4 T540,4 T600,4 T660,4 T720,4 T780,4 T840,4 T900,4 T960,4 T1020,4 T1080,4 T1140,4 T1200,4"
          fill="none"
          stroke="#14532d"
          strokeOpacity="0.45"
          strokeWidth="2"
        />
        {bulbs.map((b) => (
          <g key={b.id}>
            <rect
              x={b.x - 2}
              y={b.y - 7}
              width="4"
              height="4"
              rx="1"
              fill="#334155"
            />
            <circle
              cx={b.x}
              cy={b.y}
              r="4.5"
              fill={b.color}
              style={{ color: b.color, animationDelay: b.delay }}
              className="christmas-bulb"
            />
          </g>
        ))}
      </svg>
    </div>
  );
}

export default function ChristmasDecorations({ enabled = false }) {
  const snowflakes = useMemo(() => {
    return Array.from({ length: 32 }, (_, idx) => {
      const left = ((idx * 3.15 + (idx % 5) * 1.9) % 98) + 1;
      const duration = 7.5 + (idx % 8) * 1.5;
      const delay = -((idx * 1.15) % 14);
      const size = 10 + (idx % 4) * 3.5;
      const opacity = 0.28 + (idx % 4) * 0.12;
      const item = FLAKES[idx % FLAKES.length];
      return {
        id: idx,
        left,
        duration,
        delay,
        size,
        opacity,
        glyph: item.glyph,
        color: item.color,
      };
    });
  }, []);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="christmas-snow-layer pointer-events-none fixed inset-0 z-40 overflow-hidden"
    >
      {snowflakes.map((flake) => (
        <span
          key={flake.id}
          className="christmas-snowflake select-none"
          style={{
            left: `${flake.left}%`,
            fontSize: `${flake.size}px`,
            opacity: flake.opacity,
            color: flake.color,
            textShadow: '0 1px 6px rgba(255, 255, 255, 0.95)',
            animationDuration: `${flake.duration}s`,
            animationDelay: `${flake.delay}s`,
          }}
        >
          {flake.glyph}
        </span>
      ))}
    </div>
  );
}
