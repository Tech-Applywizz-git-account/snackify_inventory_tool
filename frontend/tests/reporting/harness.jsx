import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import '../../src/index.css';
import { supabase } from '../../src/lib/supabase.js';
import MealAttendanceReportPage from '../../src/pages/MealAttendanceReport.jsx';

// Exercise the real report page/API client with mocked HTTP and a local test session.
supabase.auth.getSession = async () => ({ data: { session: { access_token: 'test-report-token' } } });

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/meal-attendance-report" element={<MealAttendanceReportPage />} />
      <Route path="/admin" element={<div>Admin fallback</div>} />
    </Routes>
  </BrowserRouter>
);
