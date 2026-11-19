import { AdminUsersPage } from './AdminUsersPage';
import { ProfileSettingsPage } from '../auth/ProfileSettingsPage';

export function AdminSettingsPage() {
  return (
    <div className="space-y-8">
      <ProfileSettingsPage />
      <hr className="border-brand-border" />
      <AdminUsersPage />
    </div>
  );
}
