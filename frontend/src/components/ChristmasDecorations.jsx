import { useEffect, useMemo, useRef, useState } from 'react';

const FLAKES = [
  { glyph: '❄', color: '#ef4444' },
  { glyph: '✦', color: '#f59e0b' },
  { glyph: '❅', color: '#16a34a' },
  { glyph: '❄', color: '#38bdf8' },
  { glyph: '✦', color: '#ec4899' },
  { glyph: '❆', color: '#a78bfa' },
];

const LIGHTS = [
  { id: 'red', hot: '#ffb3a8', lit: '#ff3b30', dim: '#b3261e' },
  { id: 'gold', hot: '#fff0b8', lit: '#ffb300', dim: '#b87a00' },
  { id: 'green', hot: '#b9ffd0', lit: '#22c55e', dim: '#15803d' },
  { id: 'blue', hot: '#cfe8ff', lit: '#3b9dff', dim: '#1d5fae' },
];
const FLICKERS = ['christmasBulbFlickerA', 'christmasBulbFlickerB', 'christmasBulbFlickerC'];
const MAX_LIGHTS = 80;

/** Lay out the wire and lights in real pixels so nothing stretches on any screen. */
function layoutLights(width) {
  const small = width < 640;
  const swags = Math.max(2, Math.round(width / (small ? 190 : 300)));
  const perSwag = small ? 4 : 5;
  const depth = small ? 12 : 18;
  const swagWidth = width / swags;
  const giftX = width - (small ? 48 : 90); // keep clear of the gift cord
  let wire = 'M0,1';
  const lights = [];
  for (let i = 0; i < swags; i += 1) {
    wire += ` Q${(i + 0.5) * swagWidth},${1 + depth * 2} ${(i + 1) * swagWidth},1`;
    for (let k = 0; k < perSwag; k += 1) {
      const t = (k + 0.5) / perSwag;
      const x = (i + t) * swagWidth;
      const id = i * perSwag + k;
      if (id < MAX_LIGHTS && Math.abs(x - giftX) > 24) {
        lights.push({ id, x, y: 1 + depth * 4 * t * (1 - t), light: LIGHTS[id % LIGHTS.length] });
      }
    }
  }
  return { wire, lights, radius: small ? 5 : 6 };
}

export function ChristmasStringLights({ enabled = false }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return undefined;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled]);

  // Random timing per light so the string never pulses in unison.
  const flickers = useMemo(
    () =>
      Array.from({ length: MAX_LIGHTS }, () => {
        const duration = 3 + Math.random() * 4;
        return {
          animationName: FLICKERS[Math.floor(Math.random() * FLICKERS.length)],
          animationDuration: `${duration.toFixed(2)}s`,
          animationDelay: `-${(Math.random() * duration).toFixed(2)}s`,
        };
      }),
    []
  );
  const { wire, lights, radius } = useMemo(() => layoutLights(width), [width]);

  if (!enabled) return null;

  return (
    <div ref={ref} aria-hidden="true" className="pointer-events-none relative h-5 w-full select-none sm:h-6">
      {width > 0 && (
        <svg aria-hidden="true" width={width} height="56" className="absolute left-0 top-0 block">
          <defs>
            {LIGHTS.map((c) => (
              <g key={c.id}>
                <radialGradient id={`light-glow-${c.id}`}>
                  <stop offset="0%" stopColor={c.lit} stopOpacity="0.9" />
                  <stop offset="35%" stopColor={c.lit} stopOpacity="0.4" />
                  <stop offset="100%" stopColor={c.lit} stopOpacity="0" />
                </radialGradient>
                <radialGradient id={`light-core-${c.id}`} cx="42%" cy="38%" r="65%">
                  <stop offset="0%" stopColor={c.hot} />
                  <stop offset="65%" stopColor={c.lit} />
                  <stop offset="100%" stopColor={c.lit} />
                </radialGradient>
              </g>
            ))}
          </defs>
          <path d={wire} fill="none" stroke="#3f4a3f" strokeWidth="1.25" />
          {lights.map(({ id, x, y, light }) => (
            <g key={id} transform={`translate(${x} ${y})`}>
              <rect x="-1.5" y="-1" width="3" height="5" rx="1" fill="#2f3a2f" />
              <circle cy={3.5 + radius} r={radius} fill={light.dim} />
              <g className="christmas-bulb" style={flickers[id]}>
                <circle cy={3.5 + radius} r={radius * 3.4} fill={`url(#light-glow-${light.id})`} />
                <circle cy={3.5 + radius} r={radius} fill={`url(#light-core-${light.id})`} />
              </g>
            </g>
          ))}
        </svg>
      )}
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
      const opacity = 0.8;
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
            textShadow: '0 0 3px rgba(255, 255, 255, 0.7)',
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
