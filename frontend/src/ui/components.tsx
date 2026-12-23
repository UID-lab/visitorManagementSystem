import { useBranding } from '../lib/branding';
import { RegistrationConfetti } from './RegistrationConfetti';
import {
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  LoadingOutlined, PrinterOutlined,
} from '@ant-design/icons';
import type { ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';
export function Brand({ publicOnly = false }: { publicOnly?: boolean }) {
  const { settings } = useBranding(publicOnly);
  return <span className={`brand brand--corporate${settings.logo ? '' : ' brand--default'}`}>
    <img src={settings.logo || '/hatsoff-logo.svg'} alt="HATSOFF Visitor Management" />
    {settings.logo && <small>{settings.brandName}</small>}
  </span>;
}

export function PageHeader({ title, description, actions }: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Panel({ title, subtitle, children, icon, actions, className = '' }: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-head">
        {icon && <span className="icon-tile" aria-hidden="true">{icon}</span>}
        <div className="panel-heading">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Field({ id, label, error, children, className = '' }: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error && <p className="field-error" id={`${id}-error`} role="alert">{error}</p>}
    </div>
  );
}

export function fieldError(id: string, error?: string) {
  return { 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-error` : undefined };
}

export function Callout({ tone = 'info', children }: {
  tone?: 'info' | 'warning' | 'error' | 'success';
  children: ReactNode;
}) {
  const Icon = tone === 'success' ? CheckCircleOutlined : tone === 'info' ? InfoCircleOutlined : ExclamationCircleOutlined;
  return (
    <div className={`callout callout--${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      <Icon aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function StatusMessage({ kind, children }: { kind?: 'loading' | 'error'; children: ReactNode }) {
  return (
    <div className={`status-message ${kind === 'error' ? 'status-message--error' : ''}`}
      role={kind === 'error' ? 'alert' : 'status'}>
      {kind === 'loading' && <LoadingOutlined aria-hidden="true" />}
      {children}
    </div>
  );
}

export interface CreatedPass {
  passEmailScheduled?: boolean;
  qrToken: string;
  passes?: { personIndex: number; name: string; visitorType: string; qrToken: string }[];
  hostName: string;
  branchName: string;
  visit: { status: string; scheduledStart: string; scheduledEnd: string; visitorDivision?: string };
}

export function PassSummary({ title, instructions, pass, visitor, visitorType, facePhoto, facePhotos, children }: {
  title: string; instructions: string; pass: CreatedPass; visitor: string; visitorType?: string; facePhoto?: string;
  facePhotos?: Record<number, string | undefined>; children: ReactNode;
}) {
  const pending = pass.visit.status === 'PENDING_APPROVAL';
  const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const valid = [pass.visit.scheduledStart, pass.visit.scheduledEnd].map(value => dateFormat.format(new Date(value))).join(' – ');

  return (
    <div className="pass-summary">
      <PageHeader title={title} description={instructions} />
      {pass.passEmailScheduled && <p className="muted" role="status">The QR pass is queued for email delivery.</p>}
      <div className="pass-stage">
        <RegistrationConfetti />
        {(pass.passes?.length ? pass.passes : [{ personIndex: 0, name: visitor, visitorType: visitorType ?? 'General', qrToken: pass.qrToken }]).map(person => (
        <article className="visitor-pass" aria-label={`Visitor pass for ${person.name}`} key={person.personIndex}>
          <header><h2>Visitor pass</h2>
            <span className={pending ? 'pass-state pass-state--pending' : 'pass-state'}>{pending ? 'Pending approval' : 'Approved'}</span>
          </header>
          <div className="pass-identity">
            <div className="pass-code"><QRCodeSVG value={person.qrToken} size={152} marginSize={4} title={`Check-in QR code for ${person.name}`} /></div>
            <div className="pass-face">{(facePhotos?.[person.personIndex] ?? (person.personIndex === 0 ? facePhoto : undefined))
              ? <img src={facePhotos?.[person.personIndex] ?? facePhoto} alt={`Face of ${person.name}`} /> : null}</div>
          </div>
          <dl>
            <div><dt>Visitor</dt><dd>{person.name}</dd></div>
            <div><dt>Visitor type</dt><dd>{person.visitorType ?? 'General'}</dd></div>
            <div><dt>Host</dt><dd>{pass.hostName}</dd></div>
            <div><dt>Valid</dt><dd>{valid}</dd></div>
            <div><dt>Doors</dt><dd>{pass.branchName}</dd></div>
          </dl>
        </article>
        ))}
      </div>
      <div className="pass-actions">
        <button type="button" className="button button--secondary" onClick={() => window.print()}><PrinterOutlined aria-hidden="true" /> Print pass</button>
        {children}
      </div>
    </div>
  );
}
