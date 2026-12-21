import { Outlet, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth.js';
import { exitImpersonation, logoutWhileImpersonating } from '../lib/impersonation.js';
import { supabase } from '../lib/supabase.js';
import { api } from '../lib/api.js';
import ImpersonationBanner from './ImpersonationBanner.jsx';
import HeaderNavigation from './HeaderNavigation.jsx';
import SupportTicketModal from './SupportTicketModal.jsx';
import ChristmasDecorations, { ChristmasStringLights } from './ChristmasDecorations.jsx';
import ChristmasGiftReveal from './ChristmasGiftReveal.jsx';

const navByRole = {
  facility_manager: [
    '/vendors',
    '/dashboard',
    '/daily-update',
    '/request',
    '/meals',
    '/my-meal-box',
    '/meal-items',
    '/meal-token-dashboard',
    '/orders',
    '/queue',
    '/available',
    '/bills',
    '/manual-purchases',
    '/settings',
  ],
  finance: [
    '/vendors',
    '/dashboard',
    '/finance',
    '/request',
    '/meals',
    '/my-meal-box',
    '/meal-reviews',
    '/orders',
    '/available',
    '/bills',
    '/bills/approve',
    '/manual-purchases',
    '/settings',
  ],
  leadership: [
    '/vendors',
    '/dashboard',
    '/daily-update',
    '/finance',
    '/request',
    '/meals',
    '/my-meal-box',
    '/meal-reviews',
    '/meal-items',
    '/meal-token-dashboard',
    '/vendor/meal-check-in',
    '/meal-attendance-report',
    '/meal-token-reconciliation',
    '/orders',
    '/queue',
    '/available',
    '/admin',
    '/reset-authenticator',
    '/bills',
    '/bills/approve',
    '/manual-purchases',
    '/reports',
    '/connections',
    '/email-announcements',
    '/settings',
  ],
  staff: ['/request', '/meals', '/my-meal-box', '/orders', '/settings'],
  admin: ['/vendors', '/available', '/request', '/vendor/meal-check-in', '/orders', '/settings'],
  office_boy: [
    '/vendors',
    '/request',
    '/meals',
    '/my-meal-box',
    '/meal-items',
    '/meal-token-dashboard',
    '/vendor/meal-check-in',
    '/orders',
    '/queue',
    '/bills',
    '/manual-purchases',
    '/settings',
  ],
  vendor: ['/vendor/meal-check-in'],
};

const labels = {
  '/vendors':'Vendors',
  '/dashboard': 'Dashboard',
  '/daily-update': 'Daily Update',
  '/finance': 'Finance',
  '/available': "What's Available",
  '/admin': 'Admin',
  '/vendor-finance': 'Vendor invoices',
  '/vendor-payments': 'Vendor payments',
  '/vendor-deliveries': 'Vendor deliveries',
  '/vendor-admin': 'Vendor businesses',
  '/vendor-schedule': 'Vendor allocation',
  '/reset-authenticator': 'Reset MFA',
  '/request': 'Cafeteria',
  '/meals': 'Meals',
  '/my-meal-box': 'My Meal Box',
  '/meal-reviews': 'Meal Reviews',
  '/meal-items': 'Served Items',
  '/meal-token-dashboard': 'Meal Tokens',
  '/vendor/meal-check-in': 'Vendor Check-in',
  '/meal-attendance-report': 'Attendance Reports',
  '/meal-token-reconciliation': 'Leftover Meal Tokens',
  '/orders': 'Orders',
  '/queue': 'Queue',
  '/bills': 'Bills',
  '/bills/approve': 'Verify Bills',
  '/reports': 'Insights',
  '/connections': 'Sync',
  '/email-announcements': 'Email Announcements',
  '/manual-purchases': 'Purchases',
  '/settings': 'Settings',
};

// display label for the role chip in the header
const roleDisplay = {
  leadership: 'Admin',
  facility_manager: 'Facility Manager',
  finance: 'Accounts',
  office_boy: 'Office Boy',
  admin: 'Admin',
  staff: 'Applywizzian',
  vendor: 'Vendor',
};

export default function Layout() {
  const { profile, isImpersonating } = useAuth();
  const navigate = useNavigate();
  const links = profile ? navByRole[profile.role] || ['/request'] : [];
  const [wallet, setWallet] = useState(null);
  const [card, setCard] = useState(null);
  const [uiTheme, setUiTheme] = useState('christmas');
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [exitBusy, setExitBusy] = useState(false);
  const hasCard = Boolean(card?.cafeteria_card_number || (card?.card_masked && !String(card.card_masked).includes('----')));
  function openMealReview() {
    window.dispatchEvent(new Event('open-meal-review'));
  }

  async function handleExitUserView() {
    if (exitBusy) return;
    setExitBusy(true);
    try {
      await exitImpersonation();
      navigate('/admin', { replace: true });
    } catch {
      navigate('/login', { replace: true });
    } finally {
      setExitBusy(false);
    }
  }

  async function handleHeaderSignOut() {
    if (exitBusy) return;
    setExitBusy(true);
    try {
      if (isImpersonating) {
        await logoutWhileImpersonating();
      } else {
        await supabase.auth.signOut();
      }
      navigate('/login', { replace: true });
    } catch {
      navigate('/login', { replace: true });
    } finally {
      setExitBusy(false);
    }
  }

  useEffect(() => {
    if (!profile?.id) return;
    api.tokensMe().then((d) => {
      setWallet(d?.wallet || d);
      setCard(d?.card || null);
    }).catch(() => {});
  }, [profile?.id]);

  useEffect(() => {
    const applyTheme = (theme) => {
      const normalized = theme === 'christmas' ? 'christmas' : 'default';
      setUiTheme(normalized);
      if (normalized === 'christmas') {
        document.documentElement.setAttribute('data-theme', 'christmas');
      } else {
        document.documentElement.removeAttribute('data-theme');
      }
    };

    if (profile?.id) {
      api.getUiTheme().then((d) => applyTheme(d?.theme)).catch(() => {});
    }

    const onThemeChange = (e) => applyTheme(e?.detail?.theme);
    window.addEventListener('snackify:theme-change', onThemeChange);
    return () => window.removeEventListener('snackify:theme-change', onThemeChange);
  }, [profile?.id]);

  const christmasLabel = (() => {
    const now = new Date();
    const xmas = new Date(now.getFullYear(), 11, 25);
    const diffDays = Math.ceil((xmas - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    if (diffDays === 0) return '🎅 Merry Christmas!';
    if (diffDays > 0 && diffDays <= 30) return `🎁 ${diffDays}d to Christmas`;
    return '🎄 Happy Holidays!';
  })();

  return (
    <div className="min-h-screen flex flex-col">
      <ChristmasDecorations enabled={uiTheme === 'christmas'} />
      <ImpersonationBanner />
      {uiTheme === 'christmas' && !bannerDismissed && (
        <div className="christmas-shimmer relative bg-gradient-to-r from-[#166534] via-[#b91c1c] to-[#166534] text-white text-xs sm:text-sm py-2 px-4 flex flex-wrap items-center justify-center gap-2 sm:gap-3 overflow-hidden">
          <span
            aria-hidden="true"
            className="christmas-sleigh pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-sm sm:text-base opacity-80"
          >
            🛷🦌✨
          </span>
          <div aria-hidden="true" className="hidden sm:flex items-center gap-2 mr-1">
            <span className="christmas-light-dot h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_6px_#fcd34d]" />
            <span className="christmas-light-dot h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_6px_#6ee7b7]" />
            <span className="christmas-light-dot h-2 w-2 rounded-full bg-rose-300 shadow-[0_0_6px_#fda4af]" />
          </div>
          <span className="relative z-10 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold">
            {christmasLabel}
          </span>
          <span className="relative z-10">Season&apos;s Greetings from Applywizz Pantry! Check out Christmas Specials in Cafeteria.</span>
          <div aria-hidden="true" className="hidden sm:flex items-center gap-2 ml-1">
            <span className="christmas-light-dot h-2 w-2 rounded-full bg-rose-300 shadow-[0_0_6px_#fda4af]" />
            <span className="christmas-light-dot h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_6px_#6ee7b7]" />
            <span className="christmas-light-dot h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_6px_#fcd34d]" />
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            className="relative z-10 text-white/80 hover:text-white text-xs underline ml-2"
            aria-label="Dismiss festive banner"
          >
            Dismiss
          </button>
        </div>
      )}
      <div className="sticky top-0 z-40">
        <HeaderNavigation
          links={links}
          labels={labels}
          profile={profile}
          roleLabel={roleDisplay[profile?.role] || profile?.role}
          wallet={wallet}
          card={card}
          hasCard={hasCard}
          isImpersonating={isImpersonating}
          exitBusy={exitBusy}
          onSupport={() => setTicketOpen(true)}
          onReview={openMealReview}
          onSignOut={isImpersonating ? handleExitUserView : handleHeaderSignOut}
          isChristmas={uiTheme === 'christmas'}
        />
        <div className="relative w-full">
          <ChristmasStringLights enabled={uiTheme === 'christmas'} />
          <ChristmasGiftReveal enabled={uiTheme === 'christmas'} />
        </div>
      </div>
      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-6">
        <Outlet />
      </main>
      <footer className="text-center text-xs text-slate-400 py-4">
        {uiTheme === 'christmas' ? '🎄 Applywizz Office Pantry · Happy Holidays ❄️' : 'Applywizz Office Pantry'}
      </footer>
      <SupportTicketModal open={ticketOpen} onClose={() => setTicketOpen(false)} />
    </div>
  );
}
