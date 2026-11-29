import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../api/client';
import type { InstituteSettingsDto } from '../api/types';
import { useAuth } from '../auth/AuthContext';

export const DEFAULT_INSTITUTE_NAME = 'Chemistry Point';
export const DEFAULT_INSTITUTE_SUBTITLE = 'Jhansi';
const STORAGE_KEY = 'coachingos.instituteName';

function readCachedInstituteName(): string {
  try {
    const cached = window.localStorage.getItem(STORAGE_KEY);
    if (cached && cached.trim()) {
      return cached.trim();
    }
  } catch {
    /* ignore storage errors in restricted contexts */
  }
  return DEFAULT_INSTITUTE_NAME;
}

export function cacheInstituteName(name: string | null | undefined): void {
  const cleaned = (name ?? '').trim();
  if (!cleaned) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, cleaned);
    window.dispatchEvent(new CustomEvent('coachingos:institute-name', { detail: cleaned }));
  } catch {
    /* ignore storage errors */
  }
}

/**
 * Reads the institute name from Institute Settings (when available in React Query cache,
 * fetched for Admin, or cached from a receipt/settings response) with a safe fallback to
 * "Chemistry Point" while loading or if any request fails. Also keeps `document.title`
 * synchronized to the institute name.
 */
export function useInstituteBrand(): { instituteName: string } {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [cachedName, setCachedName] = useState<string>(() => readCachedInstituteName());

  const adminSettingsQuery = useQuery({
    queryKey: ['admin', 'settings'],
    enabled: user?.role === 'ADMIN' && !user?.mustChangePassword,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data } = await apiRequest<InstituteSettingsDto>('/admin/settings');
      return data;
    },
  });

  const existingCachedSettings = queryClient.getQueryData<InstituteSettingsDto>([
    'admin',
    'settings',
  ]);

  const resolvedFromSettings =
    adminSettingsQuery.data?.instituteName?.trim() ||
    existingCachedSettings?.instituteName?.trim() ||
    '';

  useEffect(() => {
    if (resolvedFromSettings) {
      cacheInstituteName(resolvedFromSettings);
      setCachedName(resolvedFromSettings);
    }
  }, [resolvedFromSettings]);

  useEffect(() => {
    const handler = (e: Event) => {
      const next = (e as CustomEvent<string>).detail;
      if (typeof next === 'string' && next.trim()) {
        setCachedName(next.trim());
      }
    };
    window.addEventListener('coachingos:institute-name', handler);
    return () => window.removeEventListener('coachingos:institute-name', handler);
  }, []);

  const instituteName = resolvedFromSettings || cachedName || DEFAULT_INSTITUTE_NAME;

  useEffect(() => {
    document.title = instituteName;
  }, [instituteName]);

  return { instituteName };
}
