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
import ChristmasBanner from './ChristmasBanner.jsx';
import ChristmasScene from './ChristmasScene.jsx';
import { canManageUiTheme, saveUiTheme, useUiTheme } from '../lib/uiTheme.js';

const navByRole = {
  facility_manager: [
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
    '/settings',
  ],
  staff: ['/request', '/meals', '/my-meal-box', '/orders', '/settings'],
  admin: ['/available', '/request', '/vendor/meal-check-in', '/orders', '/settings'],
  office_boy: [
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
  '/dashboard': 'Dashboard',
  '/daily-update': 'Daily Update',
  '/finance': 'Finance',
  '/available': "What's Available",
  '/admin': 'Admin',
  '/reset-authenticator': 'Reset MFA',
  '/request': 'Cafeteria',
  '/meals': 'Meals',
  '/my-meal-box': 'My Meal Box',
  '/meal-reviews': 'Meal Reviews',
  '/meal-items': 'Served Items',
  '/meal-token-dashboard': 'Meal Tokens',
  '/vendor/meal-check-in': 'Vendor Check-in',
  '/meal-attendance-report': 'Attendance Reports',
  '/orders': 'Orders',
  '/queue': 'Queue',
  '/bills': 'Bills',
  '/bills/approve': 'Verify Bills',
  '/reports': 'Insights',
  '/connections': 'Sync',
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
  const uiTheme = useUiTheme();
  const [themeBusy, setThemeBusy] = useState(false);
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

  async function toggleTheme() {
    setThemeBusy(true);
    try {
      await saveUiTheme(uiTheme === 'christmas' ? 'default' : 'christmas');
    } catch (e) {
      alert(`Could not change the Christmas theme: ${e.message}`);
    } finally {
      setThemeBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <ChristmasDecorations enabled={uiTheme === 'christmas'} />
      {uiTheme !== 'christmas' && <ImpersonationBanner />}
      <div className={uiTheme === 'christmas' ? 'sticky top-0 z-40' : undefined}>
        {uiTheme === 'christmas' && <ImpersonationBanner />}
        {uiTheme === 'christmas' && <ChristmasBanner />}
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
          onToggleTheme={canManageUiTheme(profile) ? toggleTheme : undefined}
          themeBusy={themeBusy}
        />
        <div className="relative w-full">
          <ChristmasStringLights enabled={uiTheme === 'christmas'} />
          <ChristmasGiftReveal enabled={uiTheme === 'christmas'} />
        </div>
      </div>
      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-6">
        <Outlet />
      </main>
      <footer className={`text-center text-xs text-slate-400 ${uiTheme === 'christmas' ? 'pt-4 pb-28' : 'py-4'}`}>
        {uiTheme === 'christmas' ? '🎄 Applywizz Office Pantry · Happy Holidays ❄️' : 'Applywizz Office Pantry'}
        {uiTheme === 'christmas' && (
          <a href="/christmas/CREDITS.txt" target="_blank" rel="noreferrer" className="ml-2 underline">
            Gift photo credits
          </a>
        )}
      </footer>
      {uiTheme === 'christmas' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30">
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-3 bg-gradient-to-b from-white to-[#c7d7ee] shadow-[0_-1px_4px_rgba(30,58,95,0.25)]" />
          <ChristmasScene height={92} smallHeight={64} start={0.05} />
        </div>
      )}
      <SupportTicketModal open={ticketOpen} onClose={() => setTicketOpen(false)} />
    </div>
  );
}
