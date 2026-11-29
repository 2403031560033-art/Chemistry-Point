import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Navigate, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ApiClientError } from '../../lib/api/types';
import { homePathForRole, useAuth } from '../../lib/auth/AuthContext';
import { useInstituteBrand } from '../../lib/brand/useInstituteBrand';

const signInSchema = z.object({
  loginId: z.string().trim().min(1, 'Enter your Student ID, Teacher ID or Admin username.'),
  password: z.string().min(1, 'Enter your password.'),
});

type SignInFormValues = z.infer<typeof signInSchema>;

export function SignInPage() {
  const { user, login } = useAuth();
  const { instituteName } = useInstituteBrand();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInFormValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { loginId: '', password: '' },
  });

  if (user) {
    if (user.mustChangePassword) {
      return <Navigate to="/change-password" replace />;
    }
    return <Navigate to={homePathForRole(user.role)} replace />;
  }

  const onSubmit = async (values: SignInFormValues) => {
    setServerError(null);
    try {
      const loggedIn = await login(values.loginId, values.password);
      if (loggedIn.mustChangePassword) {
        navigate('/change-password', { replace: true });
      } else {
        navigate(homePathForRole(loggedIn.role), { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError('Unable to reach the server. Please try again.');
      }
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-beige px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-8 shadow-sm">
        <div className="mb-6">
          <div className="flex flex-col items-center text-center">
            <div className="p-2">
              <img
                src="/brand/logo-brown.png"
                alt={`${instituteName} logo`}
                width={93}
                height={96}
                className="h-24 w-auto object-contain"
              />
            </div>
            <span className="mt-1 text-lg font-bold tracking-tight text-brand-brown">
              {instituteName}
            </span>
            <p className="mt-0.5 text-xs font-medium uppercase tracking-wider text-brand-muted">
              Jhansi
            </p>
          </div>
          <h1 className="mt-5 text-2xl font-bold text-brand-brown">Sign in to your portal</h1>
          <p className="mt-1 text-sm text-brand-muted">
            Use the ID and password given to you by the institute administrator.
          </p>
        </div>

        {serverError ? (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-brand-error/40 bg-brand-error/10 px-4 py-3 text-sm text-brand-error"
          >
            {serverError}
          </div>
        ) : null}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div>
            <label htmlFor="loginId" className="block text-sm font-semibold text-brand-text">
              ID (Student ID / Teacher ID / Username)
            </label>
            <input
              id="loginId"
              type="text"
              autoComplete="username"
              aria-invalid={errors.loginId ? 'true' : 'false'}
              aria-describedby={errors.loginId ? 'loginId-error' : undefined}
              className="mt-1.5 w-full rounded-xl border border-brand-border bg-white px-3.5 py-2.5 text-sm text-brand-text placeholder:text-brand-muted/70"
              placeholder="e.g. STU-0001 or TCH-001"
              {...register('loginId')}
            />
            {errors.loginId ? (
              <p id="loginId-error" role="alert" className="mt-1 text-xs font-medium text-brand-error">
                {errors.loginId.message}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-semibold text-brand-text">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              aria-invalid={errors.password ? 'true' : 'false'}
              aria-describedby={errors.password ? 'password-error' : undefined}
              className="mt-1.5 w-full rounded-xl border border-brand-border bg-white px-3.5 py-2.5 text-sm text-brand-text"
              {...register('password')}
            />
            {errors.password ? (
              <p id="password-error" role="alert" className="mt-1 text-xs font-medium text-brand-error">
                {errors.password.message}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-brand-brown px-4 py-2.5 text-sm font-semibold text-brand-surface transition hover:bg-brand-brown-hover disabled:opacity-60"
          >
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <div className="mt-6 rounded-xl bg-brand-blue-pale px-4 py-3 text-xs text-brand-text">
          Forgot your password? Contact the institute office to have the administrator set a new temporary password.
        </div>

        <p className="mt-4 text-center text-[11px] font-medium text-brand-muted">
          Powered by CoachingOS
        </p>
      </div>
    </main>
  );
}
