import { CameraOutlined, PictureOutlined, UploadOutlined } from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { brandingDefaults, defaultHero, useBranding, type BrandingResponse, type BrandingSettings as Settings } from '../../lib/branding';
import { Callout, Field, PageHeader, Panel, StatusMessage } from '../../ui/components';
import { WorkspaceSelect } from '../../ui/Controls';

export function BrandingSettings() {
  const branding = useBranding();
  const client = useQueryClient();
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
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > (key === 'logo' ? 230_000 : 950_000)) {
      setError(key === 'logo' ? 'Choose a JPEG, PNG or WebP logo under 230 KB.' : 'Choose a JPEG, PNG or WebP image under 950 KB.');
      return;
    }
    setError('');
    const reader = new FileReader();
    reader.onload = () => edit({ [key]: String(reader.result) });
    reader.onerror = () => setError('Could not read this image.');
    reader.readAsDataURL(file);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (settings.headline.trim()) save.mutate(settings);
  }

  if (branding.isLoading) return <StatusMessage kind="loading">Loading branding…</StatusMessage>;
  if (branding.isError && !branding.data) return <StatusMessage kind="error">Could not load branding.</StatusMessage>;
  return <form className="form-stack branding-settings branding-reference-layout" onSubmit={submit}>
    <PageHeader title="System branding & media" description="Manage the logo, sign-in imagery and Overview banner for your organization."
      actions={<div className="button-group">
        <button type="button" className="button button--secondary" disabled={save.isPending} onClick={() => setDraft(brandingDefaults)}>Reset to default</button>
        <button className="button button--primary" disabled={save.isPending || !draft}>{save.isPending ? 'Publishing…' : 'Save changes'}</button>
      </div>} />
    <Callout>Saved changes appear on Overview for every role. The logo and sign-in media update on open pages within a few seconds.</Callout>
    {error && <Callout tone="error">{error}</Callout>}
    <fieldset disabled={save.isPending} className="branding-grid">
      <Panel title="Sign-in & Overview Media" icon={<PictureOutlined />} className="branding-panel"
        actions={<span className="status-pill"><i /> Active</span>}>
        <figure className="branding-media-card">
          <img className="branding-preview" src={settings.hero || defaultHero} alt="Sign-in hero preview" style={{ objectPosition: settings.position }} />
          <figcaption>
            <span>Current sign-in background · {settings.hero ? 'Organization image' : 'Flight Simulator Hangar'}</span>
            <div className="button-group">
              <button type="button" className="branding-text-action" onClick={() => window.open(settings.hero || defaultHero, '_blank', 'noopener,noreferrer')}>View full</button>
              <ImageField id="branding-hero" label="Replace" photo onChange={file => void setImage('hero', file)} />
              {settings.hero && <button type="button" className="branding-text-action" onClick={() => edit({ hero: null })}>Delete</button>}
            </div>
          </figcaption>
        </figure>
        <ImageField id="branding-hero-upload" label="Upload new media" photo onChange={file => void setImage('hero', file)} />
        <small className="branding-help">Recommended: 1920 × 1080 px · Max 1 MB · JPG, PNG, WebP</small>
        <Field id="branding-position" label="Image position"><WorkspaceSelect id="branding-position" value={settings.position}
          options={['center', 'left', 'right'].map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }))}
          onChange={position => edit({ position: position as Settings['position'] })} /></Field>
        <label className="branding-toggle"><input type="checkbox" checked={settings.syncHero} onChange={event => edit({ syncHero: event.target.checked })} /> Use the same image on Overview</label>
        {!settings.syncHero && <>
          <img className="branding-preview" src={settings.overview || defaultHero} alt="Overview banner preview" />
          <ImageField id="branding-overview" label="Upload Overview image (optional)" photo onChange={file => void setImage('overview', file)} />
        </>}
        <Field id="branding-headline" label="Sign-in headline"><input id="branding-headline" value={settings.headline} required maxLength={60} onChange={e => edit({ headline: e.target.value })} /><small>{settings.headline.length} / 60 · Headline shown on the public sign-in portal.</small></Field>
      </Panel>
      <Panel title="Corporate identity & announcements" icon={<PictureOutlined />} className="branding-panel">
        <div className="branding-logo-frame"><img className="branding-logo-preview" src={settings.logo || '/hatsoff-logo.svg'} alt="Organization logo preview" /></div>
        <div className="button-group">
          <ImageField id="branding-logo" label="Upload logo" onChange={file => void setImage('logo', file)} />
          {settings.logo && <button type="button" className="button button--secondary" onClick={() => edit({ logo: null })}>Remove logo</button>}
        </div>
        <small className="branding-help">SVG or PNG with transparent background · Max 1 MB</small>
        <Field id="branding-announcement" label="Overview announcement"><textarea id="branding-announcement" value={settings.announcement} maxLength={200} rows={4}
          onChange={e => edit({ announcement: e.target.value })} /><small className="branding-counter">{settings.announcement.length} / 200</small></Field>
        <div className="branding-accent-section">
          <h3>Portal Theme Accents</h3><p>Quick Brand Settings</p>
          <div className="form-grid">
            <Field id="branding-accent" label="Primary Accent Color"><input id="branding-accent" type="color" value={settings.primaryAccentColor}
              onChange={event => edit({ primaryAccentColor: event.target.value })} /></Field>
            <Field id="branding-brand-name" label="Brand Name Display"><input id="branding-brand-name" maxLength={60} minLength={2}
              value={settings.brandName} onChange={event => edit({ brandName: event.target.value })} /></Field>
          </div>
        </div>
        {branding.data?.updatedAt && <small>Last published {new Date(branding.data.updatedAt).toLocaleString('en-IN')}</small>}
      </Panel>
    </fieldset>
  </form>;
}

function ImageField({ id, label, photo, onChange }: { id: string; label: string; photo?: boolean; onChange: (file?: File) => void }) {
  const Icon = photo ? CameraOutlined : UploadOutlined;
  return <label className="branding-upload" htmlFor={id}>
    <Icon aria-hidden="true" /><span>{label}</span>
    <input id={id} type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { onChange(e.target.files?.[0]); e.currentTarget.value = ''; }} />
  </label>;
}
