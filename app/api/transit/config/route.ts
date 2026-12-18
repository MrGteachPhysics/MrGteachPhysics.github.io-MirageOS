import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What the MISSION module can use from this server: its API routes (/api/ret, /api/geo) and an
 *  optional OVAPI proxy URL from the environment. No keys are involved. */
export async function GET() {
  return NextResponse.json({ server: true, ovapiProxy: process.env.OVAPI_PROXY_URL?.trim() || null });
}
