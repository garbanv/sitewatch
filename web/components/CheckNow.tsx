'use client';

import { LoaderCircle, RefreshCw } from 'lucide-react';
import { useFormStatus } from 'react-dom';
import { checkSiteNow } from '@/app/actions';

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-secondary check-now" disabled={pending} aria-live="polite">
      {pending ? <LoaderCircle className="spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
      {pending ? 'Checking…' : 'Check now'}
    </button>
  );
}

/**
 * Runs every check of the site straight away and reloads the page with the results. A real check:
 * failures count towards the site going down and can send alerts.
 */
export function CheckNowButton({ siteId, tab, range }: { siteId: string; tab: string; range: string }) {
  return (
    <form action={checkSiteNow.bind(null, siteId)}>
      <input type="hidden" name="tab" value={tab} />
      <input type="hidden" name="range" value={range} />
      <SubmitButton />
    </form>
  );
}
