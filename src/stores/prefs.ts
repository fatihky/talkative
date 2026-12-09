/*
 * PrefsStore — theme, enterToSend, spellcheck and transcriptionLanguage; the store is the Prefs
 * object itself.
 *
 * Business logic:
 * - theme, spellcheck and micDeviceId (the microphone voice input records
 *   from, '' = system default) are per browser only: boot() seeds them from
 *   localStorage 'prefs', with 'theme' read separately so the theme
 *   survives even when the cached prefs predate a field.
 * - enterToSend is an account-level preference (UserPrefs, stored under
 *   'user:<id>' in app_settings): boot() keeps the cached copy for the
 *   first paint and then applies the saved one through applyAccountPrefs,
 *   so it follows a user to every device. It only governs mobile inputs,
 *   though — desktop always sends with Enter. savePreferences() writes the
 *   change both locally (so a reload paints instantly) and to the server;
 *   a failed save toasts and keeps the local value, like tool prefs.
 * - transcriptionLanguage is account-level too and saved the same way; ''
 *   (the default) lets the speech-to-text model detect the language.
 * - once the user changes an account preference locally, a late boot fetch
 *   can't clobber that edit (touched).
 * - applyTheme/cycleTheme are the only places the DOM learns the theme:
 *   they set data-theme on <html>, resolving 'system' against
 *   prefers-color-scheme, and shell re-runs applyTheme when that query
 *   changes.
 * - enterToSend decides whether a bare Enter on mobile sends or inserts a
 *   newline in the composer and the message edit box (desktop always
 *   sends; ⌘/Ctrl+Enter always sends, Shift+Enter always breaks), and
 *   spellcheck is passed through to the composer textarea.
 * - defaults are theme 'system', enterToSend on, spellcheck on.
 */
'use client';

import { create } from 'zustand';
import { userPreferencesApi } from '../lib/api';
import { LS } from '../lib/storage';
import type { Prefs, UserPrefs } from '../types';
import { uiActions } from './ui';

export const defaultPrefs = (): Prefs => ({
  theme: 'system',
  enterToSend: true,
  spellcheck: true,
  transcriptionLanguage: '',
  micDeviceId: '',
});

export const usePrefsStore = create<Prefs>()(defaultPrefs);

const set = usePrefsStore.setState;
const get = usePrefsStore.getState;

/* account prefs the user edited this visit, so a late boot fetch can't clobber them */
const touched = new Set<keyof UserPrefs>();

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : 'unknown error';

/* applies an account preference locally (so a reload paints instantly) and saves it */
const saveAccountPref = <K extends keyof UserPrefs & keyof Prefs>(
  key: K,
  value: Prefs[K],
) => {
  touched.add(key);
  prefsActions.setPrefs({ [key]: value });
  userPreferencesApi.patch({ [key]: value }).catch((err) => {
    console.error('[prefs] save failed:', errorText(err));
    uiActions.toast(`Could not save preference: ${errorText(err)}`, 'error');
  });
};

export const prefsActions = {
  applyTheme() {
    const { theme } = get();
    const dark =
      theme === 'dark' ||
      (theme === 'system' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  },
  cycleTheme() {
    const order: Prefs['theme'][] = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(get().theme) + 1) % 3] ?? 'system';
    set({ theme: next });
    LS.set('theme', next);
    prefsActions.applyTheme();
  },
  /** browser-only prefs (theme, spellcheck, micDeviceId) */
  setPrefs(patch: Partial<Prefs>) {
    set(patch);
    LS.set('prefs', get());
    LS.set('theme', get().theme);
    prefsActions.applyTheme();
  },
  /** applies the account prefs fetched at boot, except ones the user already changed */
  applyAccountPrefs(p: UserPrefs) {
    const patch: Partial<Prefs> = {};
    if (typeof p.enterToSend === 'boolean' && !touched.has('enterToSend'))
      patch.enterToSend = p.enterToSend;
    if (
      typeof p.transcriptionLanguage === 'string' &&
      !touched.has('transcriptionLanguage')
    )
      patch.transcriptionLanguage = p.transcriptionLanguage;
    if (Object.keys(patch).length > 0) prefsActions.setPrefs(patch);
  },
  /** the mobile composer's Enter key: true sends, false inserts a newline */
  setEnterToSend(on: boolean) {
    saveAccountPref('enterToSend', on);
  },
  /** the language voice input is spoken in (ISO 639-1); '' auto-detects */
  setTranscriptionLanguage(code: string) {
    saveAccountPref('transcriptionLanguage', code);
  },
};
