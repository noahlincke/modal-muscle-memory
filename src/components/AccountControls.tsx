import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SaveStatus } from '../lib/auth/accountSync';
import type { ImportResult } from '../lib/auth/usePracticeSave';
import { storedProgress } from '../lib/storage/progressStore';

export interface PracticeAccount {
  client: SupabaseClient | null;
  email?: string;
  signedIn: boolean;
  hasLegacy: boolean;
  status: SaveStatus;
  syncNow: () => void;
  importGuest: () => Promise<ImportResult>;
  recoverLegacy: () => Promise<ImportResult>;
}

const descriptions: Record<SaveStatus, string> = {
  local: 'Local only',
  pending: 'Changes waiting to sync',
  syncing: 'Syncing…',
  synced: 'Synced',
  error: 'Couldn’t sync. Retry here or reconnect to check for changes.',
  storage: 'Device storage unavailable. Changes may be lost on close.',
};

export function AccountControls({ account }: { account: PracticeAccount }) {
  const { client, email, signedIn, status, syncNow, importGuest, hasLegacy, recoverLegacy } = account;
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmImport, setConfirmImport] = useState<'guest' | 'legacy' | null>(null);
  const native = window.location.protocol === 'practice:';

  async function confirm() {
    setBusy(true);
    setMessage('');
    try {
      const result = await (confirmImport === 'legacy' ? recoverLegacy() : importGuest());
      if (result === 'missing') setMessage('Couldn’t read that save. The original copy is unchanged.');
      else if (result === 'storage') setMessage('Couldn’t save to this device. The original copy is unchanged.');
      else setMessage(signedIn
        ? 'Practice added to this account on this device. Check sync status above.'
        : 'Older practice added to guest practice on this device.');
    } finally {
      setConfirmImport(null);
      setBusy(false);
    }
  }

  async function run(action: () => Promise<{ error: { message: string } | null }>, success = '') {
    setBusy(true);
    setMessage('');
    try {
      const { error } = await action();
      setMessage(error?.message ?? success);
    } catch {
      setMessage('Couldn’t reach the account service. Try again when connected.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-section">
      <p className="settings-meta" role="status">
        {email ? `Signed in as ${email} · ` : ''}{descriptions[status]}
      </p>
      {hasLegacy && (!signedIn || email) && (
        <>
          <p className="settings-help">
            An older version saved guest and signed-in practice together. We can’t tell who owns the older save.
          </p>
          {confirmImport === 'legacy' ? (
            <>
              <p className="settings-help">
                Only recover your own practice. {signedIn
                  ? `This merges it into ${email} and syncs it to that account.`
                  : 'This makes it visible to anyone using guest practice on this device.'}
                {' '}The original copy stays on this device.
              </p>
              <div className="settings-actions">
                <button type="button" disabled={busy} onClick={confirm}>
                  {signedIn ? `Recover into ${email}` : 'Recover to guest practice'}
                </button>
                <button type="button" disabled={busy} onClick={() => setConfirmImport(null)}>Cancel</button>
              </div>
            </>
          ) : <button type="button" disabled={busy} onClick={() => setConfirmImport('legacy')}>Recover older practice…</button>}
        </>
      )}
      {client && <p className="settings-help">
        Practice without an account to keep saves on this device. Signing in syncs your email, practice settings,
        mastery, unlocks, scores, timing and history with the same Supabase account as noah.lincke.org/mmm.
        The app excludes audio, raw MIDI messages and input device IDs from cloud saves.
      </p>}
      {client && (signedIn ? (
        <>
          <div className="settings-actions">
            <button type="button" disabled={busy || status === 'syncing'} onClick={syncNow}>Sync Now</button>
            <button type="button" disabled={busy}
              onClick={() => run(() => client.auth.signOut({ scope: 'local' }))}>Sign Out</button>
          </div>
          <p className="settings-help">Signing out returns to guest practice. Your account save stays cached separately on this device.</p>
          {email && storedProgress() && (confirmImport === 'guest' ? (
            <>
              <p className="settings-help">Only import your own practice. A guest save can include older work from another person on this device. The guest copy will remain here.</p>
              <div className="settings-actions">
                <button type="button" disabled={busy} onClick={confirm}>Merge into {email}</button>
                <button type="button" disabled={busy} onClick={() => setConfirmImport(null)}>Cancel</button>
              </div>
            </>
          ) : <button type="button" disabled={busy} onClick={() => setConfirmImport('guest')}>Import guest practice…</button>)}
        </>
      ) : (
        <>
          <p className="settings-help">
            {native ? 'Enter the code from your email here. Opening a browser link signs in only on the web.'
              : 'Open the link from your email in this browser or enter the email code here.'}
            {' '}Guest practice stays separate until you import it.
          </p>
          <form className="settings-actions" onSubmit={event => {
            event.preventDefault();
            const emailRedirectTo = native ? 'https://noah.lincke.org/mmm/' : new URL(import.meta.env.BASE_URL, window.location.origin).href;
            void run(() => client.auth.signInWithOtp({ email: address.trim(), options: { emailRedirectTo } }),
              native ? 'Check your email for a code.' : 'Check your email for a sign-in link or code.');
          }}>
            <input className="settings-text-input" type="email" required autoComplete="email" aria-label="Email"
              placeholder="name@example.com" value={address} onChange={e => { setAddress(e.target.value); setCode(''); }} />
            <button type="submit" disabled={!address.trim() || busy}>{native ? 'Email code' : 'Email link'}</button>
          </form>
          <form className="settings-actions" onSubmit={event => {
            event.preventDefault();
            void run(() => client.auth.verifyOtp({ email: address.trim(), token: code.trim(), type: 'email' }));
            setCode('');
          }}>
            <input className="settings-text-input" type="text" autoComplete="one-time-code" required
              inputMode="numeric" pattern="[0-9]{6,10}" aria-label="Email code" placeholder="Email code"
              value={code} onChange={e => setCode(e.target.value)} />
            <button type="submit" className="primary" disabled={!address.trim() || busy || !code.trim()}>Sign in &amp; sync</button>
          </form>
        </>
      ))}
      {message && <p className="settings-meta" role="status">{message}</p>}
    </section>
  );
}
