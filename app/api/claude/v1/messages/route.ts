import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { ASSISTANT_BETAS, ASSISTANT_MODEL } from '@/lib/transit/assistant-config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* The MISSION chat's way to Claude when this server holds the key (ANTHROPIC_API_KEY in .env.local).
 * The browser uses the Anthropic SDK with its baseURL pointed here, so this is POST /v1/messages:
 * the request is checked, the key is added by the SDK on this side, and the answer goes back as is.
 * The key never reaches the browser. Only same-origin pages may use it, only for the MISSION model,
 * and only the fields the chat sends are passed on. */

const FIELDS = ['messages', 'system', 'tools', 'tool_choice', 'thinking', 'output_config', 'cache_control', 'fallbacks', 'metadata'] as const;

const fail = (status: number, type: string, message: string) => NextResponse.json({ type: 'error', error: { type, message } }, { status });

export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!origin || !host || new URL(origin).host !== host) return fail(403, 'permission_error', 'only the SHADOW page on this server may use this key');
  if (!process.env.ANTHROPIC_API_KEY?.trim()) return fail(503, 'not_configured', 'No ANTHROPIC_API_KEY on this server. Add it to .env.local and restart, or paste a key in MISSION → CONFIG.');

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; } catch { return fail(400, 'invalid_request_error', 'body is not JSON'); }
  if (!Array.isArray(body.messages) || body.messages.length > 400) return fail(400, 'invalid_request_error', 'messages missing or too long');
  const params: Record<string, unknown> = {};
  for (const k of FIELDS) if (body[k] !== undefined) params[k] = body[k];
  const betas = (req.headers.get('anthropic-beta') ?? '').split(',').map((s) => s.trim()).filter((b) => (ASSISTANT_BETAS as readonly string[]).includes(b));

  // Only the key set for this app: no other credential the machine may carry (auth tokens, profiles).
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY.trim(), authToken: null });
  try {
    const msg = await client.beta.messages.create({
      ...(params as unknown as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming),
      model: ASSISTANT_MODEL,
      max_tokens: Math.min(Number(body.max_tokens) || 16000, 16000),
      stream: false,
      ...(betas.length ? { betas } : {}),
    });
    return NextResponse.json(msg);
  } catch (e) {
    if (e instanceof Anthropic.APIError) {
      const status = typeof e.status === 'number' ? e.status : 502;
      return NextResponse.json(e.error ?? { type: 'error', error: { type: 'api_error', message: e.message } }, { status });
    }
    return fail(502, 'api_error', `could not reach Anthropic: ${(e as Error).message}`);
  }
}
