/*
 * TranscriptionModels — which model the composer's microphone transcribes
 * with. It is picked on its own, apart from the chat model.
 *
 * Business logic:
 * - speech-to-text is a separate choice from the chat catalog: no model
 *   kind or capability marks it, and the chat model selection never
 *   changes it. A user has at most one choice, a (connection, model id)
 *   pair stored as their single `transcription_models` row (is_default);
 *   picking another replaces it, picking none deletes it.
 * - the picker lists transcription models only, and providers say which
 *   in different ways: openrouter publishes them
 *   (GET /api/v1/audio/transcriptions/models); bifrost's /v1/models marks
 *   them in `supported_methods` / `architecture.output_modalities`, with
 *   the model name as a fallback; ollama's /api/tags reports an `audio`
 *   capability; openai's spec says nothing, so the name decides
 *   (whisper, transcribe). A model the user gave "Audio input" in model
 *   settings is listed too — the way in for one none of that recognises —
 *   and hidden models are left out. Listings are cached in memory for
 *   10 min per connection; a failure only adds an entry to `errors`.
 * - lm studio has no transcription endpoint (transcribe.ts), so it can't
 *   be picked. A choice on a disabled connection is kept but reads as
 *   none until the connection is enabled again; deleting the connection
 *   drops it.
 * - every function is scoped to the caller's userId: a connection that
 *   belongs to someone else reads as missing (ValidationError → 400),
 *   never as a 403.
 */
import { and, eq } from 'drizzle-orm';
import { getDb } from '../db';
import type { ProviderConnectionRow } from '../db/schema';
import { providerConnections, transcriptionModels } from '../db/schema';
import type { TranscriptionModelsResponse } from '../types';
import { ValidationError } from './errors';
import { OPENROUTER_ATTRIBUTION, USER_AGENT } from './identity';
import { listOverrides } from './model-overrides';
import { listConnections } from './providers';
import { decryptSecret } from './secrets';
import { canTranscribe } from './transcribe';

const DISCOVERY_TTL_MS = 10 * 60 * 1000;
const DISCOVERY_TIMEOUT_MS = 10_000;
const MAX_MODEL_ID = 200;

type Discovered = { id: string; name: string }[];

/* the only hint openai's spec gives (and the bifrost fallback) */
const STT_NAME = /whisper|transcri/i;

/* listing cache per connection: openai's list depends on the key */
const discoveryCache = new Map<string, { at: number; items: Discovered }>();

const getJson = async (conn: ProviderConnectionRow, path: string) => {
  const apiKey = decryptSecret(conn.apiKey);
  const res = await fetch(`${conn.baseUrl}${path}`, {
    headers: {
      accept: 'application/json',
      'user-agent': USER_AGENT,
      ...(conn.compatibility === 'openrouter' ? OPENROUTER_ATTRIBUTION : {}),
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    },
    signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
  });
  if (!res.ok) {
    const body = (await res.text().catch(() => '')).slice(0, 200);
    throw new Error(`${res.status}${body ? `: ${body}` : ''}`);
  }
  return (await res.json()) as unknown;
};

type Listed = {
  id?: string;
  name?: string;
  model?: string;
  capabilities?: string[];
  supported_methods?: string[];
  architecture?: { output_modalities?: string[] };
};

/* one fetcher per compatibility that has a transcription endpoint */
const DISCOVER: Partial<
  Record<
    ProviderConnectionRow['compatibility'],
    (conn: ProviderConnectionRow) => Promise<Discovered>
  >
> = {
  openrouter: async (conn) => {
    const json = (await getJson(
      conn,
      '/api/v1/audio/transcriptions/models',
    )) as { data?: Listed[] };
    return (json.data ?? []).flatMap((m) =>
      m.id ? [{ id: m.id, name: m.name || m.id }] : [],
    );
  },
  openai: async (conn) => {
    const json = (await getJson(conn, '/v1/models')) as { data?: Listed[] };
    return (json.data ?? []).flatMap((m) =>
      m.id && STT_NAME.test(m.id) ? [{ id: m.id, name: m.id }] : [],
    );
  },
  bifrost: async (conn) => {
    const out: Discovered = [];
    let path: string | undefined = '/v1/models';
    /* capped so a misbehaving upstream can't loop forever */
    for (let page = 0; path && page < 20; page++) {
      const json = (await getJson(conn, path)) as {
        data?: Listed[];
        next_page_token?: string | null;
      };
      for (const m of json.data ?? []) {
        if (!m.id) continue;
        if (
          m.supported_methods?.includes('transcription') ||
          m.architecture?.output_modalities?.includes('transcription') ||
          STT_NAME.test(m.id)
        )
          out.push({ id: m.id, name: m.name || m.id });
      }
      path = json.next_page_token
        ? `/v1/models?page_token=${encodeURIComponent(json.next_page_token)}`
        : undefined;
    }
    return out;
  },
  ollama: async (conn) => {
    const json = (await getJson(conn, '/api/tags')) as { models?: Listed[] };
    return (json.models ?? []).flatMap((m) =>
      m.model && m.capabilities?.includes('audio')
        ? [{ id: m.model, name: m.name || m.model }]
        : [],
    );
  },
};

const discover = async (conn: ProviderConnectionRow): Promise<Discovered> => {
  const key = `${conn.id}:${conn.compatibility}:${conn.baseUrl}`;
  const hit = discoveryCache.get(key);
  if (hit && Date.now() - hit.at < DISCOVERY_TTL_MS) return hit.items;
  const items = (await DISCOVER[conn.compatibility]?.(conn)) ?? [];
  discoveryCache.set(key, { at: Date.now(), items });
  return items;
};

/** the caller's choice plus every transcription model their providers have */
export const listTranscriptionModels = async (
  userId: string,
): Promise<TranscriptionModelsResponse> => {
  const conns = (await listConnections(userId)).filter(
    (c) => c.enabled && canTranscribe(c),
  );
  const overrides = await listOverrides(userId);
  const errors: Record<string, string> = {};
  /* `${connectionId}:${modelId}` → entry */
  const found = new Map<string, TranscriptionModelsResponse['models'][number]>();
  await Promise.all(
    conns.map(async (c) => {
      try {
        for (const m of await discover(c))
          found.set(`${c.id}:${m.id}`, {
            connectionId: c.id,
            modelId: m.id,
            name: m.name,
          });
      } catch (e) {
        errors[c.id] = `${c.name}: ${e instanceof Error ? e.message : String(e)}`;
      }
    }),
  );
  for (const [key, o] of overrides) {
    if (o.hidden) found.delete(key);
    else if (
      o.capabilities?.audio === true &&
      !found.has(key) &&
      conns.some((c) => c.id === o.connectionId)
    )
      found.set(key, {
        connectionId: o.connectionId,
        modelId: o.modelId,
        name: o.shortName ?? o.modelId,
      });
  }
  const target = await getDefaultTranscriber(userId);
  return {
    selected: target
      ? { connectionId: target.conn.id, modelId: target.modelId }
      : null,
    models: [...found.values()].toSorted(
      (a, b) =>
        a.connectionId - b.connectionId ||
        a.name.localeCompare(b.name, undefined, {
          sensitivity: 'base',
          numeric: true,
        }),
    ),
    errors,
  };
};

/** replaces the caller's choice; `null` clears it */
export const selectTranscriptionModel = async (
  userId: string,
  choice: { connectionId: number; modelId: string } | null,
): Promise<void> => {
  if (choice) {
    if (choice.modelId.length > MAX_MODEL_ID)
      throw new ValidationError(
        `modelId must be at most ${MAX_MODEL_ID} characters`,
      );
    const [conn] = await getDb()
      .select()
      .from(providerConnections)
      .where(
        and(
          eq(providerConnections.id, choice.connectionId),
          eq(providerConnections.userId, userId),
        ),
      )
      .limit(1);
    if (!conn) throw new ValidationError('provider not found');
    if (!canTranscribe(conn))
      throw new ValidationError(
        `${conn.name} (${conn.compatibility}) has no transcription endpoint`,
      );
  }
  await getDb().transaction(async (tx) => {
    await tx
      .delete(transcriptionModels)
      .where(eq(transcriptionModels.userId, userId));
    if (choice)
      await tx
        .insert(transcriptionModels)
        .values({ userId, ...choice, isDefault: true });
  });
};

/** the connection and model id the microphone transcribes with, or null when none is usable */
export const getDefaultTranscriber = async (
  userId: string,
): Promise<{ conn: ProviderConnectionRow; modelId: string } | null> => {
  const [row] = await getDb()
    .select({
      conn: providerConnections,
      modelId: transcriptionModels.modelId,
    })
    .from(transcriptionModels)
    .innerJoin(
      providerConnections,
      eq(transcriptionModels.connectionId, providerConnections.id),
    )
    .where(
      and(
        eq(transcriptionModels.userId, userId),
        eq(transcriptionModels.isDefault, true),
      ),
    )
    .limit(1);
  return row && row.conn.enabled ? row : null;
};
