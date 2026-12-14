import { PasswordRecovery } from './screens/PasswordRecovery';
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './ui/Theme';
import { ToastRegion, toast } from './ui/Toast';
import { Login } from './screens/Login';
import { Home, Workspace } from './ui/Workspace';

const WalkInRegistration = lazy(() => import('./screens/reception/WalkInRegistration').then(module => ({ default: module.WalkInRegistration })));
const HostPreRegistration = lazy(() => import('./screens/host/HostPreRegistration').then(module => ({ default: module.HostPreRegistration })));
const EmergencyRollCall = lazy(() => import('./screens/emergency/EmergencyRollCall').then(module => ({ default: module.EmergencyRollCall })));
const ApprovalHistory = lazy(() => import('./screens/approvals/ApprovalHistory').then(module => ({ default: module.ApprovalHistory })));
const Approvals = lazy(() => import('./screens/approvals/Approvals').then(module => ({ default: module.Approvals })));
const SecurityCheckInOut = lazy(() => import('./screens/security/SecurityCheckInOut').then(module => ({ default: module.SecurityCheckInOut })));
const VisitorDirectory = lazy(() => import('./screens/visitors/VisitorDirectory').then(module => ({ default: module.VisitorDirectory })));
const Employees = lazy(() => import('./screens/employees/Employees').then(module => ({ default: module.Employees })));
const BrandingSettings = lazy(() => import('./screens/admin/BrandingSettings').then(module => ({ default: module.BrandingSettings })));
const AdminDashboard = lazy(() => import('./screens/admin/AdminDashboard').then(module => ({ default: module.AdminDashboard })));

const qc = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: 2 } },
  mutationCache: new MutationCache({
    onSuccess: (_data, _variables, _context, mutation) => {
      if (typeof mutation.meta?.successToast === 'string') toast(mutation.meta.successToast, 'success');
    },
    onError: (_error, _variables, _context, mutation) => {
      if (typeof mutation.meta?.errorToast === 'string') toast(mutation.meta.errorToast, 'error');
    },
  }),
});

export default function App() {
  return (
    <ThemeProvider><QueryClientProvider client={qc}>
      <BrowserRouter>
        <Routes>
          <Route path="/forgot-password" element={<PasswordRecovery />} />
          <Route path="/set-password" element={<PasswordRecovery completing />} />
          <Route path="/login" element={<Login />} />
          <Route element={<Workspace />}>
            <Route path="/" element={<Home />} />
            <Route path="/reception/walk-in" element={<WalkInRegistration />} />
            <Route path="/host/pre-register" element={<HostPreRegistration />} />
            <Route path="/security/checkin" element={<SecurityCheckInOut />} />
            <Route path="/emergency/rollcall" element={<EmergencyRollCall />} />
            <Route path="/approvals" element={<Approvals />} />
            <Route path="/approvals/history" element={<ApprovalHistory />} />
            <Route path="/workspace/admin/settings" element={<BrandingSettings />} />
            <Route path="/admin/dashboard" element={<AdminDashboard />} />
            <Route path="/visitors" element={<VisitorDirectory />} />
            <Route path="/admin/employees" element={<Employees />} />
          </Route>
        </Routes>
      </BrowserRouter>
      <footer className="site-copyright">All rights reserved ©️ U!D LABS 2026</footer>
      <ToastRegion />
    </QueryClientProvider></ThemeProvider>
  );
}
