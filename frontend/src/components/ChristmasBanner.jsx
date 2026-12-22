import ChristmasScene from './ChristmasScene.jsx';

/** Greeting bar at the top of the app; the login page also shows the walking Santa strip. */
export default function ChristmasBanner({ showScene = false }) {
  return (
    <>
      <div className="christmas-shimmer relative bg-gradient-to-r from-[#166534] via-[#b91c1c] to-[#166534] text-white text-xs sm:text-sm py-2 px-4 flex flex-wrap items-center justify-center gap-2 sm:gap-3 overflow-hidden">
        <div aria-hidden="true" className="hidden sm:flex items-center gap-2 mr-1">
          <span className="christmas-light-dot h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_6px_#fcd34d]" />
          <span className="christmas-light-dot h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_6px_#6ee7b7]" />
          <span className="christmas-light-dot h-2 w-2 rounded-full bg-rose-300 shadow-[0_0_6px_#fda4af]" />
        </div>
        <span className="relative z-10">Season&apos;s Greetings from Applywizz Pantry! Check out Christmas Specials in Cafeteria.</span>
        <div aria-hidden="true" className="hidden sm:flex items-center gap-2 ml-1">
          <span className="christmas-light-dot h-2 w-2 rounded-full bg-rose-300 shadow-[0_0_6px_#fda4af]" />
          <span className="christmas-light-dot h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_6px_#6ee7b7]" />
          <span className="christmas-light-dot h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_6px_#fcd34d]" />
        </div>
      </div>
      {showScene && (
        <div className="relative bg-gradient-to-b from-[#0b1f3f] to-[#27507f]">
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-2.5 bg-gradient-to-b from-white to-slate-200" />
          <ChristmasScene height={72} smallHeight={48} />
        </div>
      )}
    </>
  );
}
