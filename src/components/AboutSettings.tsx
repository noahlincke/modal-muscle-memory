import { useState } from 'react';

const pianos = [
  {
    name: 'Grand',
    credit: 'Salamander Grand Piano V3 by Alexander Holm, licensed under CC BY 3.0. Trimmed, normalized, faded, mixed to mono and converted to MP3.',
    source: 'freepats.zenvoid.org/Piano/acoustic-grand-piano.html',
    license: 'creativecommons.org/licenses/by/3.0',
  },
  { name: 'Upright', credit: 'Upright Piano KW by Gonzalo and Roberto for FreePats, CC0 1.0.' },
  { name: 'Electric', credit: 'FM Synthesized Piano #1 by Roberto for FreePats, CC0 1.0.' },
];

export function AboutSettings({ accounts }: { accounts: boolean }) {
  const [notices, setNotices] = useState<string>();
  const [failed, setFailed] = useState(false);

  async function loadNotices() {
    if (notices) return;
    setFailed(false);
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}licenses.txt`);
      if (!response.ok) throw new Error('Notices unavailable');
      setNotices(await response.text());
    } catch {
      setFailed(true);
    }
  }

  return (
    <section className="settings-section about-settings">
      <h3>Privacy</h3>
      <p>
        {accounts
          ? 'Practice saves on this device. If you sign in, your settings, progress and practice history also sync to your account.'
          : 'Your practice, settings and takes stay on this device. This app has no accounts, ads or tracking.'}
      </p>
      <p>Microphone audio is analyzed on this device as you play. It is never recorded or uploaded.</p>

      <h3>Piano sounds</h3>
      {pianos.map(({ name, credit, source, license }) => (
        <p key={name}>
          <strong>{name}:</strong> {credit}
          {source && <span className="about-source">{source}</span>}
          {license && <span className="about-source">{license}</span>}
        </p>
      ))}

      <h3>Practice band</h3>
      <p>
        Original arrangements, made with CC0 1.0 recordings from FreePats (Roberto, Gonzalo, Andrea Biasior, Xavimart)
        and the Versilian Community Sample Library by Versilian Studios LLC.
      </p>

      <details className="settings-advanced" onToggle={event => { if (event.currentTarget.open) void loadNotices(); }}>
        <summary>Open source licenses</summary>
        {failed ? <p role="alert">Couldn’t open the licenses. Close this section and try again.</p>
          : <pre className="about-notices">{notices ?? 'Loading…'}</pre>}
      </details>
    </section>
  );
}
