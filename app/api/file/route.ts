import { NextResponse } from 'next/server';
import { writeWorkspaceFile } from '@/lib/server/fsWorkspace';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PUT(req: Request) {
  // Same-origin guard: this route writes to disk.
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  if (origin && host && new URL(origin).host !== host) {
    return NextResponse.json({ error: 'cross-origin write refused' }, { status: 403 });
  }
  try {
    const { path, content } = (await req.json()) as { path: string; content: string };
    await writeWorkspaceFile(path, content);
    return NextResponse.json({ ok: true, path });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
