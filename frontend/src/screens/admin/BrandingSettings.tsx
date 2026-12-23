import {
  BankOutlined, CheckOutlined, DeleteOutlined, EyeOutlined, LinkOutlined,
  PictureOutlined, UploadOutlined,
} from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import {
  accentPairLabel, brandingDefaults, brandingImageLimits, defaultHero, useBranding,
  type BrandingResponse, type BrandingSettings as Settings,
} from '../../lib/branding';
import { Callout, Field, PageHeader, Panel, StatusMessage } from '../../ui/components';
import { WorkspaceSelect } from '../../ui/Controls';
import { applyAnnouncementFormat, type AnnouncementFormat } from '../../ui/AnnouncementText';

export function BrandingSettings() {
  const branding = useBranding();
  const client = useQueryClient();
  const announcementRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState<Settings>();
  const [error, setError] = useState('');
  const settings = draft ?? branding.settings;
  const save = useMutation({
    mutationFn: (value: Settings) => api.patch<BrandingResponse>('/branding', value),
    onSuccess: async ({ data }) => {
      await client.cancelQueries({ queryKey: branding.brandingKey });
      client.setQueryData(branding.brandingKey, data);
      void client.invalidateQueries({ queryKey: ['branding', 'public'] });
      setDraft(undefined);
    },
    meta: { successToast: 'Branding published.', errorToast: 'Could not publish branding.' },
  });

  function edit(patch: Partial<Settings>) {
    setDraft(previous => ({ ...(previous ?? settings), ...patch }));
  }

  async function setImage(key: 'logo' | 'hero' | 'overview', file?: File) {
    if (!file) return;
    const logo = key === 'logo';
    const allowedTypes = logo
      ? ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']
      : ['image/jpeg', 'image/png', 'image/webp'];
    const maxBytes = logo ? brandingImageLimits.logoBytes : brandingImageLimits.mediaBytes;
    if (!allowedTypes.includes(file.type) || file.size > maxBytes) {
      setError(logo
        ? 'Choose an SVG, JPEG, PNG or WebP logo under 1 MB.'
        : 'Choose a JPEG, PNG or WebP image under 5 MB.');
      return;
    }
    setError('');
    const reader = new FileReader();
    reader.onload = () => edit({ [key]: String(reader.result) });
    reader.onerror = () => setError('Could not read this image.');
    reader.readAsDataURL(file);
  }

  function formatAnnouncement(format: AnnouncementFormat) {
    const textarea = announcementRef.current;
    const start = textarea?.selectionStart ?? settings.announcement.length;
    const end = textarea?.selectionEnd ?? start;
    const formatted = applyAnnouncementFormat(settings.announcement, start, end, format);
    if (formatted.value.length > 200) {
      setError('Overview announcement must be 200 characters or fewer, including formatting.');
      return;
    }
    setError('');
    edit({ announcement: formatted.value });
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(formatted.selectionStart, formatted.selectionEnd);
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (settings.headline.trim()) save.mutate(settings);
  }

  if (branding.isLoading) return <StatusMessage kind="loading">Loading branding…</StatusMessage>;
  if (branding.isError && !branding.data) return <StatusMessage kind="error">Could not load branding.</StatusMessage>;
  return <form className="form-stack branding-settings branding-reference-layout" onSubmit={submit}>
    <PageHeader title="System branding & media"
      description="Manage your organization's logo, sign-in imagery, and overview announcement."
      actions={<div className="button-group">
        <button type="button" className="button button--secondary" disabled={save.isPending} onClick={() => setDraft(brandingDefaults)}>Reset to default</button>
        <button className="button button--primary" disabled={save.isPending || !draft}>
          <CheckOutlined aria-hidden="true" /> {save.isPending ? 'Publishing…' : 'Save changes'}
        </button>
      </div>} />
    <Callout>Saved changes update instantly across all user roles. The logo and sign-in media update active sessions in real-time.</Callout>
    {error && <Callout tone="error">{error}</Callout>}
    <fieldset disabled={save.isPending} className="branding-grid">
      <Panel title="Sign-in & Overview Media" icon={<PictureOutlined />} className="branding-panel"
        actions={<span className="status-pill"><i /> Active</span>}>
        <figure className="branding-media-card">
          <img className="branding-preview" src={settings.hero || defaultHero} alt="Sign-in hero preview" style={{ objectPosition: settings.position }} />
          <figcaption>
            <span>Current sign-in background - {settings.hero ? 'Organization image' : 'Flight Simulator Hangar'}</span>
            <div className="button-group">
              <button type="button" className="branding-text-action" onClick={() => window.open(settings.hero || defaultHero, '_blank', 'noopener,noreferrer')}>
                <EyeOutlined aria-hidden="true" /> View full
              </button>
              <ImageField id="branding-hero" label="Replace" compact onChange={file => void setImage('hero', file)} />
              <button type="button" className="branding-text-action" onClick={() => edit({ hero: null })}>
                <DeleteOutlined aria-hidden="true" /> Delete
              </button>
            </div>
          </figcaption>
        </figure>
        <ImageField id="branding-hero-upload" label="Upload new media" onChange={file => void setImage('hero', file)} />
        <small className="branding-help">Recommended: 1920x1080 px - Max 5MB - JPG, PNG, WebP</small>
        <Field id="branding-position" label="Image position"><WorkspaceSelect id="branding-position" value={settings.position}
          options={['center', 'left', 'right'].map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }))}
          onChange={position => edit({ position: position as Settings['position'] })} /></Field>
        <label className="branding-toggle"><input type="checkbox" checked={settings.syncHero} onChange={event => edit({ syncHero: event.target.checked })} /> Use the same image on Overview banner</label>
        {!settings.syncHero && <>
          <img className="branding-preview" src={settings.overview || defaultHero} alt="Overview banner preview" />
          <ImageField id="branding-overview" label="Upload Overview image (optional)" onChange={file => void setImage('overview', file)} />
          <small className="branding-help">Recommended: 1920x1080 px - Max 5MB - JPG, PNG, WebP</small>
        </>}
        <Field id="branding-headline" label="Sign-in headline">
          <span className="branding-counted-input">
            <input id="branding-headline" value={settings.headline} required maxLength={60} onChange={e => edit({ headline: e.target.value })} />
            <small>{settings.headline.length} / 60</small>
          </span>
          <small>Headline shown on the public sign-in portal.</small>
        </Field>
      </Panel>
      <Panel title="Corporate Identity & Announcements" icon={<BankOutlined />} className="branding-panel">
        <h3 className="branding-section-title">Organization Logo</h3>
        <div className="branding-logo-frame"><img className="branding-logo-preview" src={settings.logo || '/hatsoff-logo.svg'} alt="Organization logo preview" /></div>
        <div className="button-group branding-logo-actions">
          <ImageField id="branding-logo" label="Upload logo" compact logo onChange={file => void setImage('logo', file)} />
          <button type="button" className="button button--secondary branding-compact-button" onClick={() => edit({ logo: null })}>Remove logo</button>
        </div>
        <small className="branding-help">SVG or PNG with transparent background - Max 1MB</small>

        <h3 className="branding-section-title">Overview Announcement</h3>
        <div className="field">
          <span className="branding-field-label-row">
            <label htmlFor="branding-announcement">Overview announcement</label>
            <small>{settings.announcement.length} / 200</small>
          </span>
          <span className="branding-announcement-editor">
            <textarea id="branding-announcement" ref={announcementRef} value={settings.announcement} maxLength={200} rows={4}
              onChange={e => edit({ announcement: e.target.value })} />
            <span className="branding-announcement-toolbar" aria-label="Announcement formatting">
              <button type="button" aria-label="Bold announcement text" onClick={() => formatAnnouncement('bold')}><strong>B</strong></button>
              <button type="button" aria-label="Italic announcement text" onClick={() => formatAnnouncement('italic')}><em>I</em></button>
              <button type="button" aria-label="Add announcement link" onClick={() => formatAnnouncement('link')}><LinkOutlined aria-hidden="true" /></button>
            </span>
          </span>
        </div>

        <div className="branding-accent-section">
          <h3>Portal Theme Accents</h3><p>Quick Brand Settings</p>
          <div className="form-grid">
            <Field id="branding-accent" label="Primary Accent Color">
              <span className="branding-accent-control">
                <input id="branding-accent" aria-label="Primary accent color value" readOnly
                  value={accentPairLabel(settings.primaryAccentColor, settings.secondaryAccentColor)} />
                <input className="branding-color-swatch" type="color" aria-label="Choose primary accent color"
                  value={settings.primaryAccentColor}
                  onChange={event => edit({ primaryAccentColor: event.target.value })} />
                <input className="branding-color-swatch" type="color" aria-label="Choose secondary accent color"
                  value={settings.secondaryAccentColor}
                  onChange={event => edit({ secondaryAccentColor: event.target.value })} />
              </span>
            </Field>
            <Field id="branding-brand-name" label="Brand Name Display"><input id="branding-brand-name" maxLength={60} minLength={2}
              value={settings.brandName} onChange={event => edit({ brandName: event.target.value })} /></Field>
          </div>
        </div>
        {branding.data?.updatedAt && <small>Last published {new Date(branding.data.updatedAt).toLocaleString('en-IN')}</small>}
      </Panel>
    </fieldset>
  </form>;
}

function ImageField({ id, label, compact, logo, onChange }: {
  id: string;
  label: string;
  compact?: boolean;
  logo?: boolean;
  onChange: (file?: File) => void;
}) {
  return <label className={`branding-upload${compact ? ' branding-upload--compact' : ''}`} htmlFor={id}>
    <UploadOutlined aria-hidden="true" /><span>{label}</span>
    <input id={id} type="file"
      accept={logo ? 'image/svg+xml,image/jpeg,image/png,image/webp' : 'image/jpeg,image/png,image/webp'}
      onChange={e => { onChange(e.target.files?.[0]); e.currentTarget.value = ''; }} />
  </label>;
}
