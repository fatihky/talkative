/*
 * Transcribe — one speech-to-text round-trip: an audio file in, plain
 * text out. Backs the composer's microphone button
 * (POST /api/transcriptions).
 *
 * Business logic:
 * - openai, openrouter, bifrost and ollama all accept the OpenAI-style
 *   multipart `POST …/audio/transcriptions` (`file` + `model`), so one
 *   request shape serves them; only the path differs (openrouter
 *   prefixes /api/v1). lm studio has no such endpoint and is refused
 *   before any fetch.
 * - the request asks for `response_format=json` explicitly: it is the
 *   one format every one of those servers returns (openrouter rejects
 *   text/srt/vtt, ollama has no srt/vtt), and the reply is `{ text }`.
 * - the client always sends 16 kHz mono 16-bit WAV (lib/recorder.ts),
 *   because ollama accepts WAV only while the others take WAV too.
 * - conn.apiKey arrives sealed and is opened with decryptSecret per
 *   call; the bearer header is sent only when a key exists.
 * - `language` is an optional ISO-639-1 hint; it is omitted by default
 *   so the model detects the language itself. openai's gpt-transcribe
 *   takes it as `languages[]` instead.
 * - a non-2xx throws `<connection name> → <status>: <body prefix>`, the
 *   same shape as complete.ts, so upstream failures read by provider.
 * - the audio never leaves memory here and is never logged or traced.
 * - each call is a `transcription <model>` CLIENT span (telemetry.ts) with
 *   the provider attributes, duration metric and exception event the other
 *   inference calls get. request attributes describe the audio
 *   (talkative.audio.format / mime_type / size_bytes, plus duration_s,
 *   sample_rate_hz, channels and bits_per_sample read from a WAV header)
 *   and the language hint; response attributes the detected language,
 *   transcript length, whether it was empty, and the provider's reported
 *   tokens, cost and billed audio seconds. the transcript itself follows
 *   the GenAI content-capture opt-in, like chat output.
 * - an abort by the client is recorded as cancelled, not as an error; a
 *   timeout is an error.
 */
import type { ProviderConnectionRow } from '../db/schema';
import { OPENROUTER_ATTRIBUTION, USER_AGENT } from './identity';
import { decryptSecret } from './secrets';
import { printLocal, startCompletion } from './telemetry';

/* null: the compatibility has no transcription endpoint */
const TRANSCRIPTIONS_PATH: Record<
  ProviderConnectionRow['compatibility'],
  string | null
> = {
  openai: '/v1/audio/transcriptions',
  openrouter: '/api/v1/audio/transcriptions',
  bifrost: '/v1/audio/transcriptions',
  ollama: '/v1/audio/transcriptions',
  lmstudio: null,
};

/** whether a connection's server exposes a transcription endpoint at all */
export const canTranscribe = (
  conn: Pick<ProviderConnectionRow, 'compatibility'>,
): boolean => TRANSCRIPTIONS_PATH[conn.compatibility] !== null;

/* format, rate and length from a RIFF/WAVE header; {} for anything else */
const wavAttributes = async (file: File): Promise<Record<string, number>> => {
  const head = new DataView(await file.slice(0, 4096).arrayBuffer());
  const tag = (at: number) =>
    String.fromCharCode(
      ...[0, 1, 2, 3].map((i) => head.getUint8(at + i)),
    );
  if (head.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return {};
  const out: Record<string, number> = {};
  let byteRate = 0;
  /* chunks are `id, size, body`, padded to an even length */
  for (let at = 12; at + 8 <= head.byteLength; ) {
    const size = head.getUint32(at + 4, true);
    if (tag(at) === 'fmt ' && at + 24 <= head.byteLength) {
      out['talkative.audio.channels'] = head.getUint16(at + 10, true);
      out['talkative.audio.sample_rate_hz'] = head.getUint32(at + 12, true);
      out['talkative.audio.bits_per_sample'] = head.getUint16(at + 22, true);
      byteRate = head.getUint32(at + 16, true);
    }
    if (tag(at) === 'data') {
      if (byteRate > 0)
        out['talkative.audio.duration_s'] =
          Math.round((Math.min(size, file.size - at - 8) / byteRate) * 1000) /
          1000;
      break;
    }
    at += 8 + size + (size % 2);
  }
  return out;
};

const requestAttributes = async (file: File, language?: string) => {
  const mime = file.type.split(';')[0]?.trim().toLowerCase() ?? '';
  const subtype = mime.split('/')[1]?.replace(/^x-/, '');
  const format = subtype || file.name.split('.').pop()?.toLowerCase();
  return {
    'talkative.audio.size_bytes': file.size,
    ...(format ? { 'talkative.audio.format': format } : {}),
    ...(mime ? { 'talkative.audio.mime_type': mime } : {}),
    ...(await wavAttributes(file)),
    ...(language ? { 'talkative.transcription.language': language } : {}),
  };
};

/* the reply fields worth recording; openai, openrouter and ollama each send a subset */
type TranscriptionReply = {
  text?: unknown;
  id?: string;
  model?: string;
  language?: string;
  languages?: { code?: string }[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    seconds?: number;
    cost?: number;
  };
};

/** transcribes one audio file with `model` on `conn`; resolves the trimmed text */
export async function transcribeAudio(
  conn: ProviderConnectionRow,
  model: string,
  file: File,
  opts: { language?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string> {
  const path = TRANSCRIPTIONS_PATH[conn.compatibility];
  if (!path)
    throw new Error(
      `${conn.name} (${conn.compatibility}) has no transcription endpoint`,
    );
  const apiKey = decryptSecret(conn.apiKey);
  const form = new FormData();
  form.set('file', file, file.name || 'audio.wav');
  form.set('model', model);
  form.set('response_format', 'json');
  if (opts.language) {
    /* openai's gpt-transcribe replaced `language` with a `languages` array and
       says not to send the old field */
    if (conn.compatibility === 'openai' && /^gpt-transcribe/.test(model))
      form.set('languages[]', opts.language);
    else form.set('language', opts.language);
  }
  const span = startCompletion({
    conn,
    model,
    operation: 'transcription',
    stream: false,
    attributes: await requestAttributes(file, opts.language),
  });
  const signal =
    opts.signal ?? AbortSignal.timeout(opts.timeoutMs ?? 60_000);
  try {
    const res = await span.within(() =>
      fetch(`${conn.baseUrl}${path}`, {
        method: 'POST',
        /* no content-type: fetch adds the multipart boundary itself */
        headers: {
          'user-agent': USER_AGENT,
          ...(conn.compatibility === 'openrouter'
            ? OPENROUTER_ATTRIBUTION
            : {}),
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: form,
        signal,
      }),
    );
    if (!res.ok) {
      const full = await res.text().catch(() => '');
      printLocal(
        'error',
        `[transcribe] ${conn.name} (${model}) → ${res.status}: ${full.slice(0, 4000)}`,
      );
      const body = full.slice(0, 300);
      const err = new Error(
        `${conn.name} → ${res.status}${body ? `: ${body}` : ''}`,
      );
      span.fail(err, { status: res.status, responseBody: body });
      throw err;
    }
    const raw = await res.text();
    const json = JSON.parse(raw) as TranscriptionReply;
    const text = typeof json.text === 'string' ? json.text.trim() : '';
    /* an empty transcript is worth seeing whole: it may be silence, or a reply
       shaped differently from `{ text }`. nothing was transcribed, so no speech leaks */
    if (text === '')
      printLocal(
        'warn',
        `[transcribe] ${conn.name} (${model}) → empty transcript for ${file.size} B${opts.language ? ` (language ${opts.language})` : ''}: ${raw.slice(0, 1000)}`,
      );
    const u = json.usage;
    const detected = json.language ?? json.languages?.[0]?.code;
    span.end({
      responseId:
        json.id ?? res.headers.get('x-generation-id') ?? undefined,
      responseModel: json.model,
      usage: u
        ? {
            promptTokens: u.input_tokens,
            completionTokens: u.output_tokens,
            costUsd: u.cost,
          }
        : undefined,
      attributes: {
        'talkative.transcription.output_chars': text.length,
        'talkative.transcription.empty': text === '',
        ...(detected
          ? { 'talkative.transcription.detected_language': detected }
          : {}),
        ...(u?.seconds !== undefined
          ? { 'talkative.usage.audio_seconds': u.seconds }
          : {}),
      },
      output: { text },
    });
    return text;
  } catch (e) {
    /* no-op when the span already ended with the http status */
    span.fail(e, {
      cancelled:
        signal.aborted && (signal.reason as Error)?.name !== 'TimeoutError',
    });
    throw e;
  }
}
