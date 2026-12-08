import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { WalkInRegistration } from './screens/reception/WalkInRegistration';
import { HostPreRegistration } from './screens/host/HostPreRegistration';
import { EmergencyRollCall } from './screens/emergency/EmergencyRollCall';
import { Login } from './screens/Login';
import { Home, Workspace } from './ui/Workspace';

const SecurityCheckInOut = lazy(() => import('./screens/security/SecurityCheckInOut').then(module => ({ default: module.SecurityCheckInOut })));
const AdminDashboard = lazy(() => import('./screens/admin/AdminDashboard').then(module => ({ default: module.AdminDashboard })));

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 2 } } });

export default function App() {
  return (
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<Workspace />}>
            <Route path="/" element={localStorage.getItem('at') ? <Home /> : <Navigate to="/login" replace />} />
            <Route path="/reception/walk-in" element={<WalkInRegistration />} />
            <Route path="/host/pre-register" element={<HostPreRegistration />} />
            <Route path="/security/checkin" element={<SecurityCheckInOut />} />
            <Route path="/emergency/rollcall" element={<EmergencyRollCall />} />
            <Route path="/admin/dashboard" element={<AdminDashboard />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
