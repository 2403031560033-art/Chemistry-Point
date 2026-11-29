import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { apiRequest } from '../../lib/api/client';
import { ApiClientError, type UserDto } from '../../lib/api/types';
import { homePathForRole, useAuth } from '../../lib/auth/AuthContext';
import { useInstituteBrand } from '../../lib/brand/useInstituteBrand';

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password.'),
    newPassword: z
      .string()
      .min(8, 'Use at least 8 characters.')
      .max(128, 'Use at most 128 characters.'),
    confirmPassword: z.string().min(1, 'Confirm your new password.'),
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ['newPassword'],
    message: 'Choose a new password that is different from your current one.',
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'New password and confirmation do not match.',
  });

type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

export function ChangePasswordPage() {
  const { user, setUser, logout } = useAuth();
  const { instituteName } = useInstituteBrand();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isForced = Boolean(user?.mustChangePassword);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const onSubmit = async (values: ChangePasswordValues) => {
    setServerError(null);
    setSuccessMessage(null);
    try {
      const { data } = await apiRequest<{ user: UserDto }>('/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
        },
      });
      setUser(data.user);
      reset();
      if (isForced) {
        navigate(homePathForRole(data.user.role), { replace: true });
      } else {
        setSuccessMessage('Your password has been updated.');
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError('Unable to change password. Please try again.');
      }
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-beige px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-8 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 p-2">
            <img
              src="/brand/logo-brown.png"
              alt={`${instituteName} logo`}
              width={31}
              height={32}
              className="h-8 w-auto shrink-0 object-contain"
            />
            <span className="text-sm font-bold text-brand-brown">{instituteName}</span>
          </div>
          <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-xs font-semibold text-brand-text">
            {user?.loginId}
          </span>
        </div>

        <h1 className="mt-4 text-2xl font-bold text-brand-brown">
          {isForced ? 'Set your personal password' : 'Change password'}
        </h1>
        <p className="mt-1 text-sm text-brand-muted">
          {isForced
            ? 'For your security, you must replace the temporary password set by the administrator before continuing.'
            : 'Choose a strong password of at least 8 characters that is different from your current one.'}
        </p>

        {serverError ? (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-brand-error/40 bg-brand-error/10 px-4 py-3 text-sm text-brand-error"
          >
            {serverError}
          </div>
        ) : null}

        {successMessage ? (
          <div
            role="status"
            className="mt-4 rounded-xl border border-brand-success/40 bg-brand-success/10 px-4 py-3 text-sm text-brand-success"
          >
            {successMessage}
          </div>
        ) : null}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-5 space-y-4">
          <div>
            <label htmlFor="currentPassword" className="block text-sm font-semibold text-brand-text">
              Current password
            </label>
            <input
              id="currentPassword"
              type="password"
              autoComplete="current-password"
              aria-invalid={errors.currentPassword ? 'true' : 'false'}
              aria-describedby={errors.currentPassword ? 'currentPassword-error' : undefined}
              className="mt-1.5 w-full rounded-xl border border-brand-border bg-white px-3.5 py-2.5 text-sm text-brand-text"
              {...register('currentPassword')}
            />
            {errors.currentPassword ? (
              <p id="currentPassword-error" role="alert" className="mt-1 text-xs font-medium text-brand-error">
                {errors.currentPassword.message}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="newPassword" className="block text-sm font-semibold text-brand-text">
              New password
            </label>
            <input
              id="newPassword"
              type="password"
              autoComplete="new-password"
              aria-invalid={errors.newPassword ? 'true' : 'false'}
              aria-describedby={errors.newPassword ? 'newPassword-error' : 'newPassword-hint'}
              className="mt-1.5 w-full rounded-xl border border-brand-border bg-white px-3.5 py-2.5 text-sm text-brand-text"
              {...register('newPassword')}
            />
            <p id="newPassword-hint" className="mt-1 text-xs text-brand-muted">
              At least 8 characters, not a common password, and different from your current password.
            </p>
            {errors.newPassword ? (
              <p id="newPassword-error" role="alert" className="mt-1 text-xs font-medium text-brand-error">
                {errors.newPassword.message}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="confirmPassword" className="block text-sm font-semibold text-brand-text">
              Confirm new password
            </label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              aria-invalid={errors.confirmPassword ? 'true' : 'false'}
              aria-describedby={errors.confirmPassword ? 'confirmPassword-error' : undefined}
              className="mt-1.5 w-full rounded-xl border border-brand-border bg-white px-3.5 py-2.5 text-sm text-brand-text"
              {...register('confirmPassword')}
            />
            {errors.confirmPassword ? (
              <p id="confirmPassword-error" role="alert" className="mt-1 text-xs font-medium text-brand-error">
                {errors.confirmPassword.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 pt-2 sm:flex-row">
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 rounded-xl bg-brand-brown px-4 py-2.5 text-sm font-semibold text-brand-surface transition hover:bg-brand-brown-hover disabled:opacity-60"
            >
              {isSubmitting ? 'Saving…' : 'Save new password'}
            </button>
            {!isForced && user ? (
              <button
                type="button"
                onClick={() => navigate(homePathForRole(user.role))}
                className="rounded-xl border border-brand-border bg-white px-4 py-2.5 text-sm font-semibold text-brand-text hover:bg-brand-beige"
              >
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-xl border border-brand-border bg-white px-4 py-2.5 text-sm font-semibold text-brand-text hover:bg-brand-beige"
              >
                Sign out
              </button>
            )}
          </div>
        </form>
      </div>
    </main>
  );
}
