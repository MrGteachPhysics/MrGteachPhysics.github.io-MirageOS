import { NextResponse } from 'next/server';
import { isReadonly, readWorkspace, signature, workspaceRoot } from '@/lib/server/fsWorkspace';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const root = workspaceRoot();
  try {
    if (new URL(req.url).searchParams.has('sig')) {
      return NextResponse.json({ sig: await signature(root) });
    }
    const files = await readWorkspace(root);
    return NextResponse.json({ root, writable: !isReadonly(), sig: await signature(root), files });
  } catch (e) {
    return NextResponse.json({ error: `cannot read ${root}: ${(e as Error).message}` }, { status: 500 });
  }
}
