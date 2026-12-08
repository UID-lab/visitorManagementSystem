import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { WalkInRegistration } from './screens/reception/WalkInRegistration';
import { HostPreRegistration } from './screens/host/HostPreRegistration';
import { SecurityCheckInOut } from './screens/security/SecurityCheckInOut';
import { EmergencyRollCall } from './screens/emergency/EmergencyRollCall';
import { Login } from './screens/Login';
import { AdminDashboard } from './screens/admin/AdminDashboard';

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 2 } } });

export default function App() {
  return (
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={localStorage.getItem('at') ? <Home /> : <Navigate to="/login" replace />} />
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

function Home() {
  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-2xl font-bold text-hal-blue">HAL Visitor Management</h1>
      <nav className="grid gap-3 underline">
        <Link to="/host/pre-register">Pre-register a visitor</Link>
        <Link to="/reception/walk-in">Register a walk-in</Link>
        <Link to="/security/checkin">Check in or check out</Link>
        <Link to="/emergency/rollcall">Emergency roll-call</Link>
        <Link to="/admin/dashboard">Admin dashboard</Link>
        <Link to="/login">Switch account</Link>
      </nav>
    </main>
  );
}
