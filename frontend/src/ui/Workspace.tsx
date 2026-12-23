import {
  AppstoreOutlined, ArrowRightOutlined, BarChartOutlined, CalendarOutlined, ClockCircleOutlined,
  SettingOutlined, HistoryOutlined, IdcardOutlined, LogoutOutlined, MenuOutlined, QrcodeOutlined, SafetyCertificateOutlined, CloseOutlined, TeamOutlined,
} from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { endTabSession } from '../lib/api';
import { readSession } from '../lib/session';
import { Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useWorkspace } from '../lib/workspace';
import { useBranding, defaultHero } from '../lib/branding';
import { useVisitUpdates } from '../lib/visitQueries';
import { ThemeToggle } from './Theme';
import { Brand, StatusMessage } from './components';
import { WorkspaceAssistant } from './WorkspaceAssistant';
import { AnnouncementText } from './AnnouncementText';

const workflows = [
  {
    to: '/approvals', permission: 'visit.approve', label: 'Visit approvals', title: 'Review visit requests',
    description: 'Review assigned visits and declared gadgets.', icon: SafetyCertificateOutlined,
  },
  {
    to: '/approvals/history', permission: 'visit.approve', label: 'Approvals history', title: 'Review past decisions',
    description: 'Find and export approved or rejected requests.', icon: HistoryOutlined,
  },
  {
    to: '/reception/walk-in', permission: 'visit.walk_in', label: 'Walk-in registration', title: 'Register a walk-in',
    description: 'Create a visit and issue a QR pass for someone arriving at reception.', icon: IdcardOutlined,
  },
  {
    to: '/host/pre-register', permission: 'visit.pre_register', label: 'Pre-registration', title: 'Pre-register a visitor',
    description: 'Schedule an upcoming visit and generate a QR pass to share with your guest.', icon: CalendarOutlined,
  },
  {
    to: '/security/checkin', permission: 'checkin.execute', label: 'Gate operations', title: 'Check in or check out',
    description: 'Scan a visitor pass, print a badge, or record a departure from the gate.', icon: QrcodeOutlined,
  },
  {
    to: '/emergency/rollcall', permission: 'presence.read', label: 'Emergency roll-call', title: 'Emergency roll-call',
    description: 'See who is currently inside your branch.', icon: SafetyCertificateOutlined,
  },
  {
    to: '/visitors', permission: 'visitor.directory', label: 'Visitor directory', title: 'Browse visitor records',
    description: 'Review identity evidence, entry clearance and visit details.', icon: IdcardOutlined,
  },
  {
    to: '/admin/employees' , permission: 'employee.manage', label: 'Employee management', title: 'Manage employees',
    description: 'Manage employee profiles and roles in your scope.', icon: TeamOutlined,
  },
  {
    to: '/admin/dashboard', permission: 'report.read', label: 'Admin dashboard', title: 'Admin dashboard',
    description: 'Review visitor activity, peak hours, and overstays.', icon: BarChartOutlined,
  },
];

const links = [{ to: '/', label: 'Overview', icon: AppstoreOutlined }, ...workflows,
  { to: '/workspace/admin/settings', label: 'Super Admin settings', icon: SettingOutlined, superAdmin: true }];

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const { data } = useWorkspace();
  const visible = links.filter(link => 'superAdmin' in link ? data?.isSuperAdmin : !('permission' in link) || data?.permissions.includes(link.permission));
  return (
    <nav aria-label="Workspace">
      {visible.map(({ to, label, icon: Icon }) => (
        <NavLink className="nav-link" key={to} end to={to} onClick={onNavigate}>
          <Icon aria-hidden="true" /> {label}
        </NavLink>
      ))}
    </nav>
  );
}

export function Workspace() {
  useVisitUpdates();
  const access = useWorkspace();
  const branding = useBranding();
  const client = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);

  useEffect(() => {
    if (pathname === previousPath.current) return;
    previousPath.current = pathname;
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [pathname]);
  if (!readSession()) return <Navigate to="/login" replace />;
  if (access.isPending) return <main className="main-content"><StatusMessage kind="loading">Loading workspace…</StatusMessage></main>;
  if (!access.data) return <main className="main-content"><StatusMessage kind="error">Workspace access could not be loaded.</StatusMessage><Link to="/login">Sign in</Link></main>;
  const workflow = workflows.find(link => link.to === pathname);
  if (workflow && !access.data.permissions.includes(workflow.permission)) return <Navigate to="/" replace />;
  const currentLink = links.find(link => link.to === pathname);
  if (currentLink && 'superAdmin' in currentLink && !access.data.isSuperAdmin) return <Navigate to="/" replace />;
  const name = currentLink?.label;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good Morning' : hour < 18 ? 'Good Afternoon' : 'Good Evening';
  const day = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date());

  const signOut = (
    <Link to="/login" className="nav-link account-link" replace onClick={() => { endTabSession(); client.clear(); setMenuOpen(false); }}>
      <LogoutOutlined aria-hidden="true" /> Sign out
    </Link>
  );

  return (
    <div className="workspace" style={{ '--teal': branding.settings.primaryAccentColor, '--teal-hover': branding.settings.secondaryAccentColor } as CSSProperties}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside className="sidebar">
        <Link to="/" className="brand-link"><Brand /></Link>
        <div className="sidebar-nav">
          <p className="nav-caption">Workspace</p>
          <Navigation />
        </div>
        <div className="sidebar-footer">{signOut}</div>
      </aside>
      <div className="workspace-main">
        <header className="topbar">
          <Link to="/" className="mobile-brand brand-link" onClick={() => setMenuOpen(false)}><Brand /></Link>
          <div className="breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>{name}</strong></div>
          {access.data.fullName && <div className="topbar-greeting"><span>{greeting},</span>{' '}<strong>{access.data.fullName}!</strong></div>}
          <ThemeToggle />
          <button type="button" className="button button--secondary button--small assistant-topbar-trigger"
            onClick={() => window.dispatchEvent(new Event('hatsoff-assistant-open'))}>Guided tour</button>
          <div className="topbar-date"><ClockCircleOutlined aria-hidden="true" /> {day}</div>
          <button
            type="button" className="button button--secondary mobile-toggle"
            aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={menuOpen} aria-controls="mobile-navigation"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <CloseOutlined aria-hidden="true" /> : <MenuOutlined aria-hidden="true" />}
          </button>
        </header>
        <div id="mobile-navigation" className="mobile-navigation" hidden={!menuOpen}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setMenuOpen(false);
              document.querySelector<HTMLButtonElement>('.mobile-toggle')?.focus();
            }
          }}>
          <Navigation onNavigate={() => setMenuOpen(false)} />
          {signOut}
        </div>
        <main ref={mainRef} className="main-content" id="main-content" tabIndex={-1}>
          <Suspense fallback={<StatusMessage kind="loading">Loading workspace…</StatusMessage>}>
            <div className="route-entry" key={pathname}><Outlet /></div>
          </Suspense>
        </main>
      </div>
      <WorkspaceAssistant />
    </div>
  );
}

export function Home() {
  const { settings, ready } = useBranding();
  const { data } = useWorkspace();
  const visible = workflows.filter(workflow => data?.permissions.includes(workflow.permission));
  const first = visible[0];
  return (
    <>
      <section className="home-hero aviation-art">
        {ready && <img className="aviation-media" src={(settings.syncHero ? settings.hero : settings.overview) || defaultHero} alt=""
          style={{ objectPosition: settings.position }} />}
        <div className="hero-content">
          <h1 aria-label="HATSOFF Visitor Management">Visitor<br className="hero-break" /> management</h1>
          {ready && settings.announcement && <p><AnnouncementText value={settings.announcement} /></p>}
          {first && <Link className="button button--hero" to={first.to}>
            {first.label} <ArrowRightOutlined aria-hidden="true" />
          </Link>}
        </div>
      </section>
      <section className="workflow-section" aria-labelledby="workflow-title">
        <h2 id="workflow-title">Visitor workflows</h2>
        {!visible.length && <StatusMessage>No visitor screens are assigned to this account.</StatusMessage>}
        <div className="workflow-grid">
          {visible.map(({ to, title, description, icon: Icon }) => (
            <Link className="workflow-card" to={to} key={to}>
              <span className="workflow-card-top">
                <span className="icon-tile" aria-hidden="true"><Icon /></span>
                <ArrowRightOutlined className="workflow-arrow" aria-hidden="true" />
              </span>
              <span className="workflow-title">{title}</span>
              <span className="workflow-description">{description}</span>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
