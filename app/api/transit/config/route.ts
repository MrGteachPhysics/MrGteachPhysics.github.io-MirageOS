import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What the MISSION module can use from this server: its API routes (/api/ret, /api/geo, /api/claude),
 *  an optional OVAPI proxy URL, and whether the AI chat has a key here. The key itself never leaves. */
export async function GET() {
  return NextResponse.json({ server: true, ovapiProxy: process.env.OVAPI_PROXY_URL?.trim() || null, assistant: !!process.env.ANTHROPIC_API_KEY?.trim() });
}
