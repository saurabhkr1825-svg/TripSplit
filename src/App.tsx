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
  const { isCloudMode, authLoading, isAuthenticated } = useApp();
  const location = useLocation();

  if (isCloudMode && authLoading) {
    return <DashboardSkeleton />;
  }

  if (isCloudMode && !isAuthenticated) {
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
  const { isCloudMode, authLoading, isAuthenticated } = useApp();

  if (isCloudMode && authLoading) {
    return <DashboardSkeleton />;
  }

  if (isCloudMode && !isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <NotFoundPage />;
};

export const AppRoutes: React.FC = () => {
  const { trips, inviteModalTripId, closeInviteModal } = useApp();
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
