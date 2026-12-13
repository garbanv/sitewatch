import { Check, CircleAlert } from 'lucide-react';

export function Notice({ error, saved }: { error?: string; saved?: string }) {
  if (error) {
    return (
      <p className="notice tone-down" role="alert">
        <CircleAlert aria-hidden="true" />
        {error}
      </p>
    );
  }
  if (saved) {
    return (
      <p className="notice tone-up" role="status">
        <Check aria-hidden="true" />
        {saved}
      </p>
    );
  }
  return null;
}
