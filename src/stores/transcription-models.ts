/*
 * TranscriptionModelsStore — the transcription model choice, separate from
 * the chat model: picked in settings, used only by the microphone.
 *
 * Business logic:
 * - state is what GET /api/transcription-models answers: the selected
 *   (connection, model) pair or null, the providers' transcription models,
 *   and per-connection listing errors. A pick answers with the
 *   fresh state, so there is nothing optimistic to roll back.
 * - `status` is idle until the first load: the microphone and the settings
 *   section both call loadTranscriptionModels (a no-op while one is in
 *   flight), and settings reloads after provider connections change.
 * - a failed pick toasts and rethrows; a failed load only records it.
 */
'use client';

import { create } from 'zustand';
import { transcriptionModelsApi } from '../lib/api';
import type {
  TranscriptionModelsResponse,
  TranscriptionSelection,
} from '../types';
import { errorText } from './models';
import { uiActions } from './ui';

type TranscriptionModelsState = TranscriptionModelsResponse & {
  status: 'idle' | 'loading' | 'ready' | 'error';
  error?: string | undefined;
  saving: boolean;
};

export const useTranscriptionModelsStore = create<TranscriptionModelsState>()(
  () => ({
    selected: null,
    models: [],
    errors: {},
    status: 'idle',
    saving: false,
  }),
);

const set = useTranscriptionModelsStore.setState;
const get = useTranscriptionModelsStore.getState;

const apply = (r: TranscriptionModelsResponse) =>
  set({ ...r, status: 'ready', error: undefined });

export const transcriptionModelsActions = {
  async loadTranscriptionModels() {
    if (get().status === 'loading') return;
    set({ status: 'loading' });
    try {
      apply(await transcriptionModelsApi.get());
    } catch (e) {
      set({ status: 'error', error: errorText(e) });
    }
  },

  async selectTranscriptionModel(choice: TranscriptionSelection | null) {
    set({ saving: true });
    try {
      apply(await transcriptionModelsApi.select(choice));
    } catch (e) {
      uiActions.toast(errorText(e), 'error');
      throw e;
    } finally {
      set({ saving: false });
    }
  },
};
