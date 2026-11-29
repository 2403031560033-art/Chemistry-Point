import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import { ApiClientError, type InstituteSettingsDto, type UserDto } from '../../lib/api/types';
import { cacheInstituteName } from '../../lib/brand/useInstituteBrand';
import { ProfileSettingsPage } from '../auth/ProfileSettingsPage';
import { AdminUsersPage } from './AdminUsersPage';

export function AdminSettingsPage() {
  const queryClient = useQueryClient();
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Institute Settings state
  const [instituteName, setInstituteName] = useState('Chemistry Point');
  const [address, setAddress] = useState(
    'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi',
  );
  const [phone1, setPhone1] = useState('9336366995');
  const [phone2, setPhone2] = useState('8924078524');
  const [gstNumber, setGstNumber] = useState('');

  // Quick Create Manager state
  const [mgrLoginId, setMgrLoginId] = useState('');
  const [mgrName, setMgrName] = useState('');
  const [mgrPassword, setMgrPassword] = useState('');
  const [mgrPhone, setMgrPhone] = useState('');

  const settingsQuery = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: async () => {
      const { data } = await apiRequest<InstituteSettingsDto>('/admin/settings');
      return data;
    },
  });

  useEffect(() => {
    if (settingsQuery.data) {
      setInstituteName(settingsQuery.data.instituteName);
      setAddress(settingsQuery.data.address);
      setPhone1(settingsQuery.data.phone1);
      setPhone2(settingsQuery.data.phone2 ?? '');
      setGstNumber(settingsQuery.data.gstNumber ?? '');
    }
  }, [settingsQuery.data]);

  const saveSettingsMutation = useMutation({
    mutationFn: async () => {
      return apiRequest<InstituteSettingsDto>('/admin/settings', {
        method: 'PUT',
        body: {
          instituteName,
          address,
          phone1,
          phone2: phone2.trim() || null,
          gstNumber: gstNumber.trim() || null,
        },
      });
    },
    onSuccess: ({ data }) => {
      cacheInstituteName(data.instituteName);
      setBanner({ kind: 'success', text: 'Institute receipt settings updated.' });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to save institute settings.',
      });
    },
  });

  const createManagerMutation = useMutation({
    mutationFn: async () => {
      return apiRequest<UserDto>('/admin/managers', {
        method: 'POST',
        body: {
          loginId: mgrLoginId,
          name: mgrName,
          initialPassword: mgrPassword,
          phone: mgrPhone.trim() || null,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Created Manager account "${data.loginId}". They must change their password at first sign-in.`,
      });
      setMgrLoginId('');
      setMgrName('');
      setMgrPassword('');
      setMgrPhone('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to create Manager account.',
      });
    },
  });

  return (
    <div className="space-y-8">
      {banner ? (
        <div
          role={banner.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            banner.kind === 'success'
              ? 'border-brand-success/30 bg-brand-success/10 text-brand-success'
              : 'border-brand-error/30 bg-brand-error/10 text-brand-error'
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {/* Institute Receipt Details (D-31c, D-36) */}
      <section className="space-y-4 rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-brand-brown">
            Institute Receipt Details (Admin Only)
          </h2>
          <p className="text-xs text-brand-muted">
            Printed on every fee receipt. GST Number line is shown on receipts only if entered below.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveSettingsMutation.mutate();
          }}
          className="grid gap-3 sm:grid-cols-2"
        >
          <div>
            <label htmlFor="inst-name" className="block text-xs font-bold text-brand-text">
              Institute Name
            </label>
            <input
              id="inst-name"
              required
              value={instituteName}
              onChange={(e) => setInstituteName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="inst-gst" className="block text-xs font-bold text-brand-text">
              GST Number (Optional — hidden on receipts if blank)
            </label>
            <input
              id="inst-gst"
              value={gstNumber}
              onChange={(e) => setGstNumber(e.target.value)}
              placeholder="Leave blank if none"
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="inst-address" className="block text-xs font-bold text-brand-text">
              Institute Address
            </label>
            <input
              id="inst-address"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="inst-phone1" className="block text-xs font-bold text-brand-text">
              Phone 1
            </label>
            <input
              id="inst-phone1"
              required
              value={phone1}
              onChange={(e) => setPhone1(e.target.value)}
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="inst-phone2" className="block text-xs font-bold text-brand-text">
              Phone 2
            </label>
            <input
              id="inst-phone2"
              value={phone2}
              onChange={(e) => setPhone2(e.target.value)}
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={saveSettingsMutation.isPending}
              className="rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-white hover:bg-brand-brown-hover"
            >
              {saveSettingsMutation.isPending ? 'Saving…' : 'Save Institute Settings'}
            </button>
          </div>
        </form>
      </section>

      {/* Quick Create Manager Account */}
      <section className="space-y-4 rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-brand-brown">
            Create Fees Manager Account
          </h2>
          <p className="text-xs text-brand-muted">
            Managers have a fees-only portal to view fee accounts, upcoming/overdue lists, record payments, and print receipts.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createManagerMutation.mutate();
          }}
          className="grid gap-3 sm:grid-cols-4"
        >
          <div>
            <label htmlFor="mgr-login-id" className="block text-xs font-bold text-brand-text">
              Manager ID
            </label>
            <input
              id="mgr-login-id"
              required
              value={mgrLoginId}
              onChange={(e) => setMgrLoginId(e.target.value)}
              placeholder="MGR-01"
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="mgr-name" className="block text-xs font-bold text-brand-text">
              Manager Name
            </label>
            <input
              id="mgr-name"
              required
              value={mgrName}
              onChange={(e) => setMgrName(e.target.value)}
              placeholder="Rajesh Gupta"
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="mgr-password" className="block text-xs font-bold text-brand-text">
              Temporary Password
            </label>
            <input
              id="mgr-password"
              type="password"
              required
              value={mgrPassword}
              onChange={(e) => setMgrPassword(e.target.value)}
              placeholder="At least 8 chars"
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={createManagerMutation.isPending}
              className="w-full rounded-xl bg-brand-blue px-4 py-2 text-xs font-bold text-brand-text hover:bg-brand-blue-dark"
            >
              {createManagerMutation.isPending ? 'Creating…' : 'Create Manager'}
            </button>
          </div>
        </form>
      </section>

      <hr className="border-brand-border" />
      <ProfileSettingsPage />
      <hr className="border-brand-border" />
      <AdminUsersPage />
    </div>
  );
}
