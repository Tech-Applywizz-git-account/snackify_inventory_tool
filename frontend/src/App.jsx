import {VendorNavigationProvider} from './features/vendorPlatform/VendorNavigationProvider.jsx';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AccessChooser, AppEntry, VendorRecovery, EmployeeEntry } from './features/vendorPlatform/Entry.jsx';
import { vendorClient } from './features/vendorPlatform/client.js';
import InactivityLock from './components/InactivityLock.jsx';
import Layout from './components/Layout.jsx';
import MealReviewGate from './components/MealReviewPopup.jsx';
import { AuthProvider, useAuth } from './hooks/useAuth.js';
import { supabase } from './lib/supabase.js';
import AdminPage from './pages/Admin.jsx';
import MfaResetPage from './pages/MfaReset.jsx';
import AuditLogPage from './pages/AuditLog.jsx';
import BillApprovalPage from './pages/BillApproval.jsx';
import BillUploadPage from './pages/BillUpload.jsx';
import CafeteriaPage from './pages/Cafeteria.jsx';
import ConfirmVendorPage from './pages/ConfirmVendor.jsx';
import ConnectionsPage from './pages/Connections.jsx';
import DailyUpdatePage from './pages/DailyUpdate.jsx';
import DashboardPage from './pages/Dashboard.jsx';
import FinancePage from './pages/Finance.jsx';
import LiveTrackingPage from './pages/LiveTracking.jsx';
import LoginPage from './pages/Login.jsx';
import GuestPage from './pages/Guest.jsx';
import ManualPurchasesPage from './pages/ManualPurchases.jsx';
import EmailAnnouncements from './pages/EmailAnnouncements.jsx';
import MealTokenReconciliation from './pages/MealTokenReconciliation.jsx';
import MealAttendanceReportPage from './pages/MealAttendanceReport.jsx';
import MealBookingPage from './pages/MealBooking.jsx';
import MealHistoryPage from './pages/MealHistory.jsx';
import MealReviewsPage from './pages/MealReviews.jsx';
import MealServedItemsPage from './pages/MealServedItems.jsx';
import MealTokenDashboardPage from './pages/MealTokenDashboard.jsx';
import MyMealBoxPage from './pages/MyMealBox.jsx';
import OnboardingPage from './pages/Onboarding.jsx';
import OrderHistoryPage from './pages/OrderHistory.jsx';
import PreferencesPage from './pages/Preferences.jsx';
import RequestQueuePage from './pages/RequestQueue.jsx';
import StaffViewPage from './pages/StaffView.jsx';

const VendorV2WorkspacePage = lazy(() => import('./features/vendorPlatform/v2/WorkspacePages.jsx'));
const VendorV2StaffPage = lazy(() => import('./features/vendorPlatform/v2/Pages.jsx'));
const VendorLoginPage = lazy(() => import('./features/vendorPlatform/Pages.jsx').then(m => ({ default: m.VendorLoginPage })));
const VendorAcceptPage = lazy(() => import('./features/vendorPlatform/Pages.jsx').then(m => ({ default: m.VendorAcceptPage })));

const VendorMealCheckinPage = lazy(() => import('./features/mealCheckin/VendorMealCheckinPage.jsx'));

function Protected({ children, allow, allowAal1Roles = [] }) {
  const { session, profile, profileLoading, loading, aal, isImpersonating } = useAuth();
  if (loading) return <div className="p-8 text-slate-500">Loading...</div>;
  if (!session) return <Navigate to="/login" replace />;
  if (session.user.app_metadata?.vendor_platform === true) return <Navigate to="/vendor" replace />;
  if (profileLoading) return <div className="p-8 text-slate-500">Loading...</div>;
  // Require MFA (AAL2). Leadership must complete TOTP — password alone is not enough.
  // Impersonation / vendor / guest may use allowAal1Roles.
  if (
    !isImpersonating &&
    aal !== 'aal2' &&
    !allowAal1Roles.includes(profile?.role)
  ) return <Navigate to="/login" replace />;
  if (allow && profile && !allow.includes(profile.role)) {
    return <div className="p-8 text-rose-600">Access denied for role: {profile.role}</div>;
  }
  return children;
}

/** Redirect to the right home page based on role */
function RoleHome() {
  const { session, profile, loading } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  // Session exists but no profile after retries = deleted/orphaned account → sign out
  useEffect(() => {
    if (!loading && session && !profile && !signingOut) {
      setSigningOut(true);
      supabase.auth.signOut({ scope: 'local' });
    }
  }, [loading, session, profile, signingOut]);

  if (loading || signingOut)
    return (
      <div className="min-h-screen grid place-items-center bg-white">
        <div className="w-6 h-6 rounded-full border-2 border-brand border-t-transparent animate-spin" />
      </div>
    );
  if (!session) return <Navigate to="/login" replace />;
  if (!profile) return <Navigate to="/login" replace />;

  const roleHome = {
    leadership: '/dashboard',
    finance: '/vendors',
    facility_manager: '/dashboard',
    office_boy: '/queue',
    staff: '/request',
    vendor: session.user.app_metadata?.vendor_platform === true ? '/vendor' : '/vendor/meal-check-in',
  };
  return <Navigate to={roleHome[profile.role] || '/request'} replace />;
}

/**
 * OnboardingGate – wraps the entire authenticated app.
 * Checks whether the current user has completed cafeteria onboarding.
 * If not, shows the onboarding flow before rendering children.
 */
function OnboardingGate({ children }) {
  const { session, profile, loading: authLoading, isImpersonating } = useAuth();
  const userId = session?.user.id;
  const [checking, setChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);

  useEffect(() => {
    if (authLoading || !userId || profile?.role === 'vendor' || isImpersonating) {
      setChecking(false);
      setNeedsSetup(false);
      return;
    }

    async function check() {
      try {
        const { data } = await supabase
          .from('employee_cafeteria_preferences')
          .select('onboarding_completed')
          .eq('user_id', userId)
          .maybeSingle();

        // Show onboarding if row is missing OR onboarding_completed is false/null
        setNeedsSetup(!data?.onboarding_completed);
      } catch {
        // Table might not exist yet — skip onboarding gracefully
        setNeedsSetup(false);
      } finally {
        setChecking(false);
      }
    }

    check();
  }, [userId, profile?.role, authLoading, isImpersonating]);

  if (authLoading || checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="h-10 w-10 border-4 border-brand/20 border-t-brand rounded-full animate-spin" />
      </div>
    );
  }

  if (needsSetup) {
    return <OnboardingPage onComplete={() => setNeedsSetup(false)} />;
  }

  return children;
}

function VendorWorkspaceRedirect({path}) {
  const {pathname, search, hash} = useLocation();
  const target = path || pathname.slice('/v2'.length);
  return <Navigate to={(target && !target.startsWith('//') ? target : '/') + search + hash} replace />;
}

export default function App() {
  const vendorWorkspace = <Suspense fallback={<p>Loading workspace…</p>}><VendorV2WorkspacePage /></Suspense>;
  return (
    <AuthProvider><VendorNavigationProvider>
      <Routes>
      <Route path="/v2/*" element={<VendorWorkspaceRedirect/>}/>
      <Route path="/vendor/staff-home" element={<Suspense fallback={<p>Loading staff work…</p>}><VendorV2StaffPage/></Suspense>}/>
      <Route path="/" element={<AppEntry employeeHome={<Protected><RoleHome/></Protected>}/>}/>
      <Route path="/vendor/forgot-password" element={<VendorRecovery client={vendorClient}/>}/>
      <Route path="/vendor/recover" element={<VendorRecovery client={vendorClient} reset/>}/>
      <Route path="/access" element={<AccessChooser/>}/>
      <Route path="/confirm/:tokenHash" element={<ConfirmVendorPage />} />
      <Route path="/vendor/staff/:staffId/access" element={vendorWorkspace}/>
      <Route path="/vendor/scan-comparison" element={vendorWorkspace}/>
      <Route path="/vendor-office/scan-comparison" element={vendorWorkspace}/>
      <Route path="/vendor/scan" element={vendorWorkspace}/>
      <Route path="/vendor-office/scan" element={vendorWorkspace}/>
      <Route path="/vendor/services/:serviceId/scan" element={vendorWorkspace}/>
      <Route path="/vendor-office/services/:serviceId/scan" element={vendorWorkspace}/>
      <Route path="/vendor/assigned-services" element={vendorWorkspace}/>
      <Route path="/vendor/staff" element={vendorWorkspace}/>
      <Route path="/vendor/change-password" element={vendorWorkspace}/>
      <Route path="/vendor/invoices" element={vendorWorkspace}/>
      <Route path="/vendor/meal-ratings" element={vendorWorkspace}/>
      <Route path="/vendor/statement" element={vendorWorkspace}/>
      <Route path="/vendors" element={vendorWorkspace}/>
      <Route path="/vendor-payments" element={vendorWorkspace}/>
      <Route path="/vendor-finance" element={vendorWorkspace}/>
      <Route path="/vendor-deliveries" element={vendorWorkspace}/>
      <Route path="/vendor-operations" element={vendorWorkspace}/>
      <Route path="/vendor-weekly" element={vendorWorkspace}/>
      <Route path="/vendor-schedule" element={<VendorWorkspaceRedirect path="/vendor-weekly"/>}/>
      <Route path="/vendor/services" element={vendorWorkspace}/>
      <Route path="/vendor/login" element={<Suspense fallback={<div className="p-8">Loading Vendor access…</div>}><VendorLoginPage /></Suspense>} />
      <Route path="/vendor/accept" element={<Suspense fallback={<div className="p-8">Loading invitation…</div>}><VendorAcceptPage /></Suspense>} />
      <Route path="/vendor" element={vendorWorkspace} />
      <Route path="/vendor-admin" element={vendorWorkspace} />
      <Route path="/login" element={<EmployeeEntry><LoginPage /></EmployeeEntry>} />
      <Route path="/guest" element={<GuestPage />} />
      <Route path="/guest/track/:id" element={<LiveTrackingPage />} />
      <Route
        path="/vendor/meal-check-in"
        element={
          <Protected allow={['leadership', 'office_boy', 'admin', 'vendor']} allowAal1Roles={['vendor']}>
            <MealReviewGate />
            <Suspense fallback={<div className="p-8 text-slate-500">Loading vendor check-in...</div>}>
              <VendorMealCheckinPage />
            </Suspense>
          </Protected>
        }
      />
      <Route
        path="/meal-attendance-report"
        element={
          <Protected allow={['leadership']}>
            <MealAttendanceReportPage />
          </Protected>
        }
      />
      <Route
        element={
          <Protected>
            <OnboardingGate>
              <InactivityLock>
                <MealReviewGate />
                <Layout />
              </InactivityLock>
            </OnboardingGate>
          </Protected>
        }
      >

        <Route
          path="/dashboard"
          element={
            <Protected allow={['facility_manager', 'finance', 'leadership']}>
              <DashboardPage />
            </Protected>
          }
        />
        <Route
          path="/available"
          element={
            <Protected allow={['facility_manager', 'finance', 'leadership', 'admin', 'office_boy']}>
              <StaffViewPage />
            </Protected>
          }
        />
        {/* /request now renders the full cafeteria UI for all roles */}
        <Route path="/request" element={<CafeteriaPage />} />
        <Route path="/track/:id" element={<LiveTrackingPage />} />
        <Route path="/meals" element={<MealBookingPage />} />
        <Route
          path="/meal-token-reconciliation"
          element={<Protected allow={['leadership']}><MealTokenReconciliation /></Protected>}
        />
        <Route path="/meal-history" element={<MealHistoryPage />} />
        <Route path="/my-meal-box" element={<MyMealBoxPage />} />
        <Route
          path="/meal-token-dashboard"
          element={
            <Protected allow={['office_boy', 'facility_manager', 'leadership']}>
              <MealTokenDashboardPage />
            </Protected>
          }
        />
        <Route path="/orders" element={<OrderHistoryPage />} />
        <Route path="/settings" element={<PreferencesPage />} />
        <Route
          path="/queue"
          element={
            <Protected allow={['office_boy', 'facility_manager', 'leadership']}>
              <RequestQueuePage />
            </Protected>
          }
        />
        <Route
          path="/bills"
          element={
            <Protected allow={['office_boy', 'facility_manager', 'leadership', 'finance']}>
              <BillUploadPage />
            </Protected>
          }
        />
        <Route
          path="/bills/approve"
          element={
            <Protected allow={['leadership', 'finance']}>
              <BillApprovalPage />
            </Protected>
          }
        />
        <Route
          path="/meal-reviews"
          element={
            <Protected allow={['leadership', 'finance']}>
              <MealReviewsPage />
            </Protected>
          }
        />
        <Route
          path="/meal-items"
          element={
            <Protected allow={['office_boy', 'leadership', 'facility_manager']}>
              <MealServedItemsPage />
            </Protected>
          }
        />
        <Route
          path="/daily-update"
          element={
            <Protected allow={['facility_manager', 'leadership']}>
              <DailyUpdatePage />
            </Protected>
          }
        />
        <Route
          path="/finance"
          element={
            <Protected allow={['finance', 'leadership']}>
              <FinancePage />
            </Protected>
          }
        />
        <Route
          path="/admin"
          element={
            <Protected allow={['leadership']}>
              <AdminPage />
            </Protected>
          }
        />
        <Route
          path="/reset-authenticator"
          element={
            <Protected allow={['leadership']}>
              <MfaResetPage />
            </Protected>
          }
        />
        <Route
          path="/reports"
          element={
            <Protected allow={['leadership']}>
              <AuditLogPage />
            </Protected>
          }
        />
        <Route
          path="/email-announcements"
          element={<Protected allow={['leadership']}><EmailAnnouncements /></Protected>}
        />
        <Route
          path="/connections"
          element={
            <Protected allow={['leadership']}>
              <ConnectionsPage />
            </Protected>
          }
        />
        <Route
          path="/manual-purchases"
          element={
            <Protected allow={['finance', 'leadership', 'facility_manager', 'office_boy']}>
              <ManualPurchasesPage />
            </Protected>
          }
        />
      </Route>
      </Routes>
    </VendorNavigationProvider></AuthProvider>
  );
}
