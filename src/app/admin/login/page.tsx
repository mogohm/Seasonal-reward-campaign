import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { currentAdmin } from '@/server/auth/admin';
import { LoginForm } from '@/components/admin/shell';
import '@/components/admin/admin.css';

export const metadata: Metadata = { title: 'เข้าสู่ระบบหลังบ้าน', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function AdminLoginPage() {
  if (await currentAdmin()) redirect('/admin');
  return <LoginForm />;
}
