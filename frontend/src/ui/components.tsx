import {
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import type { ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';

export function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
      <span><strong>HAL</strong>{' '}<small>Visitor Management</small></span>
    </span>
  );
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

export function PassSummary({ title, instructions, token, children }: {
  title: string;
  instructions: string;
  token: string;
  children: ReactNode;
}) {
  return (
    <div className="pass-summary">
      <span className="pass-check" aria-hidden="true"><CheckCircleOutlined /></span>
      <h1>{title}</h1>
      <p>{instructions}</p>
      <div className="pass-code"><QRCodeSVG value={token} size={176} title="Visitor check-in QR code" /></div>
      {children}
    </div>
  );
}
