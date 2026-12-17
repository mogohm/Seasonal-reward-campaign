import { NextResponse } from 'next/server';
import { pool } from '@/server/db/pool';

export const dynamic = 'force-dynamic';
export async function GET() {
  try { await pool().query('SELECT 1'); return NextResponse.json({ ok: true }); }
  catch { return NextResponse.json({ ok: false }, { status: 503 }); }
}
