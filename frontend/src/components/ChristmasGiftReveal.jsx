import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import ChristmasScene from './ChristmasScene.jsx';

const REVEAL_MS = 8000;
const OPEN_AT = 1.1; // seconds: the box shakes first, then the lid comes off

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

// Position and size as multiples of the main gift's width.
const SIDE_GIFTS = [
  { name: 'silver', left: -1.42, width: 0.86 },
  { name: 'stack', left: 1.02, width: 0.92 },
  { name: 'red', left: 0.56, width: 0.56 },
];

function GiftOpening() {
  return (
    // --box is the gift width; everything else is placed relative to it.
    <div
      className="absolute bottom-[128px] left-1/2 h-0 w-0"
      style={{ '--box': 'min(26vh, 52vw)' }}
    >
      {/* Light bursting out as the lid opens */}
      <motion.div
        initial={{ opacity: 0, scale: 0.1 }}
        animate={{ opacity: [0, 1, 0.65], scale: [0.1, 1.15, 1] }}
        transition={{ delay: OPEN_AT, duration: 0.9 }}
        className="pointer-events-none absolute h-[90vmin] w-[90vmin] rounded-full"
        style={{
          left: '-45vmin',
          bottom: 'calc(var(--box) * 0.8 - 30vmin)',
          background: 'radial-gradient(circle, rgba(254,240,138,0.75) 0%, rgba(251,191,36,0.3) 38%, transparent 68%)',
        }}
      />

      <div
        className="absolute -bottom-3 h-7 rounded-full bg-slate-900/40 blur-md"
        style={{ left: 'calc(var(--box) * -0.5)', width: 'var(--box)' }}
      />
      <motion.div
        initial={{ y: '-60vh', rotate: 0 }}
        animate={{ y: 0, rotate: [0, 0, -5, 5, -6, 6, -3, 0] }}
        transition={{
          y: { type: 'spring', duration: 0.6, bounce: 0.35 },
          rotate: { duration: 0.7, delay: 0.4 },
        }}
        className="absolute bottom-0"
        style={{
          left: 'calc(var(--box) / -2)',
          width: 'var(--box)',
          height: 'calc(var(--box) * 1.341)',
          transformOrigin: 'bottom center',
        }}
      >
        {/* Dark opening, seen once the lid is off */}
        <svg aria-hidden="true" viewBox="0 0 539 723" className="absolute inset-0 h-full w-full">
          <path d="M6 308 L270 284 L533 302 L270 318 Z" fill="#1c2606" />
        </svg>

        {/* Chocolate: hidden behind the front wall until it rises */}
        <motion.div
          initial={{ y: '12vh', scale: 0.22, opacity: 0, rotate: 0 }}
          animate={{
            y: ['12vh', '12vh', '3vh', '0vh'],
            scale: [0.22, 0.22, 0.45, 1],
            opacity: [0, 1, 1, 1],
            rotate: [0, 0, -10, 0],
          }}
          transition={{ delay: OPEN_AT + 0.1, duration: 1.6, times: [0, 0.05, 0.45, 1], ease: 'easeOut' }}
          className="absolute left-1/2 h-[48vh] w-[60vw]"
          style={{ marginLeft: '-30vw', bottom: 'calc(var(--box) * 0.62)', transformOrigin: 'bottom center' }}
        >
          <motion.img
            src="/dark-fantasy-swiss-roll.png"
            alt="Sunfeast Dark Fantasy Swiss Roll"
            animate={{ y: [0, -10, 0], rotate: [-2, 2, -2] }}
            transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
            className="mx-auto h-full w-auto max-w-full object-contain drop-shadow-[0_16px_36px_rgba(251,191,36,0.55)]"
          />
        </motion.div>

        {/* Front of the box, then the lid: two halves of the same photo */}
        <img src="/christmas/gift-body.webp" alt="" className="absolute inset-0 h-full w-full" />
        <motion.img
          src="/christmas/gift-lid.webp"
          alt=""
          initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
          animate={{
            x: ['0%', '3%', '70%', '110%'],
            y: ['0%', '-14%', '-42%', '12%'],
            rotate: [0, -8, 60, 130],
            opacity: [1, 1, 1, 0],
          }}
          transition={{ delay: OPEN_AT, duration: 1.4, times: [0, 0.2, 0.55, 1], ease: 'easeOut' }}
          style={{ transformOrigin: '50% 28%' }}
          className="absolute inset-0 h-full w-full"
        />
      </motion.div>

      {/* Sparkles thrown out of the box */}
      {SPARKLES.map((sp) => (
        <motion.span
          key={sp.id}
          initial={{ opacity: 0, x: 0, y: 0, scale: 0 }}
          animate={{ opacity: [0, 1, 1, 0], x: sp.x * 1.2, y: sp.y - 160, scale: [0.3, 1.3, 0.6], rotate: 220 }}
          transition={{ duration: 1.8, delay: OPEN_AT + sp.delay, repeat: Infinity, repeatDelay: 0.4, ease: 'easeOut' }}
          style={{ fontSize: `${sp.size}px`, bottom: 'calc(var(--box) * 0.7)' }}
          className="pointer-events-none absolute text-amber-300 drop-shadow-[0_0_10px_#fde047]"
        >
          ✦
        </motion.span>
      ))}

      {/* More gifts around the box */}
      {SIDE_GIFTS.map((gift) => (
        <div
          key={gift.name}
          className="pointer-events-none absolute bottom-0"
          style={{ left: `calc(var(--box) * ${gift.left})`, width: `calc(var(--box) * ${gift.width})` }}
        >
          <div className="absolute inset-x-[4%] -bottom-[4%] h-[12%] rounded-full bg-slate-900/35 blur-md" />
          <img src={`/christmas/gift-${gift.name}.webp`} alt="" className="relative block w-full" />
        </div>
      ))}
    </div>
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
    }, REVEAL_MS);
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
        className="absolute top-0.5 right-6 sm:right-16 z-30 flex flex-col items-center"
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
            className="flex flex-col items-center outline-none"
          >
            {/* Braided golden pull cord */}
            <div
              className="w-0.5 sm:w-1 h-7 sm:h-14 rounded-full shadow-sm"
              style={{
                background:
                  'repeating-linear-gradient(135deg, #fde047 0px, #fde047 3px, #92400e 3px, #92400e 6px)',
              }}
            />
            <div className="h-1 w-2 rounded-full bg-amber-400 border border-amber-800 -mt-0.5 shadow" />

            {/* Two-part miniature gift box with pulsing golden halo */}
            <div className="relative flex origin-top flex-col sm:scale-125 items-center">
              <motion.div
                animate={{ scale: [0.95, 1.25, 0.95], opacity: [0.35, 0.75, 0.35] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                className="pointer-events-none absolute -inset-1.5 rounded-xl bg-amber-300/40 blur-sm"
              />

              <img
                src="/christmas/gift-hanging.webp"
                alt=""
                draggable="false"
                className="relative z-10 -mt-0.5 w-11 drop-shadow-[0_8px_12px_rgba(0,0,0,0.3)] sm:w-12"
              />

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

      {/* Tap reveal: the gift shakes, the lid flies off and the chocolate rises out */}
      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.25 }}
            onClick={handleOverlayClick}
            className="fixed inset-0 z-[9999] cursor-pointer select-none overflow-hidden bg-[#d5d8dc]/90 backdrop-blur-2xl"
          >
            <GiftOpening />
            <div className="absolute inset-x-0 bottom-0">
              <ChristmasScene height={120} start={0.05} />
            </div>
          </motion.div>,
          document.body
        )}
    </>
  );
}
