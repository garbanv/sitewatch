import { SearchX } from 'lucide-react';
import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="card empty">
      <span className="empty-icon">
        <SearchX aria-hidden="true" />
      </span>
      <h2>Site not found</h2>
      <p>It may have been deleted.</p>
      <Link href="/" className="btn btn-primary">
        Back to all sites
      </Link>
    </main>
  );
}
