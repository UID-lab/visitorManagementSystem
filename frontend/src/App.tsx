import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { WalkInRegistration } from './screens/reception/WalkInRegistration';
import { HostPreRegistration } from './screens/host/HostPreRegistration';
import { SecurityCheckInOut } from './screens/security/SecurityCheckInOut';
import { EmergencyRollCall } from './screens/emergency/EmergencyRollCall';
import { AdminDashboard } from './screens/admin/AdminDashboard';

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 2 } } });

export default function App() {
  return (
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/reception/walk-in" replace />} />
          <Route path="/reception/walk-in" element={<WalkInRegistration />} />
          <Route path="/host/pre-register" element={<HostPreRegistration />} />
          <Route path="/security/checkin" element={<SecurityCheckInOut />} />
          <Route path="/emergency/rollcall" element={<EmergencyRollCall />} />
          <Route path="/admin/dashboard" element={<AdminDashboard />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
