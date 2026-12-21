import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';

const SPARKLES = Array.from({ length: 24 }, (_, i) => {
  const angle = (i * 360) / 24;
  const rad = (angle * Math.PI) / 180;
  const radiusX = 95 + (i % 4) * 52;
  const radiusY = 110 + (i % 4) * 58;
  return {
    id: i,
    x: Math.cos(rad) * radiusX,
    y: Math.sin(rad) * radiusY,
    delay: (i % 6) * 0.08,
    size: 12 + (i % 4) * 5,
  };
});

function GoldSatinBow() {
  return (
    <svg
      viewBox="0 0 80 38"
      className="w-9 h-4.5 sm:w-10 sm:h-5 drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="bowGold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="45%" stopColor="#eab308" />
          <stop offset="100%" stopColor="#a16207" />
        </linearGradient>
        <linearGradient id="bowGoldDark" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#ca8a04" />
          <stop offset="100%" stopColor="#713f12" />
        </linearGradient>
      </defs>
      <path d="M36 22 L20 36 L27 36 L38 24 Z" fill="url(#bowGoldDark)" />
      <path d="M44 22 L60 36 L53 36 L42 24 Z" fill="url(#bowGoldDark)" />
      <path
        d="M38 19 C26 4, 8 6, 12 20 C15 28, 30 25, 38 21 Z"
        fill="url(#bowGold)"
        stroke="#fef9c3"
        strokeWidth="0.8"
      />
      <path
        d="M42 19 C54 4, 72 6, 68 20 C65 28, 50 25, 42 21 Z"
        fill="url(#bowGold)"
        stroke="#fef9c3"
        strokeWidth="0.8"
      />
      <rect
        x="34"
        y="14"
        width="12"
        height="11"
        rx="4"
        fill="url(#bowGold)"
        stroke="#fef9c3"
        strokeWidth="0.8"
      />
    </svg>
  );
}

export default function ChristmasGiftReveal({ enabled = false }) {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const autoCloseRef = useRef(null);

  const clearAutoClose = useCallback(() => {
    if (autoCloseRef.current) {
      clearTimeout(autoCloseRef.current);
      autoCloseRef.current = null;
    }
  }, []);

  const triggerReveal = useCallback(() => {
    clearAutoClose();
    setIsOpen(true);
    autoCloseRef.current = setTimeout(() => {
      setIsOpen(false);
      autoCloseRef.current = null;
    }, 3000);
  }, [clearAutoClose]);

  useEffect(() => {
    return () => clearAutoClose();
  }, [clearAutoClose]);

  if (!enabled) return null;

  function handleOverlayClick() {
    clearAutoClose();
    setIsOpen(false);
    navigate('/request');
  }

  return (
    <>
      {/* Small Hanging Pull-Cord Gift Box with Tap animation */}
      <div
        style={{
          perspective: '900px',
          opacity: isOpen ? 0 : 1,
          pointerEvents: isOpen ? 'none' : 'auto',
          transition: 'opacity 0.2s ease',
        }}
        className="absolute top-0.5 right-3 sm:right-6 z-30 flex flex-col items-center"
      >
        <div className="h-2 w-2 rounded-full border border-amber-400 bg-amber-100 shadow-sm z-30" />

        <button
          type="button"
          onClick={triggerReveal}
          aria-label="Tap for a Christmas surprise"
          title="Tap for a Christmas surprise"
          className="group relative flex flex-col items-center select-none cursor-pointer focus:outline-none bg-transparent border-0 p-0"
        >
          <motion.div
            animate={{ y: [0, 3, 0, 1.5, 0], rotate: [-3.5, 3.5, -3.5] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.94, y: 8 }}
            style={{ transformOrigin: 'top center' }}
            className="flex flex-col items-center"
          >
            {/* Braided golden pull cord */}
            <div
              className="w-0.5 sm:w-1 h-4 sm:h-5 rounded-full shadow-sm"
              style={{
                background:
                  'repeating-linear-gradient(135deg, #fde047 0px, #fde047 3px, #92400e 3px, #92400e 6px)',
              }}
            />
            <div className="h-1 w-2 rounded-full bg-amber-400 border border-amber-800 -mt-0.5 shadow" />

            {/* Two-part miniature gift box with pulsing golden halo */}
            <div className="relative flex flex-col items-center">
              <motion.div
                animate={{ scale: [0.95, 1.25, 0.95], opacity: [0.35, 0.75, 0.35] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                className="pointer-events-none absolute -inset-1.5 rounded-xl bg-amber-300/40 blur-sm"
              />

              <div className="relative z-20 flex flex-col items-center">
                <div className="-mb-1.5 z-10">
                  <GoldSatinBow />
                </div>
                <div
                  className="relative w-10 h-3 sm:w-11 sm:h-3.5 rounded-t-md shadow-[0_4px_10px_rgba(0,0,0,0.3)] overflow-hidden border-b-2 border-[#166534]"
                  style={{
                    background:
                      'linear-gradient(135deg, #ef4444 0%, #b91c1c 45%, #7f1d1d 100%)',
                  }}
                >
                  <div className="absolute inset-x-0 top-0 h-0.5 bg-white/25" />
                  <div
                    className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-2"
                    style={{
                      background:
                        'linear-gradient(90deg, #ca8a04 0%, #fef08a 45%, #eab308 100%)',
                    }}
                  />
                </div>
              </div>

              <div className="relative z-10 -mt-0.5 flex flex-col items-center">
                <div
                  className="relative w-9 h-7 sm:w-10 sm:h-8 rounded-b-lg shadow-[0_10px_18px_rgba(127,29,29,0.4)] overflow-hidden border border-amber-300/50"
                  style={{
                    background:
                      'linear-gradient(155deg, #dc2626 0%, #b91c1c 48%, #7f1d1d 100%)',
                  }}
                >
                  <div className="absolute inset-y-0 left-0 w-1.5 bg-white/10" />
                  <div className="absolute inset-y-0 right-0 w-1.5 bg-black/20" />
                  <div
                    className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-2"
                    style={{
                      background:
                        'linear-gradient(90deg, #ca8a04 0%, #fef08a 45%, #eab308 100%)',
                    }}
                  />
                  <div
                    className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-2 opacity-90"
                    style={{
                      background:
                        'linear-gradient(180deg, #fef08a 0%, #eab308 55%, #a16207 100%)',
                    }}
                  />
                  <span className="absolute top-1 left-1 text-[5px] text-amber-200/80">✦</span>
                  <span className="absolute bottom-1 right-1 text-[5px] text-amber-200/70">★</span>
                </div>
              </div>

              {/* Animated Tap cue */}
              <motion.span
                animate={{ y: [0, 3, 0], scale: [1, 1.08, 1] }}
                transition={{ duration: 1.3, repeat: Infinity, ease: 'easeInOut' }}
                className="mt-1 rounded-full bg-[#166534] px-2 py-0.5 text-[8px] sm:text-[9px] font-extrabold uppercase tracking-wider text-amber-200 shadow-md border border-amber-300/60"
              >
                Tap ✨
              </motion.span>
            </div>
          </motion.div>
        </button>
      </div>

      {/* Full-Screen Dark Fantasy Swiss Roll Reveal Overlay (portaled to body, unmounts cleanly after 3s) */}
      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.25 }}
            onClick={handleOverlayClick}
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 backdrop-blur-md overflow-hidden select-none cursor-pointer"
            style={{ perspective: '1200px' }}
          >
            {/* Warm Golden Full-Screen Spotlight */}
            <motion.div
              initial={{ scale: 0.2, opacity: 0 }}
              animate={{ scale: 1.2, opacity: 1 }}
              transition={{ duration: 0.45 }}
              className="pointer-events-none absolute h-[70vmin] w-[70vmin] rounded-full bg-amber-300/35 blur-3xl"
            />

            {/* Swirling Golden Sparkles Across Screen */}
            {SPARKLES.map((sp) => (
              <motion.span
                key={sp.id}
                initial={{ opacity: 0, x: '25vw', y: '-25vh', scale: 0 }}
                animate={{
                  opacity: [0, 1, 0.9, 0],
                  x: [0, sp.x * 0.7, sp.x * 1.25],
                  y: [0, sp.y * 0.8, sp.y * 1.25],
                  scale: [0.3, 1.35, 0.5],
                  rotate: [0, 220],
                }}
                transition={{
                  duration: 2.2,
                  delay: sp.delay,
                  repeat: Infinity,
                  repeatDelay: 0.2,
                }}
                style={{ fontSize: `${sp.size}px` }}
                className="pointer-events-none absolute text-amber-300 drop-shadow-[0_0_10px_#fde047]"
              >
                ✦
              </motion.span>
            ))}

            {/* Dark Fantasy Swiss Roll emerging from the top-right gift box into full-screen center */}
            <motion.div
              initial={{ x: '36vw', y: '-36vh', scale: 0.12, opacity: 0, rotateY: -90 }}
              animate={{
                x: 0,
                y: [-8, 8, -8],
                scale: 1,
                opacity: 1,
                rotateY: [-14, 14, -14],
              }}
              transition={{
                x: { duration: 0.55, type: 'spring', bounce: 0.3 },
                y: { duration: 2.4, repeat: Infinity, ease: 'easeInOut' },
                rotateY: { duration: 2.8, repeat: Infinity, ease: 'easeInOut' },
                scale: { duration: 0.55, type: 'spring', bounce: 0.3 },
                opacity: { duration: 0.28 },
              }}
              style={{ transformStyle: 'preserve-3d' }}
              className="relative z-10 flex flex-col items-center px-6"
            >
              <img
                src="/dark-fantasy-swiss-roll.png"
                alt="Sunfeast Dark Fantasy Swiss Roll"
                className="h-[58vh] sm:h-[68vh] w-auto max-w-[85vw] object-contain drop-shadow-[0_24px_48px_rgba(251,191,36,0.45)]"
              />
            </motion.div>
          </motion.div>,
          document.body
        )}
    </>
  );
}
