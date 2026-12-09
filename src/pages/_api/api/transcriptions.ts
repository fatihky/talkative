/*
 * transcriptions — POST /api/transcriptions — turn a recording into
 * text with the caller's chosen transcription model.
 *
 * Business logic:
 * - auth via handle(); everything is bound to the session's userId.
 * - the body is multipart form-data: `file` (required, a File) is the
 *   recording as the composer's microphone sends it — 16 kHz mono WAV,
 *   which is the one format all four servers accept (ollama takes WAV
 *   only). `language` is an optional ISO-639-1 hint.
 * - there is no `model` field: the transcription model is its own choice,
 *   picked in settings apart from the chat model
 *   (server/transcription-models.ts). None (not picked, or its connection
 *   is disabled or gone) is a 400 that says where to pick one.
 * - an empty or over-25MB file is a 400 before any upstream call: 25MB is
 *   the cap openai and openrouter enforce, so a bigger body would only
 *   fail later and slower. A choice on an lm studio
 *   connection (no endpoint) is refused the same way.
 * - upstream failures answer 502 with the provider-prefixed message
 *   (`<connection> → <status>: …`) instead of handle()'s opaque 500, so
 *   the composer can show why the transcription failed.
 * - nothing is stored: no attachment row, no upload file. The response is
 *   just `{ text }`, which the composer inserts into the draft.
 */
import { handle, ValidationError } from '../../../server/providers';
import { canTranscribe, transcribeAudio } from '../../../server/transcribe';
import { getDefaultTranscriber } from '../../../server/transcription-models';

/* the cap openai and openrouter enforce on a multipart upload */
const MAX_BYTES = 25 * 1024 * 1024;

/* POST /api/transcriptions — multipart `file` (+ optional `language`) → { text } */
export const POST = (req: Request) =>
  handle(async (userId) => {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File))
      throw new ValidationError('file field is required');
    if (file.size === 0) throw new ValidationError('the recording is empty');
    if (file.size > MAX_BYTES)
      throw new ValidationError(
        `recording is over ${Math.round(MAX_BYTES / 1024 / 1024)}MB`,
      );

    const target = await getDefaultTranscriber(userId);
    if (!target)
      throw new ValidationError(
        'no transcription model — pick one in Settings → Providers & models',
      );
    const { conn, modelId } = target;
    if (!canTranscribe(conn))
      throw new ValidationError(
        `${conn.name} (${conn.compatibility}) has no transcription endpoint`,
      );

    const rawLang = form.get('language');
    const language =
      typeof rawLang === 'string' && /^[a-z]{2,3}$/i.test(rawLang)
        ? rawLang.toLowerCase()
        : undefined;
    try {
      const text = await transcribeAudio(conn, modelId, file, {
        ...(language ? { language } : {}),
        signal: AbortSignal.any([req.signal, AbortSignal.timeout(60_000)]),
      });
      return Response.json({ text });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.warn(`[transcriptions] ${message}`);
      return Response.json({ error: message }, { status: 502 });
    }
  });
