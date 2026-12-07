import React from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { AppShell } from './components/layout/AppShell';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { ToastContainer } from './components/ui/ToastContainer';
import { DashboardSkeleton } from './components/ui/Skeleton';
import { QuickExpenseModal } from './components/expenses/QuickExpenseModal';
import { CreateTripModal } from './components/trips/CreateTripModal';
import { SaveTemplateModal } from './components/trips/SaveTemplateModal';
import { TripMembersModal } from './components/trips/TripMembersModal';
import { DashboardPage } from './pages/DashboardPage';
import { TripsPage } from './pages/TripsPage';
import { TripWorkspacePage } from './pages/TripWorkspacePage';
import { ExpensesPage } from './pages/ExpensesPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { GuidesPage } from './pages/GuidesPage';
import { HotelsPage } from './pages/HotelsPage';
import { AuthPage } from './pages/AuthPage';
import { AuthCallbackPage } from './pages/AuthCallbackPage';
import { SettingsPage } from './pages/SettingsPage';
import { JoinTripPage } from './pages/JoinTripPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { hasAuthCallbackParams } from './services/authService';

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { isDemoMode, authLoading, isAuthenticated } = useApp();
  const location = useLocation();

  if (!isDemoMode && authLoading) {
    return <DashboardSkeleton />;
  }

  if (!isDemoMode && !isAuthenticated) {
    if (hasAuthCallbackParams(location.search, location.hash)) {
      return (
        <Navigate
          to={`/auth/callback${location.search}${location.hash}`}
          replace
        />
      );
    }
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }

  return <>{children}</>;
};

const FallbackRoute: React.FC = () => {
  const { isDemoMode, authLoading, isAuthenticated } = useApp();

  if (!isDemoMode && authLoading) {
    return <DashboardSkeleton />;
  }

  if (!isDemoMode && !isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <NotFoundPage />;
};

const ConfigurationErrorView: React.FC<{ message: string }> = ({ message }) => (
  <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
    <div
      role="alert"
      className="w-full max-w-lg rounded-2xl border border-[#FECDD3] bg-white p-6 sm:p-8 shadow-sm space-y-4"
    >
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-wider text-[#E11D48]">
          Production Configuration Required
        </p>
        <h1 className="text-xl font-extrabold text-[#0F172A]">
          TripSplit Cloud Backend Is Not Configured
        </h1>
      </div>
      <p className="text-sm text-[#475569] leading-relaxed">{message}</p>
      <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 text-xs text-[#334155] space-y-1.5">
        <p className="font-semibold text-[#0F172A]">
          Verify your production deployment settings:
        </p>
        <ul className="list-disc pl-4 space-y-1">
          <li>
            Set <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> in your hosting environment
            variables (e.g. Vercel Project Settings → Environment Variables).
          </li>
          <li>
            Confirm your project Root Directory points to <code>app</code> and
            trigger a fresh build/redeploy so Vite embeds the environment variables.
          </li>
        </ul>
      </div>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex items-center justify-center h-10 px-4 rounded-xl bg-[#3B5BDB] text-white text-sm font-semibold hover:bg-[#364FC7] transition-colors cursor-pointer"
      >
        Retry Connection
      </button>
    </div>
  </div>
);

export const AppRoutes: React.FC = () => {
  const {
    trips,
    inviteModalTripId,
    closeInviteModal,
    saveAsTemplateTrip,
    closeSaveAsTemplateModal,
    configError,
  } = useApp();

  if (configError) {
    return <ConfigurationErrorView message={configError} />;
  }

  const inviteModalTrip = inviteModalTripId
    ? trips.find((t) => t.id === inviteModalTripId) ?? null
    : null;

  return (
    <AppShell>
      <Routes>
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/trips"
          element={
            <ProtectedRoute>
              <TripsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/trips/:tripId"
          element={
            <ProtectedRoute>
              <TripWorkspacePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/join"
          element={
            <ProtectedRoute>
              <JoinTripPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/join/:code"
          element={
            <ProtectedRoute>
              <JoinTripPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/expenses"
          element={
            <ProtectedRoute>
              <ExpensesPage view="all" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/balances"
          element={
            <ProtectedRoute>
              <ExpensesPage view="balances" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settlement"
          element={
            <ProtectedRoute>
              <ExpensesPage view="settlement" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analytics"
          element={
            <ProtectedRoute>
              <AnalyticsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/templates"
          element={
            <ProtectedRoute>
              <GuidesPage />
            </ProtectedRoute>
          }
        />
        <Route path="/guides" element={<Navigate to="/templates" replace />} />
        <Route
          path="/stays"
          element={
            <ProtectedRoute>
              <HotelsPage />
            </ProtectedRoute>
          }
        />
        <Route path="/hotels" element={<Navigate to="/stays" replace />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <SettingsPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<FallbackRoute />} />
      </Routes>

      <QuickExpenseModal />
      <CreateTripModal />
      <SaveTemplateModal
        open={Boolean(saveAsTemplateTrip)}
        onClose={closeSaveAsTemplateModal}
        sourceTrip={saveAsTemplateTrip}
      />
      {inviteModalTrip && (
        <TripMembersModal
          open={Boolean(inviteModalTrip)}
          onClose={closeInviteModal}
          trip={inviteModalTrip}
        />
      )}
      <ConfirmDialog />
      <ToastContainer />
    </AppShell>
  );
};

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
