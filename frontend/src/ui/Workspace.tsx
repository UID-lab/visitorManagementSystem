import {
  AppstoreOutlined, ArrowRightOutlined, BarChartOutlined, CalendarOutlined, ClockCircleOutlined,
  IdcardOutlined, LogoutOutlined, MenuOutlined, QrcodeOutlined, SafetyCertificateOutlined, CloseOutlined,
} from '@ant-design/icons';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Brand, StatusMessage } from './components';

const workflows = [
  {
    to: '/reception/walk-in', label: 'Walk-in registration', title: 'Register a walk-in',
    description: 'Create a visit and issue a QR pass for someone arriving at reception.', icon: IdcardOutlined,
  },
  {
    to: '/host/pre-register', label: 'Pre-registration', title: 'Pre-register a visitor',
    description: 'Schedule an upcoming visit and generate a QR pass to share with your guest.', icon: CalendarOutlined,
  },
  {
    to: '/security/checkin', label: 'Gate operations', title: 'Check in or check out',
    description: 'Scan a visitor pass, print a badge, or record a departure from the gate.', icon: QrcodeOutlined,
  },
  {
    to: '/emergency/rollcall', label: 'Emergency roll-call', title: 'Emergency roll-call',
    description: 'See who is currently inside the Bengaluru facility.', icon: SafetyCertificateOutlined,
  },
  {
    to: '/admin/dashboard', label: 'Admin dashboard', title: 'Admin dashboard',
    description: 'Review visitor activity, peak hours, and overstays.', icon: BarChartOutlined,
  },
];

const links = [{ to: '/', label: 'Overview', icon: AppstoreOutlined }, ...workflows];

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Workspace">
      {links.map(({ to, label, icon: Icon }) => (
        <NavLink className="nav-link" key={to} end to={to} onClick={onNavigate}>
          <Icon aria-hidden="true" /> {label}
        </NavLink>
      ))}
    </nav>
  );
}

export function Workspace() {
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
  const name = links.find((link) => link.to === pathname)?.label;
  const day = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date());

  const accountLink = (
    <Link to="/login" className="nav-link account-link" onClick={() => setMenuOpen(false)}>
      <LogoutOutlined aria-hidden="true" /> Switch account
    </Link>
  );

  return (
    <div className="workspace">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside className="sidebar">
        <Link to="/" className="brand-link"><Brand /></Link>
        <div className="sidebar-nav">
          <p className="nav-caption">Workspace</p>
          <Navigation />
        </div>
        <div className="sidebar-footer">{accountLink}</div>
      </aside>
      <div className="workspace-main">
        <header className="topbar">
          <Link to="/" className="mobile-brand brand-link" onClick={() => setMenuOpen(false)}><Brand /></Link>
          <div className="breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>{name}</strong></div>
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
          {accountLink}
        </div>
        <main ref={mainRef} className="main-content" id="main-content" tabIndex={-1}>
          <Suspense fallback={<StatusMessage kind="loading">Loading workspace…</StatusMessage>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

export function Home() {
  return (
    <>
      <section className="home-hero aviation-art">
        <div className="hero-content">
          <h1 aria-label="HAL Visitor Management">Visitor<br className="hero-break" /> management</h1>
          <p>Register guests, manage gate access, and see who’s on site from one workspace.</p>
          <Link className="button button--hero" to="/reception/walk-in">
            Start walk-in <ArrowRightOutlined aria-hidden="true" />
          </Link>
        </div>
      </section>
      <section className="workflow-section" aria-labelledby="workflow-title">
        <h2 id="workflow-title">Visitor workflows</h2>
        <div className="workflow-grid">
          {workflows.map(({ to, title, description, icon: Icon }) => (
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
