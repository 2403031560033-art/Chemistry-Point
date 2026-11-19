import { Link } from 'react-router-dom';
import { homePathForRole, useAuth } from '../../lib/auth/AuthContext';

function StatusCard({
  title,
  subtitle,
  actionLabel,
  actionTo,
}: {
  title: string;
  subtitle: string;
  actionLabel: string;
  actionTo: string;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-beige px-4 py-12">
      <section className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-8 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-3 w-3 rotate-45 bg-brand-brown" />
          <span className="text-sm font-bold tracking-wide text-brand-brown">CoachingOS</span>
        </div>
        <h1 className="text-2xl font-bold text-brand-brown">{title}</h1>
        <p className="mt-2 text-sm text-brand-muted">{subtitle}</p>
        <div className="mt-6">
          <Link
            to={actionTo}
            className="inline-flex items-center justify-center rounded-xl bg-brand-brown px-5 py-2.5 text-sm font-semibold text-brand-surface transition hover:bg-brand-brown-hover"
          >
            {actionLabel}
          </Link>
        </div>
      </section>
    </main>
  );
}

export function UnauthorizedPage() {
  const { user } = useAuth();
  const target = user ? homePathForRole(user.role) : '/sign-in';
  return (
    <StatusCard
      title="Access denied (403)"
      subtitle="Your account does not have permission to open this page."
      actionLabel={user ? 'Back to your portal' : 'Go to sign in'}
      actionTo={target}
    />
  );
}

export function SessionExpiredPage() {
  return (
    <StatusCard
      title="Session expired"
      subtitle="Your 7-day session has ended or you signed out. Please sign in again to continue."
      actionLabel="Sign in again"
      actionTo="/sign-in"
    />
  );
}

export function SignedInElsewherePage() {
  return (
    <StatusCard
      title="Signed in elsewhere"
      subtitle="You were signed out on this device because your account was signed in on another device."
      actionLabel="Sign in here instead"
      actionTo="/sign-in"
    />
  );
}

export function NotFoundPage() {
  const { user } = useAuth();
  const target = user ? homePathForRole(user.role) : '/sign-in';
  return (
    <StatusCard
      title="Page not found"
      subtitle="The page you requested does not exist."
      actionLabel={user ? 'Back to dashboard' : 'Go to sign in'}
      actionTo={target}
    />
  );
}
