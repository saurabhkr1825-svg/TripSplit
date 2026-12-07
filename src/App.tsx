import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { AppShell } from './components/layout/AppShell';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { ToastContainer } from './components/ui/ToastContainer';
import { QuickExpenseModal } from './components/expenses/QuickExpenseModal';
import { CreateTripModal } from './components/trips/CreateTripModal';
import { DashboardPage } from './pages/DashboardPage';
import { TripsPage } from './pages/TripsPage';
import { TripWorkspacePage } from './pages/TripWorkspacePage';
import { ExpensesPage } from './pages/ExpensesPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { GuidesPage } from './pages/GuidesPage';
import { HotelsPage } from './pages/HotelsPage';
import { AuthPage } from './pages/AuthPage';
import { SettingsPage } from './pages/SettingsPage';
import { NotFoundPage } from './pages/NotFoundPage';

export const AppRoutes: React.FC = () => {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/trips" element={<TripsPage />} />
        <Route path="/trips/:tripId" element={<TripWorkspacePage />} />
        <Route path="/expenses" element={<ExpensesPage view="all" />} />
        <Route path="/balances" element={<ExpensesPage view="balances" />} />
        <Route path="/settlement" element={<ExpensesPage view="settlement" />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/templates" element={<GuidesPage />} />
        <Route path="/guides" element={<Navigate to="/templates" replace />} />
        <Route path="/stays" element={<HotelsPage />} />
        <Route path="/hotels" element={<Navigate to="/stays" replace />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>

      <QuickExpenseModal />
      <CreateTripModal />
      <ConfirmDialog />
      <ToastContainer />
    </AppShell>
  );
};

export function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </BrowserRouter>
  );
}

export default App;
