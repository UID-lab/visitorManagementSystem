import { defaultHero, useBranding } from '../lib/branding';
import { startSession } from '../lib/session';
import axios from 'axios';
import { FormEvent, useState } from 'react';
import { ArrowRightOutlined, EyeInvisibleOutlined, EyeOutlined, LockOutlined, MailOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from '../ui/Toast';
import { ThemeToggle } from '../ui/Theme';
import { Brand, Callout } from '../ui/components';

export function Login() {
  const { settings, ready } = useBranding(true);
  const navigate = useNavigate();
  const client = useQueryClient();
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setRecovery(false);
    const form = new FormData(event.currentTarget);
    try {
      const { data } = await axios.post('/v1/auth/login', {
        email: form.get('email'),
        password: form.get('password'),
      });
      if (!data.accessToken) {
        setError('This account requires an additional authentication step.');
        toast('Additional authentication required.', 'status');
        return;
      }
      startSession(data);
      client.clear();
      toast('Signed in.', 'success');
      navigate('/', { replace: true });
    } catch (err) {
      setRecovery(axios.isAxiosError(err) && err.response?.data?.code === 'PASSWORD_HELP');
      toast('Could not sign in.', 'error');
      setError(axios.isAxiosError(err) ? err.response?.data?.message ?? 'Could not sign in' : 'Could not sign in');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="sign-in">
      <div className="sign-in-art aviation-art">
        {ready && <img className="aviation-media" src={settings.hero || defaultHero} alt="" style={{ objectPosition: settings.position }} />}
        {ready && <p>{settings.headline}</p>}
      </div>
      <div className="sign-in-main">
        <ThemeToggle />
        <div className="sign-in-content">
          <div className="sign-in-brand"><Brand publicOnly /></div>
          <h1>Sign in to HATSOFF Visitor Management</h1>
          <p className="sign-in-description">Use your staff account to continue.</p>
          <form className="form-stack" onSubmit={submit} aria-busy={submitting}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <div className="input-with-icon">
                <MailOutlined aria-hidden="true" />
                <input id="email" name="email" type="email" autoComplete="username" placeholder="name@hal.example.com" required />
              </div>
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <div className="input-with-icon">
                <LockOutlined aria-hidden="true" />
                <input id="password" name="password" type={passwordVisible ? 'text' : 'password'} autoComplete="current-password" required />
                <button type="button" className="password-visibility-toggle"
                  aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                  aria-pressed={passwordVisible} onClick={() => setPasswordVisible(visible => !visible)}>
                  {passwordVisible ? <EyeInvisibleOutlined aria-hidden="true" /> : <EyeOutlined aria-hidden="true" />}
                </button>
              </div>
            </div>
            {error && <Callout tone="error">{error}</Callout>}
            {recovery && <Callout tone="warning">Need help signing in? Submit a password reset request.</Callout>}
            <Link to="/forgot-password">Forgot password?</Link>
            <button className="button button--primary sign-in-submit" disabled={submitting}>
              {submitting ? 'Signing in…' : 'Sign in'} <ArrowRightOutlined aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
