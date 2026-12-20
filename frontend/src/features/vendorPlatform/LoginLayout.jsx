import {motion} from 'framer-motion';
import {Link} from 'react-router-dom';
const fade = (delay = 0) => ({
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.5, delay, ease: 'easeOut' } },
});

const FEATURES = [
  {
    icon: '⚡',
    title: '5-sec ordering',
    desc: 'One tap. Confirmed. On its way.',
    accent: '#2C76FF',
  },
  {
    icon: '📍',
    title: 'Live tracking',
    desc: 'Watch your order move in real time.',
    accent: '#29FE29',
  },
  {
    icon: '🍱',
    title: 'Meal booking',
    desc: 'Book veg or non-veg lunch ahead.',
    accent: '#2C76FF',
  },
  {
    icon: '🤖',
    title: 'AI reminders',
    desc: "Nudged by AI when it's chai time.",
    accent: '#29FE29',
  },
];

const STATS = [
  { value: '🚀', label: 'Desk delivery', color: '#2C76FF' },
  { value: '🏃', label: 'Self pickup', color: '#29FE29' },
  { value: '✌️', label: 'Zero queue', color: '#ffffff' },
];

const VENDOR_STATS=[{value:'🍱',label:'Meal counts',color:'#2C76FF'},{value:'🚚',label:'Services',color:'#29FE29'},{value:'📄',label:'Invoices',color:'#2C76FF'}];
const VENDOR_FEATURES=[{icon:'🍱',title:'Published counts',desc:'Review and respond to your assigned services.',accent:'#2C76FF'},{icon:'🚚',title:'Service progress',desc:'Update preparation and dispatch.',accent:'#29FE29'},{icon:'📄',title:'Your invoices',desc:'Submit invoices and follow their review.',accent:'#2C76FF'},{icon:'₹',title:'Payment statements',desc:'Review payments and outstanding balances.',accent:'#29FE29'}];
export function LoginTypeLink({vendor=false,to=vendor?'/login':'/vendor/login',onClick}){return <p className="mt-6 border-t border-white/10 pt-5 text-center text-sm text-white/60">{vendor?'Are you an employee? ':'Are you a vendor? '}<Link to={to} onClick={onClick} className="font-semibold text-blue-300 underline underline-offset-4 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-300">{vendor?'Employee sign in':'Vendor sign in'}</Link></p>;}
export function LoginLayout({children,vendor=false,switchTo,onSwitch}){return (
    <div
      className="min-h-[100dvh] flex flex-col relative overflow-hidden"
      style={{
        fontFamily: "'Noto Sans', 'Inter', system-ui, sans-serif",
        background: 'linear-gradient(160deg, #0d1117 0%, #0a0e18 60%, #080c14 100%)',
      }}
    >
      {/* ── Subtle brand-colored ambient glows ── */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div
          className="absolute -top-60 -left-60 w-[700px] h-[700px] rounded-full opacity-[0.04]"
          style={{ background: 'radial-gradient(circle, #2C76FF, transparent 70%)' }}
        />
        <div
          className="absolute -bottom-60 -right-40 w-[600px] h-[600px] rounded-full opacity-[0.04]"
          style={{ background: 'radial-gradient(circle, #29FE29, transparent 70%)' }}
        />
      </div>

      {/* ── Header — real logo, no text duplication ── */}
      <motion.header
        className="relative z-10 px-5 sm:px-10 lg:px-16 py-4 flex items-center justify-between shrink-0"
        {...fade(0)}
      >
        {/* Logo image only — no text beside it, logo already has APPLY WIZZ in it */}
        <Link to="/" aria-label="ApplyWizz home" className="bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-2.5 flex items-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
          <img src="/logo-icon.png" alt="ApplyWizz" className="h-7 object-contain" />
          <span
            className="text-white font-black text-xs tracking-widest hidden sm:block"
            style={{ fontFamily: "'Space Grotesk', sans-serif" }}
          >
            APPLY WIZZ
          </span>
        </Link>

        <div
          className="flex items-center gap-2 border px-3 py-1.5 rounded-full"
          style={{ background: 'rgba(41,254,41,0.05)', borderColor: 'rgba(41,254,41,0.15)' }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full animate-pulse"
            style={{ background: '#29FE29' }}
          />
          <span className="text-[11px] font-medium" style={{ color: 'rgba(41,254,41,0.7)' }}>
            Pantry Online
          </span>
        </div>
      </motion.header>

      {/* ── Main ── */}
      <main className="relative z-10 flex-1 flex items-center">
        <div className="w-full max-w-7xl mx-auto px-5 sm:px-10 lg:px-16 py-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            {/* ── LEFT — Logo hero + content ── */}
            <div className="order-2 lg:order-1">
              {/* Logo hero card — the star of the show */}
              <motion.div {...fade(0.1)} className="mb-8">
                <div className="inline-flex items-center">
                  <img src="/logo-icon.png" alt="ApplyWizz" className="h-14 object-contain" />
                  <span
                    className="text-white font-black text-xl tracking-widest ml-3"
                    style={{ fontFamily: "'Space Grotesk', sans-serif" }}
                  >
                    APPLY WIZZ
                  </span>
                </div>
              </motion.div>

              {/* Headline */}
              <motion.h1
                {...fade(0.2)}
                className="text-4xl sm:text-5xl font-extrabold text-white leading-[1.08] tracking-tight mb-4"
              >
                {vendor?'Your business.':'Skip the queue.'}
                <br />
                {vendor?'One ':'Not the '}
                <span
                  style={{
                    color: '#29FE29',
                    fontFamily: "'Playfair Display', serif",
                    fontStyle: 'italic',
                  }}
                >
                  {vendor?'workspace.':'snack.'}
                </span>
              </motion.h1>

              <motion.p
                {...fade(0.3)}
                className="text-white/40 text-sm sm:text-base leading-relaxed mb-8 max-w-md"
              >
                {vendor?'Review meal counts, update service progress and follow invoices and payments with your invited business account.':'Order to your desk or walk in and skip the queue — your call, zero crowd.'}
              </motion.p>

              {/* Stats row */}
              <motion.div
                {...fade(0.35)}
                className="flex items-center gap-px rounded-2xl overflow-hidden border mb-8"
                style={{
                  borderColor: 'rgba(255,255,255,0.07)',
                  background: 'rgba(255,255,255,0.025)',
                }}
              >
                {(vendor?VENDOR_STATS:STATS).map(({ value, label, color }, i) => (
                  <div
                    key={label}
                    className="flex-1 text-center py-4 px-3"
                    style={{
                      borderRight:
                        i < STATS.length - 1 ? '1px solid rgba(255,255,255,0.06)' : 'none',
                    }}
                  >
                    <p
                      className="text-lg sm:text-xl font-extrabold"
                      style={{ color, fontFamily: "'Space Grotesk', sans-serif" }}
                    >
                      {value}
                    </p>
                    <p className="text-[10px] text-white/60 uppercase tracking-wider mt-1">
                      {label}
                    </p>
                  </div>
                ))}
              </motion.div>

              {/* Feature cards — blue/green alternating matching logo */}
              <div className="grid grid-cols-2 gap-3">
                {(vendor?VENDOR_FEATURES:FEATURES).map(({ icon, title, desc, accent }, i) => (
                  <motion.div
                    key={title}
                    {...fade(0.4 + i * 0.07)}
                    className="rounded-2xl p-4 border transition-all duration-300 hover:scale-[1.02]"
                    style={{
                      background: `${accent}08`,
                      borderColor: `${accent}20`,
                    }}
                  >
                    <span className="text-xl block mb-2">{icon}</span>
                    <p
                      className="text-white/80 text-xs font-bold mb-1"
                      style={{ fontFamily: "'Space Grotesk', sans-serif" }}
                    >
                      {title}
                    </p>
                    <p className="text-white/30 text-[11px] leading-relaxed">{desc}</p>
                  </motion.div>
                ))}
              </div>
            </div>

            {/* ── RIGHT — Login form ── */}
            <div className="order-1 lg:order-2 flex justify-center lg:justify-end">
              <div className="w-full max-w-[390px]">
                {/* Logo above form — prominent placement */}
                <motion.div {...fade(0.15)} className="flex justify-center mb-5">
                  <div
                    className="flex items-center gap-3 px-5 py-3 rounded-2xl border"
                    style={{
                      background: 'rgba(255,255,255,0.03)',
                      borderColor: 'rgba(255,255,255,0.08)',
                    }}
                  >
                    <div className="flex items-center gap-2 justify-center">
                      <img src="/logo-icon.png" alt="ApplyWizz" className="h-8 object-contain" />
                      <span
                        className="text-white font-black text-sm tracking-widest"
                        style={{ fontFamily: "'Space Grotesk', sans-serif" }}
                      >
                        APPLY WIZZ
                      </span>
                    </div>
                  </div>
                </motion.div>

                {/* Auth card */}
                <motion.div
                  {...fade(0.25)}
                  className="rounded-3xl border p-6 sm:p-7"
                  style={{
                    background: 'rgba(255,255,255,0.03)',
                    borderColor: 'rgba(255,255,255,0.08)',
                  }}
                >
{children}
                  <LoginTypeLink vendor={vendor} to={switchTo} onClick={onSwitch} />
                </motion.div>

                <motion.p {...fade(0.6)} className="text-center text-[11px] text-white/10 mt-4">
                  Built with ❤️ for the people who build ApplyWizz
                </motion.p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
);}
