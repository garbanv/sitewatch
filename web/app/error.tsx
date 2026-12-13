'use client';

import { CloudOff, RotateCw } from 'lucide-react';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="card empty">
      <span className="empty-icon">
        <CloudOff aria-hidden="true" />
      </span>
      <h2>Can&rsquo;t load data</h2>
      <p>
        The dashboard couldn&rsquo;t get an answer from the SiteWatch API. Check that the server is running and that{' '}
        <code>API_URL</code> and <code>ADMIN_TOKEN</code> in <code>.env.local</code> match the server&rsquo;s settings.
      </p>
      <button type="button" className="btn btn-primary" onClick={() => reset()}>
        <RotateCw aria-hidden="true" />
        Try again
      </button>
    </main>
  );
}
