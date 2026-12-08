import axios from 'axios';
import { FormEvent, useState } from 'react';

export function Login() {
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      const { data } = await axios.post('/v1/auth/login', {
        email: form.get('email'),
        password: form.get('password'),
      });
      if (!data.accessToken) {
        setError('This account requires an additional authentication step.');
        return;
      }
      localStorage.setItem('at', data.accessToken);
      localStorage.setItem('rt', data.refreshToken);
      localStorage.setItem('user', JSON.stringify(data.user));
      location.assign('/');
    } catch (err) {
      setError(axios.isAxiosError(err) ? err.response?.data?.message ?? 'Could not sign in' : 'Could not sign in');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="mb-6 text-2xl font-bold text-hal-blue">Sign in to HAL Visitor Management</h1>
      <form className="grid gap-4" onSubmit={submit}>
        <label className="grid gap-1">Email
          <input className="rounded border p-2" name="email" type="email" autoComplete="username" required />
        </label>
        <label className="grid gap-1">Password
          <input className="rounded border p-2" name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button className="rounded bg-hal-blue p-3 text-white" disabled={submitting}>Sign in</button>
      </form>
    </main>
  );
}
