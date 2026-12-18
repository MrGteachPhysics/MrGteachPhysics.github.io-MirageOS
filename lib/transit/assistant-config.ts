/* Shared by the browser chat and the /api/claude proxy: which model the MISSION assistant uses and
 * which beta features its requests may switch on. */
export const ASSISTANT_MODEL = 'claude-opus-5-5';
/** Server-side refusal fallback: a declined request is re-run on another model inside the same call. */
export const ASSISTANT_BETAS = ['server-side-fallback-2026-07-01'] as const;
