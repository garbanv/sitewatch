'use client';

import { Plus, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { createSite } from '@/app/actions';
import { INTERVAL_PRESETS } from '@/lib/interval';

export function AddSite({ openByDefault = false, label = 'Add site' }: { openByDefault?: boolean; label?: string }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (openByDefault) ref.current?.showModal();
  }, [openByDefault]);

  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => ref.current?.showModal()}>
        <Plus aria-hidden="true" />
        {label}
      </button>
      <dialog
        ref={ref}
        className="dialog"
        aria-labelledby="add-title"
        onClick={(e) => {
          if (e.target === ref.current) ref.current?.close();
        }}
      >
        <form action={createSite}>
          <div className="dialog-head">
            <h2 id="add-title">Add a site</h2>
            <p>We check it from here and show you when it is down or slow.</p>
          </div>
          <div className="form-grid">
            <div className="field field-wide">
              <label htmlFor="add-name">Name</label>
              <input id="add-name" name="name" required maxLength={100} placeholder="Marketing site" autoComplete="off" />
            </div>
            <div className="field field-wide">
              <label htmlFor="add-url">Address</label>
              <input id="add-url" name="url" type="url" required placeholder="https://example.com" autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="add-interval">Check every</label>
              <input
                id="add-interval"
                name="check_interval"
                defaultValue="1m"
                list="add-intervals"
                required
                autoComplete="off"
                aria-describedby="add-interval-hint"
              />
              <datalist id="add-intervals">
                {INTERVAL_PRESETS.map((preset) => (
                  <option key={preset} value={preset} />
                ))}
              </datalist>
              <span className="hint" id="add-interval-hint">
                e.g. 30s, 5m, 6hrs, 48hrs, daily, weekly, monthly
              </span>
            </div>
            <div className="field">
              <label htmlFor="add-keyword">Page must contain</label>
              <input id="add-keyword" name="keyword" maxLength={200} placeholder="Optional" autoComplete="off" />
            </div>
            <p className="hint field-wide">
              The keyword is text that only appears when the page works. A check fails if it is missing, even when the
              server answers.
            </p>
            <label className="switch field-wide">
              <input className="switch-input" name="browser_check" type="checkbox" role="switch" />
              Check in a real browser
            </label>
            <div className="field field-wide">
              <label htmlFor="add-wait">Wait for element</label>
              <input id="add-wait" name="wait_for_selector" maxLength={300} placeholder="Optional, e.g. #products li" autoComplete="off" />
              <span className="hint">
                With a real browser, the page is loaded like a visitor would see it, including data loaded by
                JavaScript. The check fails if this CSS selector or the keyword doesn&rsquo;t show up. Runs at most once
                a minute.
              </span>
            </div>
          </div>
          <div className="card-foot">
            <button type="button" className="btn btn-secondary" onClick={() => ref.current?.close()}>
              <X aria-hidden="true" />
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Add site
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
