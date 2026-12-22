import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftOutlined, CheckCircleOutlined, LockOutlined } from '@ant-design/icons';
import axios from 'axios';
import { Brand, Callout, Field } from '../ui/components';
import { ThemeToggle } from '../ui/Theme';

export function PasswordRecovery({ completing = false }: { completing?: boolean }) {
  const [token] = useState(() => completing ? window.location.hash.slice(1) : '');
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [visible, setVisible] = useState(false);
  const title = done ? completing ? 'Password updated' : 'Reset request submitted' : completing ? 'Set new password' : 'Forgot password';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    setError('');
    if (completing && password !== form.get('confirm')) { setError('The passwords must match.'); return; }
    if (completing && password.length < 5) { setError('Use at least 5 characters.'); return; }
    if (completing && (!/[A-Z]/.test(password) || !/[^A-Za-z\s]/.test(password))) {
      setError('Include an uppercase letter and a number or symbol.'); return;
    }
    setPending(true);
    try {
      await axios.post('/v1/auth/password-reset/' + (completing ? 'complete' : 'request'),
        completing ? { token, password } : { email: form.get('email') });
      if (completing) window.history.replaceState(null, '', window.location.pathname);
      setDone(true);
    } catch (error) {
      setError(axios.isAxiosError(error) && error.response?.status === 429 ? 'Too many attempts. Try again in a minute.' :
        completing ? 'Could not update the password. Check your reset link or request another.' : 'Could not submit the request. Please try again.');
    } finally { setPending(false); }
  }
  return <main className="recovery-screen">
    <section className="recovery-card" aria-labelledby="recovery-title">
      <div className="recovery-brand"><Brand publicOnly /><ThemeToggle /></div>
      <span className="icon-tile" aria-hidden="true">{done ? <CheckCircleOutlined /> : <LockOutlined />}</span>
      <h1 id="recovery-title">{title}</h1>
      <p>{done ? completing ? 'Sign in with your new password.' : 'If the email matches an eligible account, an administrator will review your request.'
        : completing ? 'Choose a new password for your HATSOFF account.' : 'Enter your registered email to request a one-time reset link.'}</p>
      {!done && <form className="form-stack" onSubmit={submit} aria-busy={pending}>
        {completing ? <>
          <Field id="recovery-password" label="New password"><input id="recovery-password" name="password" type={visible ? 'text' : 'password'}
            autoComplete="new-password" required minLength={5} maxLength={128} /></Field>
          <Field id="recovery-confirm" label="Confirm new password"><input id="recovery-confirm" name="confirm" type={visible ? 'text' : 'password'}
            autoComplete="new-password" required minLength={12} maxLength={128} /></Field>
          <label className="recovery-visibility"><input type="checkbox" checked={visible} onChange={event => setVisible(event.target.checked)} /> Show passwords</label>
          <p>Use at least 5 characters, including an uppercase letter and a number or symbol.</p>
        </> : <Field id="recovery-email" label="Email address"><input id="recovery-email" name="email" type="email" autoComplete="email" required maxLength={255} /></Field>}
        {error && <Callout tone="error">{error}</Callout>}
        {completing && !token && <Callout tone="error">Open the one-time link sent by your administrator.</Callout>}
        <button className="button button--primary" disabled={pending || (completing && !token)}>{pending ? 'Working…' : completing ? 'Update password' : 'Submit reset request'}</button>
      </form>}
      <Link className="button button--secondary" to="/login"><ArrowLeftOutlined aria-hidden="true" /> Back to sign in</Link>
    </section>
  </main>;
}
