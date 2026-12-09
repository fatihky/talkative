/*
 * transcription-models — GET/PUT /api/transcription-models — which model
 * the caller's microphone transcribes with.
 *
 * Business logic:
 * - auth via handle(); every read and write is scoped to the session's
 *   userId (server/transcription-models.ts).
 * - GET answers `{ selected, models, errors }`: the current choice (or
 *   null) and the transcription models of the enabled providers. A
 *   provider whose listing failed lands in errors[connectionId] and never
 *   fails the route.
 * - PUT `{ connectionId, modelId }` replaces the choice, `{ modelId: null }`
 *   clears it. A foreign or missing connection, an over-long id or an lm
 *   studio connection (no transcription endpoint) is a 400.
 * - PUT answers with the fresh GET shape, so the client needs no refetch.
 */
import { handle, ValidationError } from '../../../server/providers';
import {
  listTranscriptionModels,
  selectTranscriptionModel,
} from '../../../server/transcription-models';

/* GET /api/transcription-models */
export const GET = () =>
  handle(async (userId) => Response.json(await listTranscriptionModels(userId)));

/* PUT /api/transcription-models — pick (or clear) the transcription model */
export const PUT = (req: Request) =>
  handle(async (userId) => {
    const b = (await req.json()) as Record<string, unknown>;
    let choice: { connectionId: number; modelId: string } | null = null;
    if (b.modelId !== null) {
      const modelId = typeof b.modelId === 'string' ? b.modelId.trim() : '';
      if (modelId === '') throw new ValidationError('modelId is required');
      if (
        typeof b.connectionId !== 'number' ||
        !Number.isInteger(b.connectionId) ||
        b.connectionId < 1
      )
        throw new ValidationError('connectionId must be a positive integer');
      choice = { connectionId: b.connectionId, modelId };
    }
    await selectTranscriptionModel(userId, choice);
    return Response.json(await listTranscriptionModels(userId));
  });
