import { useEffect, useRef, useState } from 'react';

/*
 * Santa walking ahead of a reindeer-drawn sleigh.
 * Joint angles follow a normal human walking cycle. Forward kinematics keep the
 * lowest foot on the ground and set the travel speed, so feet do not slide.
 */
const RAD = Math.PI / 180;
// Degrees at 0%, 10% ... 90% of one cycle, starting at heel strike.
const HIP = [28, 25, 17, 8, -2, -10, -6, 9, 23, 30];
const KNEE = [4, 15, 16, 9, 5, 9, 32, 58, 50, 22];
const FOOT = [15, 0, 0, 0, -5, -20, -45, -40, -10, 10]; // toe-up from horizontal
const STEPS = 30;

function curve(points, phase) {
  const n = points.length;
  const x = (((phase % 1) + 1) % 1) * n;
  const i = Math.floor(x);
  const t = x - i;
  const at = (k) => points[(i + k + n) % n];
  const [a, b, c, d] = [at(-1), at(0), at(1), at(2)];
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
}

function buildWalker(name, { thigh, shin, foot, heel, toe, amp }) {
  const pose = (p) => ({
    hip: curve(HIP, p) * amp,
    knee: Math.max(0, curve(KNEE, p)) * amp,
    foot: curve(FOOT, p) * amp,
  });
  const ankle = ({ hip, knee }) => [
    thigh * Math.sin(hip * RAD) + shin * Math.sin((hip - knee) * RAD),
    thigh * Math.cos(hip * RAD) + shin * Math.cos((hip - knee) * RAD),
  ];
  const lowest = (p) => {
    const a = pose(p);
    const y = ankle(a)[1];
    const s = Math.sin(-a.foot * RAD);
    const c = Math.cos(a.foot * RAD);
    return Math.max(y - heel * s + foot * c, y + toe * s + foot * c);
  };
  const height = thigh + shin + foot;
  const frames = { hip: '', knee: '', foot: '', body: '', arm: '', fore: '' };
  for (let i = 0; i <= STEPS; i += 1) {
    const p = i / STEPS;
    const at = `${(p * 100).toFixed(2)}%`;
    const a = pose(p);
    const swing = Math.cos((p - 0.02) * 2 * Math.PI);
    const rotate = (deg) => `${at}{transform:rotate(${deg.toFixed(2)}deg)}`;
    frames.hip += rotate(-a.hip);
    frames.knee += rotate(a.knee);
    frames.foot += rotate(a.hip - a.knee - a.foot);
    frames.arm += rotate(22 * swing); // opposite to the leg on the same side
    frames.fore += rotate(-24 + 10 * swing);
    const drop = height - Math.max(lowest(p), lowest(p + 0.5));
    frames.body += `${at}{transform:translateY(${drop.toFixed(2)}px)}`;
  }
  const css = Object.entries(frames)
    .map(([part, body]) => `@keyframes ${name}-${part}{${body}}`)
    .join('');
  const stride = (ankle(pose(0.1))[0] - ankle(pose(0.4))[0]) / 0.3;
  return { css, stride, height };
}

const SANTA = buildWalker('xsanta', { thigh: 23, shin: 22, foot: 5, heel: 5, toe: 13, amp: 1 });
const DEER = buildWalker('xdeer', { thigh: 20, shin: 19, foot: 3, heel: 2, toe: 4, amp: 0.75 });
const SANTA_CYCLE = 1.15;
const SPEED = SANTA.stride / SANTA_CYCLE; // drawing units per second
const DEER_CYCLE = DEER.stride / SPEED;
const SCENE_WIDTH = 360;
const SCENE_HEIGHT = 140;
const CSS = `${SANTA.css}${DEER.css}
@keyframes xscene-travel{from{transform:translateX(calc(-1 * var(--scene-w)))}to{transform:translateX(var(--lane-w))}}
@keyframes xscene-pom{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(8deg)}}
@media (prefers-reduced-motion:reduce){.xscene *{animation-play-state:paused!important}}`;

const anim = (name, seconds, phase = 0) => ({
  animation: `${name} ${seconds.toFixed(3)}s linear infinite`,
  animationDelay: `${(-phase * seconds).toFixed(3)}s`,
});

function SantaLeg({ phase, dark }) {
  const cloth = dark ? '#8f1414' : '#c81e1e';
  const boot = dark ? '#0b0b0d' : '#1b1b20';
  return (
    <g style={anim('xsanta-hip', SANTA_CYCLE, phase)}>
      <path d="M-7.5 -3 H7.5 L6 23 A6 6 0 0 1 -6 23 Z" fill={cloth} />
      <g transform="translate(0 23)">
        <g style={anim('xsanta-knee', SANTA_CYCLE, phase)}>
          <path d="M-6 0 A6 6 0 0 1 6 0 L5 12 H-5 Z" fill={cloth} />
          <path d="M-5.4 9 H5.4 L5 24 H-5 Z" fill={boot} />
          <rect x="-6.6" y="7" width="13.2" height="4.6" rx="2.3" fill={dark ? '#cfd4da' : '#fff'} />
          <g transform="translate(0 22)">
            <g style={anim('xsanta-foot', SANTA_CYCLE, phase)}>
              <path d="M-5 -3 H5 C7 -1 13 -1 13 3 V5 H-5 Z" fill={boot} />
            </g>
          </g>
        </g>
      </g>
    </g>
  );
}

function Santa() {
  return (
    <g transform={`translate(0 ${-SANTA.height})`}>
      <g style={anim('xsanta-body', SANTA_CYCLE)}>
        {/* Sack carried over the far shoulder */}
        <path d="M-10 -50 C-34 -54 -42 -30 -36 -14 C-32 -4 -14 -4 -9 -14 Z" fill="#8a5a2b" />
        <path d="M-30 -38 C-34 -28 -32 -18 -27 -11" fill="none" stroke="#6b431d" strokeWidth="1.6" />
        <g transform="translate(-3 -1)"><SantaLeg phase={0.5} dark /></g>
        <g transform="translate(1 0)"><SantaLeg phase={0} /></g>
        <path d="M-10 -47 C-19 -34 -20 -12 -17 7 H17 C22 -12 18 -34 9 -47 Z" fill="#d62424" />
        <path d="M9 -47 C18 -34 22 -12 17 7 H9 C13 -14 11 -32 4 -47 Z" fill="#b81b1b" />
        <rect x="-18.5" y="4" width="37" height="7" rx="3.5" fill="#fff" />
        <path d="M-19 -14 C-6 -10 8 -10 20 -14 V-8 C8 -4 -6 -4 -18.6 -8 Z" fill="#17171b" />
        <rect x="9" y="-13.6" width="8" height="7.4" rx="1.4" fill="none" stroke="#fbbf24" strokeWidth="1.8" />
        {/* Head */}
        <circle cx="4" cy="-57" r="10" fill="#f3c19d" />
        <path d="M-5 -58 C-8 -44 0 -33 10 -34 C18 -36 18 -48 14 -53 C9 -50 4 -52 1 -58 Z" fill="#fff" />
        <path d="M5 -52 C9 -55 14 -54 17 -51 C13 -48 8 -48 5 -52 Z" fill="#eef1f4" />
        <circle cx="14.6" cy="-56" r="2.6" fill="#e99a80" />
        <circle cx="9.6" cy="-60" r="1.3" fill="#2a1a12" />
        <path d="M7.4 -63 L12 -63.6" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        {/* Hat */}
        <path d="M-7 -63 C-7 -78 5 -83 11 -76 C13 -72 14 -68 14 -64 Z" fill="#d62424" />
        <g transform="translate(-1 -75)">
          <g style={{ ...anim('xscene-pom', SANTA_CYCLE / 2), animationTimingFunction: 'ease-in-out' }}>
            <path d="M7 -4 C-4 -9 -14 -2 -16 9 C-10 5 -5 6 -3 8 Z" fill="#c01c1c" />
            <circle cx="-16" cy="11" r="4" fill="#fff" />
          </g>
        </g>
        <rect x="-8.5" y="-67" width="24" height="6" rx="3" fill="#fff" />
        {/* Near arm swings opposite the near leg */}
        <g transform="translate(-2 -40)">
          <g style={anim('xsanta-arm', SANTA_CYCLE)}>
            <path d="M-6 -2 A6 6 0 0 1 6 -2 L5 17 A5 5 0 0 1 -5 17 Z" fill="#e23030" stroke="#a51616" strokeWidth="0.8" />
            <g transform="translate(0 17)">
              <g style={anim('xsanta-fore', SANTA_CYCLE)}>
                <path d="M-5 0 A5 5 0 0 1 5 0 L4.4 13 H-4.4 Z" fill="#e23030" />
                <rect x="-5.6" y="11" width="11.2" height="4.4" rx="2.2" fill="#fff" />
                <circle cy="19" r="5" fill="#1f5f35" />
              </g>
            </g>
          </g>
        </g>
      </g>
    </g>
  );
}

function DeerLeg({ x, phase, dark }) {
  const fur = dark ? '#6d441f' : '#94602f';
  return (
    <g transform={`translate(${x} ${-DEER.height})`}>
      <g style={anim('xdeer-hip', DEER_CYCLE, phase)}>
        <path d="M-6 -7 H6 L3 20 A3 3 0 0 1 -3 20 Z" fill={fur} />
        <g transform="translate(0 20)">
          <g style={anim('xdeer-knee', DEER_CYCLE, phase)}>
            <path d="M-3 0 A3 3 0 0 1 3 0 L2 19 H-2 Z" fill={fur} />
            <g transform="translate(0 19)">
              <g style={anim('xdeer-foot', DEER_CYCLE, phase)}>
                <path d="M-2.4 -1.5 H2.4 L4 3 H-2.4 Z" fill="#20140b" />
              </g>
            </g>
          </g>
        </g>
      </g>
    </g>
  );
}

function Reindeer() {
  return (
    <g>
      <DeerLeg x={-19} phase={0.5} dark />
      <DeerLeg x={21} phase={0.25} dark />
      <g style={anim('xdeer-body', DEER_CYCLE)}>
        <path d="M-33 -57 C-39 -60 -40 -54 -36 -50 Z" fill="#f2e3cf" />
        <path d="M-32 -54 C-30 -65 -8 -62 8 -62 C18 -62 24 -68 32 -84 L45 -80 C40 -62 36 -46 25 -40 C8 -34 -16 -36 -26 -39 C-32 -42 -33 -48 -32 -54 Z" fill="#a56b35" />
        <path d="M-22 -39 C-6 -35 12 -36 24 -41 C12 -44 -10 -44 -22 -39 Z" fill="#d9b48a" />
        <path d="M34 -90 L30 -98 L37 -93 Z" fill="#8a5628" />
        <path d="M33 -86 C35 -95 46 -96 52 -90 L62 -84 C65 -80 62 -76 57 -76 L44 -76 C37 -77 33 -80 33 -86 Z" fill="#a56b35" />
        <circle cx="63" cy="-82" r="3.6" fill="#ff2d2d" />
        <circle cx="47" cy="-88" r="1.5" fill="#1a0f08" />
        <path d="M39 -94 C34 -104 36 -112 30 -120 M35 -106 L26 -110 M36 -113 L42 -120 M43 -94 C44 -104 50 -108 50 -117 M47 -106 L56 -110" fill="none" stroke="#e6cfa8" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M27 -72 C31 -68 37 -66 42 -67" fill="none" stroke="#c81e1e" strokeWidth="4" />
        <circle cx="36" cy="-63" r="2.6" fill="#fbbf24" />
        <path d="M-2 -62 C-4 -54 -4 -44 -2 -37" fill="none" stroke="#c81e1e" strokeWidth="4" />
      </g>
      <DeerLeg x={-23} phase={0} />
      <DeerLeg x={17} phase={0.75} />
    </g>
  );
}

const GIFT_RATIO = { green: 723 / 539, red: 453 / 260, stack: 324 / 405, silver: 673 / 669 };

/** Photo gift standing on (x, y) inside the scene drawing. */
function GiftPhoto({ name, x, y, width }) {
  const height = width * GIFT_RATIO[name];
  return <image href={`/christmas/gift-${name}.webp`} x={x - width / 2} y={y - height} width={width} height={height} />;
}

function Sleigh() {
  return (
    <g>
      <GiftPhoto name="silver" x={34} y={-30} width={36} />
      <GiftPhoto name="red" x={82} y={-34} width={22} />
      <GiftPhoto name="green" x={60} y={-32} width={32} />
      <path d="M6 -66 C-2 -66 -4 -56 4 -52 C8 -34 14 -16 30 -14 H84 C102 -14 108 -30 104 -48 C98 -38 90 -38 80 -38 H34 C20 -40 18 -62 6 -66 Z" fill="#c81e1e" />
      <path d="M8 -52 C14 -40 20 -33 34 -33 H84 C94 -33 100 -36 103 -42" fill="none" stroke="#fbbf24" strokeWidth="2.6" />
      <path d="M34 -14 V-3 M80 -14 V-3" stroke="#b7791f" strokeWidth="3" />
      <path d="M8 -2 H94 C110 -2 116 -14 108 -20" fill="none" stroke="#fbbf24" strokeWidth="3.4" strokeLinecap="round" />
    </g>
  );
}

/** Full-width lane; `height` (`smallHeight` on phones) in px sets the scale of the figures. */
export default function ChristmasScene({ height = 64, smallHeight = height, start = 0.12, className = '' }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const laneHeight = width > 0 && width < 640 ? smallHeight : height;
  const scale = laneHeight / SCENE_HEIGHT;
  const sceneWidth = SCENE_WIDTH * scale;
  const distance = width + sceneWidth;
  const duration = distance / (SPEED * scale);
  const startAt = ((sceneWidth + width * start) / distance) * duration;

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`xscene pointer-events-none relative w-full overflow-hidden ${className}`}
      style={{ height: laneHeight }}
    >
      <style>{CSS}</style>
      {width > 0 && (
        <div
          className="absolute bottom-0 left-0"
          style={{
            '--scene-w': `${sceneWidth}px`,
            '--lane-w': `${width}px`,
            animation: `xscene-travel ${duration.toFixed(2)}s linear infinite`,
            animationDelay: `-${startAt.toFixed(2)}s`,
            willChange: 'transform',
          }}
        >
          <svg aria-hidden="true" width={sceneWidth} height={laneHeight} viewBox={`0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`} className="block">
            <g transform="translate(0 134)">
              <ellipse cx="60" cy="1" rx="56" ry="3" fill="#0f172a" opacity="0.18" />
              <ellipse cx="190" cy="1" rx="36" ry="3" fill="#0f172a" opacity="0.18" />
              <ellipse cx="318" cy="1" rx="22" ry="3" fill="#0f172a" opacity="0.2" />
              <g transform="translate(4 0)"><Sleigh /></g>
              <path d="M108 -36 C130 -34 160 -46 188 -48 M108 -44 C140 -48 180 -58 224 -64" fill="none" stroke="#7f1d1d" strokeWidth="1.8" />
              <g transform="translate(190 0)"><Reindeer /></g>
              <g transform="translate(318 0)"><Santa /></g>
            </g>
          </svg>
        </div>
      )}
    </div>
  );
}
