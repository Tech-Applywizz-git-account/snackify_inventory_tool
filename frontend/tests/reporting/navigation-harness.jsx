import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import '../../src/index.css';
import Layout from '../../src/components/Layout.jsx';
import { supabase } from '../../src/lib/supabase.js';

window.__reviewEvents = 0;
window.__signOutCalls = 0;
window.addEventListener('open-meal-review', () => { window.__reviewEvents += 1; });
supabase.auth.getSession = async () => ({ data: { session: { access_token: 'navigation-test-token' } } });
supabase.auth.signOut = async () => { window.__signOutCalls += 1; return { error: null }; };
function Content() { return <h1 className="text-2xl font-semibold text-slate-900">Page {useLocation().pathname}</h1>; }
createRoot(document.getElementById('root')).render(
  <BrowserRouter><Routes><Route element={<Layout />}><Route path="*" element={<Content />} /></Route></Routes></BrowserRouter>
);
