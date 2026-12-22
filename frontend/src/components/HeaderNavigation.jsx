import { ChevronDown, Headphones, LogOut, Menu, MessageSquare, Settings, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import SnackCoin from './SnackCoin.jsx';

const GROUPS = [
  {
    name: 'Meals',
    paths: [
      '/request',
      '/meals',
      '/my-meal-box',
      '/meal-reviews',
      '/meal-items',
      '/meal-token-dashboard',
      '/vendor/meal-check-in',
    ],
  },
  { name: 'Operations', paths: ['/orders', '/queue', '/available'] },
  { name: 'Finance', paths: ['/finance', '/bills', '/bills/approve', '/manual-purchases'] },
  { name: 'Reports', paths: ['/daily-update', '/meal-attendance-report', '/reports'] },
  { name: 'Admin', paths: ['/admin', '/reset-authenticator', '/connections'] },
];

const navLinkClass = ({ isActive }) =>
  `block rounded-lg px-3 py-2.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${isActive ? 'bg-brand/10 font-semibold text-brand' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-950'}`;

export default function HeaderNavigation({
  links,
  labels,
  profile,
  roleLabel,
  wallet,
  card,
  hasCard,
  isImpersonating,
  exitBusy,
  onSupport,
  onReview,
  onSignOut,
  isChristmas = false,
  onToggleTheme,
  themeBusy = false,
}) {
  const location = useLocation();
  const root = useRef(null);
  const buttons = useRef({});
  const panels = useRef({});
  const mobileButton = useRef(null);
  const [open, setOpen] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileGroup, setMobileGroup] = useState(null);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);
  const allowed = new Set(links);
  const groups = GROUPS.map((group) => ({
    ...group,
    paths: group.paths.filter((path) => allowed.has(path)),
  })).filter((group) => group.paths.length);
  const grouped = new Set(GROUPS.flatMap((group) => group.paths));
  const remaining = links.filter(
    (path) => !grouped.has(path) && !['/dashboard', '/settings'].includes(path)
  );
  if (remaining.length) groups.push({ name: 'More', paths: remaining });
  const activePath = links
    .filter((path) => location.pathname === path || location.pathname.startsWith(`${path}/`))
    .sort((a, b) => b.length - a.length)[0];
  const activeGroup = groups.find((group) => group.paths.includes(activePath))?.name;

  // biome-ignore lint/correctness/useExhaustiveDependencies: Route changes must close every navigation disclosure.
  useEffect(() => {
    setOpen(null);
    setMobileOpen(false);
    setMobileGroup(null);
  }, [location.pathname, location.search, location.hash]);
  useEffect(() => {
    function closeOutside(event) {
      if (root.current && !root.current.contains(event.target)) {
        setOpen(null);
        setMobileOpen(false);
      }
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);
  useEffect(() => {
    setAlreadyReviewed(Boolean(window.__mealReviewStatus?.already_reviewed));
    function onReviewStatus(event) {
      setAlreadyReviewed(Boolean(event.detail?.already_reviewed));
    }
    window.addEventListener('meal-review-status', onReviewStatus);
    return () => window.removeEventListener('meal-review-status', onReviewStatus);
  }, []);

  function toggleGroup(name) {
    setOpen((current) => (current === name ? null : name));
    setMobileOpen(false);
  }
  function openWithKeyboard(event, name) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    setOpen(name);
    setMobileOpen(false);
    const last = event.key === 'ArrowUp';
    requestAnimationFrame(() => {
      const targets = panels.current[name]?.querySelectorAll('a, button:not(:disabled)');
      targets?.[last ? targets.length - 1 : 0]?.focus();
    });
  }
  function closeOnEscape(event) {
    if (event.key !== 'Escape') return;
    const target = mobileOpen ? mobileButton.current : buttons.current[open];
    setOpen(null);
    setMobileOpen(false);
    target?.focus();
  }
  function runAction(action) {
    setOpen(null);
    setMobileOpen(false);
    action();
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape from nested disclosures is handled at the header boundary.
    <header
      ref={root}
      onKeyDown={closeOnEscape}
      className={`relative z-40 border-b bg-white ${isChristmas ? 'border-red-200/80' : 'border-slate-200'}`}
    >
      <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-2 px-3 py-3 min-[400px]:gap-3 sm:gap-4 sm:px-6">
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-lg font-bold text-white">
            A
            {isChristmas && (
              <span aria-hidden="true" className="absolute -top-2 -right-2 text-xs leading-none drop-shadow-sm">
                🎅
              </span>
            )}
          </div>
          {/* Phones: the title and icons drop out step by step so the row never overflows */}
          <span className="hidden font-semibold tracking-tight text-slate-950 min-[375px]:inline sm:hidden">
            {isChristmas && <span className="hidden min-[430px]:inline">🎄 </span>}
            Pantry
          </span>
          <span className="hidden whitespace-nowrap font-semibold tracking-tight text-slate-950 sm:block">
            {isChristmas ? '🎄 Applywizz Pantry' : 'Applywizz Pantry'}
          </span>
        </div>

        <nav aria-label="Main navigation" className="hidden items-center gap-1 xl:flex">
          {allowed.has('/dashboard') && (
            <NavLink
              to="/dashboard"
              end
              className={({ isActive }) =>
                `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-brand text-white' : 'text-slate-600 hover:bg-slate-50'}`
              }
            >
              Dashboard
            </NavLink>
          )}
          {groups.map((group) => (
            <div key={group.name} className="relative">
              <button
                type="button"
                ref={(node) => {
                  buttons.current[group.name] = node;
                }}
                aria-expanded={open === group.name}
                aria-controls={`header-${group.name}-links`}
                data-active={activeGroup === group.name ? 'true' : 'false'}
                onClick={() => toggleGroup(group.name)}
                onKeyDown={(event) => openWithKeyboard(event, group.name)}
                className={`inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${activeGroup === group.name || open === group.name ? 'bg-brand/10 text-brand' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-950'}`}
              >
                {group.name}
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {open === group.name && (
                <div
                  id={`header-${group.name}-links`}
                  ref={(node) => {
                    panels.current[group.name] = node;
                  }}
                  className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-xl shadow-slate-900/10"
                >
                  <p className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {group.name}
                  </p>
                  {group.paths.map((path) => (
                    <NavLink
                      key={path}
                      to={path}
                      end
                      className={navLinkClass}
                      onClick={() => setOpen(null)}
                    >
                      {labels[path] || path}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 min-[400px]:gap-2 sm:gap-3">
          {wallet?.balance != null && (
            <div
              role="status"
              aria-label={`Wallet balance: ${wallet.balance} coins`}
              className="flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-800"
            >
              <SnackCoin size={14} />
              {wallet.balance}
            </div>
          )}
          {profile?.role !== 'vendor' && onReview && (
            <button
              type="button"
              onClick={onReview}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-brand px-3 py-2 text-sm font-bold text-white transition-colors hover:bg-brand/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <MessageSquare size={16} aria-hidden="true" className="hidden min-[400px]:block" />
              <span className="hidden sm:inline">{alreadyReviewed ? 'View review' : 'Review'}</span>
              <span className="sm:hidden">{alreadyReviewed ? 'View' : 'Review'}</span>
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              ref={(node) => {
                buttons.current.Account = node;
              }}
              aria-label="Account menu"
              aria-expanded={open === 'Account'}
              aria-controls="header-account-panel"
              onClick={() => toggleGroup('Account')}
              onKeyDown={(event) => openWithKeyboard(event, 'Account')}
              className="flex min-h-10 items-center gap-2 rounded-lg p-1 text-left hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-brand/20 bg-brand/10 text-sm font-bold text-brand">
                {(profile?.preferred_name || profile?.full_name || '?').charAt(0).toUpperCase()}
              </span>
              <span className="hidden max-w-28 text-xs xl:block">
                <span className="block truncate font-semibold text-slate-800">
                  {profile?.preferred_name || profile?.full_name || 'Account'}
                </span>
                <span className="block text-slate-500">{roleLabel}</span>
              </span>
              <ChevronDown
                size={14}
                className="hidden text-slate-400 sm:block"
                aria-hidden="true"
              />
            </button>
            {open === 'Account' && (
              <div
                id="header-account-panel"
                ref={(node) => {
                  panels.current.Account = node;
                }}
                className="absolute right-0 top-full z-50 mt-3 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-slate-200 bg-white p-2 shadow-xl shadow-slate-900/10"
              >
                <div className="border-b border-slate-100 px-3 pb-3 pt-2">
                  <p className="break-words text-sm font-semibold text-slate-900">
                    {profile?.preferred_name || profile?.full_name || 'Account'}
                  </p>
                  <p className="mt-0.5 break-all text-xs text-slate-500">{profile?.email}</p>
                  <p className="mt-1 text-xs text-slate-500">{roleLabel}</p>
                  {card?.card_masked && (
                    <p className="mt-2 font-mono text-xs text-slate-600">{card.card_masked}</p>
                  )}
                </div>
                {allowed.has('/settings') && (
                  <NavLink
                    to="/settings"
                    end
                    onClick={() => setOpen(null)}
                    className={({ isActive }) =>
                      `${navLinkClass({ isActive })} mt-1 flex items-center gap-2`
                    }
                  >
                    <Settings size={16} aria-hidden="true" />
                    Settings
                  </NavLink>
                )}
                {profile?.role !== 'vendor' && (
                  <button
                    type="button"
                    onClick={() => runAction(onReview)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-slate-600 hover:bg-slate-50"
                  >
                    <MessageSquare size={16} aria-hidden="true" />
                    {alreadyReviewed ? 'View meal review' : 'Review latest meal'}
                  </button>
                )}
                {!hasCard && profile?.id && (
                  <button
                    type="button"
                    onClick={() => runAction(onSupport)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-slate-600 hover:bg-slate-50"
                  >
                    <Headphones size={16} aria-hidden="true" />
                    Support
                  </button>
                )}
                {onToggleTheme && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isChristmas}
                    disabled={themeBusy}
                    onClick={onToggleTheme}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <span aria-hidden="true" className="w-4 text-center leading-none">🎄</span>
                    <span className="flex-1">Christmas theme</span>
                    <span aria-hidden="true" className={`relative h-5 w-9 rounded-full transition-colors ${isChristmas ? 'bg-brand' : 'bg-slate-300'}`}>
                      <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${isChristmas ? 'translate-x-4' : ''}`} />
                    </span>
                  </button>
                )}
                <div className="mt-1 border-t border-slate-100 pt-1">
                  <button
                    type="button"
                    disabled={exitBusy}
                    onClick={() => runAction(onSignOut)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <LogOut size={16} aria-hidden="true" />
                    {exitBusy ? 'Please wait…' : isImpersonating ? 'Exit user view' : 'Sign out'}
                  </button>
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            ref={mobileButton}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            aria-controls="header-mobile-links"
            onClick={() => {
              setMobileOpen((current) => !current);
              setMobileGroup(activeGroup || null);
              setOpen(null);
            }}
            className="grid h-10 w-10 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 xl:hidden"
          >
            {mobileOpen ? (
              <X size={20} aria-hidden="true" />
            ) : (
              <Menu size={20} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          id="header-mobile-links"
          aria-label="Mobile navigation"
          className="max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain border-t border-slate-100 px-3 py-3 sm:px-6 xl:hidden"
        >
          {allowed.has('/dashboard') && (
            <NavLink
              to="/dashboard"
              end
              className={navLinkClass}
              onClick={() => setMobileOpen(false)}
            >
              Dashboard
            </NavLink>
          )}
          {groups.map((group) => (
            <div key={group.name} className="border-b border-slate-100 last:border-0">
              <button
                type="button"
                aria-expanded={mobileGroup === group.name}
                aria-controls={`mobile-${group.name}-links`}
                onClick={() =>
                  setMobileGroup((current) => (current === group.name ? null : group.name))
                }
                className={`flex min-h-12 w-full items-center justify-between rounded-lg px-3 text-left text-sm font-semibold ${activeGroup === group.name ? 'text-brand' : 'text-slate-700'}`}
              >
                {group.name}
                <ChevronDown size={16} aria-hidden="true" />
              </button>
              {mobileGroup === group.name && (
                <div id={`mobile-${group.name}-links`} className="pb-2 pl-3">
                  {group.paths.map((path) => (
                    <NavLink
                      key={path}
                      to={path}
                      end
                      className={navLinkClass}
                      onClick={() => setMobileOpen(false)}
                    >
                      {labels[path] || path}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>
      )}
    </header>
  );
}
