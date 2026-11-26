import React, { useState } from 'react';
import { authFetch, logout } from '../utils/auth';

/**
 * Account deletion, behind two deliberate steps: open the confirmation, then
 * re-enter the password. No undo exists for this one, so the friction is the
 * point — unlike removing an application, which is cheap to reverse.
 */
export default function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await authFetch('/api/auth/account', {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete the account.');
      logout();
      window.location.href = '/login?deleted=1';
    } catch (err) {
      setError(err.message === 'Failed to fetch' ? 'Could not reach the server.' : err.message);
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className="btn btn-quiet text-negative" onClick={() => setOpen(true)}>
        Delete account
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="max-w-[380px]">
      <p className="text-body">
        This permanently removes your profile, resume text and every tracked application, and
        revokes Gmail access. It cannot be undone.
      </p>
      <label className="mt-4 block text-body font-medium" htmlFor="delete-password">
        Password
      </label>
      <input
        id="delete-password"
        type="password"
        className="field mt-2"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="current-password"
        autoFocus
        required
      />
      {error && <p role="alert" className="mt-3 text-body text-negative">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="submit" className="btn btn-danger" disabled={busy || !password}>
          {busy ? 'Deleting…' : 'Delete permanently'}
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => {
            setOpen(false);
            setPassword('');
            setError('');
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
