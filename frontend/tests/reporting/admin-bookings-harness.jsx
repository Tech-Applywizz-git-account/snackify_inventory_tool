import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import AdminMealBookings from '../../src/components/AdminMealBookings.jsx';
import { supabase } from '../../src/lib/supabase.js';

supabase.auth.getSession = async () => ({ data: { session: { access_token: 'test-admin-token' } } });
function Harness() {
  const [date, setDate] = useState('2026-11-20');
  const [changes, setChanges] = useState(0);
  return <main className="mx-auto max-w-5xl p-3"><button type="button" onClick={() => setDate('2026-11-23')}>Select Monday</button><p>Summary refreshes: {changes}</p><AdminMealBookings key={date} date={date} onChanged={() => setChanges((value) => value + 1)} /></main>;
}
createRoot(document.getElementById('root')).render(<Harness />);
