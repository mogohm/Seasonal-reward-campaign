import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { campaignsFor, currentAdmin } from '@/server/auth/admin';
import { env } from '@/server/env';
import { AdminShell } from '@/components/admin/shell';
import '@/components/admin/admin.css';

export const metadata: Metadata = { title: 'Seasonal Reward — ระบบหลังบ้าน', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

// The shell is only a convenience: every admin API re-checks session + permission on the server.
export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const admin = await currentAdmin();
  if (!admin) redirect('/admin/login');
  const me = { subject: admin.subject, displayName: admin.displayName, platformAdmin: admin.platformAdmin, environment: env.appEnv, campaigns: await campaignsFor(admin) };
  return <AdminShell me={me}>{children}</AdminShell>;
}
