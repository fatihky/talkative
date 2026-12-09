/*
 * recorder — microphone capture that ends as a WAV file, for the
 * composer's voice input.
 *
 * Business logic:
 * - MediaRecorder yields webm/ogg/mp4 depending on the browser, but the
 *   transcription servers don't agree on those (ollama takes WAV only).
 *   So the recording is decoded with the Web Audio API and re-encoded
 *   as 16 kHz mono 16-bit PCM WAV: the format every one of them accepts,
 *   and the rate speech models resample to anyway. One format also
 *   means one size rule: 32 KB per second, so MAX_SECONDS keeps a
 *   recording under the server's 25 MB cap.
 * - startRecording asks for the microphone (the browser prompts on first
 *   use) and rejects with a readable message when it is denied or
 *   missing; the returned handle's stop() resolves the WAV File and
 *   cancel() throws the recording away. Both release the microphone, so
 *   the browser's recording indicator goes off.
 * - a take whose loudest sample is under SILENCE_PEAK is rejected here
 *   rather than uploaded, and every take logs its length and peak level.
 * - it records from the device chosen in settings; if that one is gone it
 *   uses the system default and says so on the handle (`fellBack`).
 *   listMicrophones feeds that picker.
 * - recording stops itself at MAX_SECONDS and calls `onLimit`, so the
 *   caller can finish the same way as when the user pressed stop.
 * - browser-only: nothing here may be imported by server code.
 */

/* 16 kHz mono 16-bit = 32,000 B/s; 10 min ≈ 19 MB, under the 25 MB upload cap */
const SAMPLE_RATE = 16_000;
export const MAX_SECONDS = 10 * 60;
/* about -60 dBFS: below this nothing audible was recorded, let alone speech */
const SILENCE_PEAK = 0.001;

export type Recording = {
  /** the chosen microphone was gone, so the system default is recording instead */
  fellBack: boolean;
  /** the recording device's name */
  label: string;
  /** ends the recording and resolves it as a WAV file */
  stop: () => Promise<File>;
  /** drops the recording without producing a file */
  cancel: () => void;
};

/** whether this browser can record at all (needs a secure context and MediaRecorder) */
export const canRecord = (): boolean =>
  typeof window !== 'undefined' &&
  typeof MediaRecorder !== 'undefined' &&
  !!navigator.mediaDevices?.getUserMedia;

const micError = (e: unknown): Error => {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return new Error('Microphone access was denied');
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return new Error('No microphone found');
  return new Error(e instanceof Error ? e.message : 'Could not start recording');
};

/* mono mix of a decoded buffer, resampled to SAMPLE_RATE by an offline render */
const toMono16k = async (decoded: AudioBuffer): Promise<Float32Array> => {
  const frames = Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE));
  const ctx = new OfflineAudioContext(1, frames, SAMPLE_RATE);
  const src = ctx.createBufferSource();
  src.buffer = decoded;
  /* a multi-channel source is down-mixed to the 1-channel destination */
  src.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0);
};

const encodeWav = (samples: Float32Array): ArrayBuffer => {
  const out = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(out);
  const str = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true); /* fmt chunk size */
  v.setUint16(20, 1, true); /* PCM */
  v.setUint16(22, 1, true); /* mono */
  v.setUint32(24, SAMPLE_RATE, true);
  v.setUint32(28, SAMPLE_RATE * 2, true); /* byte rate */
  v.setUint16(32, 2, true); /* block align */
  v.setUint16(34, 16, true); /* bits per sample */
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return out;
};

/** decodes any recorded blob and re-encodes it as 16 kHz mono 16-bit WAV */
const toWavFile = async (blob: Blob): Promise<File> => {
  /* each stage names itself in the error: a bare "could not read" hides whether the
     browser couldn't decode its own recording or couldn't resample it */
  const stage = async <T>(name: string, fn: () => Promise<T> | T): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      const why =
        e instanceof Error ? `${e.name}: ${e.message}` : String(e ?? 'unknown');
      console.error(`[recorder] ${name} failed (${blob.type || 'no type'}, ${blob.size} B)`, e);
      throw new Error(`${name} failed — ${why}`);
    }
  };
  const ctx = await stage('audio context', () => new AudioContext());
  try {
    const bytes = await stage('reading the recording', () => blob.arrayBuffer());
    const decoded = await stage(`decoding ${blob.type || 'the recording'}`, () =>
      ctx.decodeAudioData(bytes),
    );
    const mono = await stage('resampling to 16 kHz', () => toMono16k(decoded));
    /* the loudest sample tells a silent input apart from a model that heard
       nothing: a muted or wrong input device records valid, all-zero audio */
    let peak = 0;
    for (const s of mono) peak = Math.max(peak, Math.abs(s));
    console.info(
      `[recorder] ${decoded.duration.toFixed(1)} s captured, peak level ${(peak * 100).toFixed(1)}%`,
    );
    if (peak < SILENCE_PEAK)
      throw new Error(
        'the recording is silent — check which microphone the browser and system are using',
      );
    const wav = await stage('encoding WAV', () => encodeWav(mono));
    return new File([wav], 'recording.wav', { type: 'audio/wav' });
  } finally {
    void ctx.close();
  }
};

/* the chosen device, or the system default when none is chosen or it is gone
   (unplugged): `exact` so the browser can't quietly substitute another one */
const openMic = async (
  deviceId: string,
): Promise<{ stream: MediaStream; fellBack: boolean }> => {
  const open = (audio: MediaTrackConstraints | true) =>
    navigator.mediaDevices.getUserMedia({ audio });
  try {
    if (!deviceId) return { stream: await open(true), fellBack: false };
    try {
      return {
        stream: await open({ deviceId: { exact: deviceId } }),
        fellBack: false,
      };
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      if (name !== 'NotFoundError' && name !== 'OverconstrainedError') throw e;
      return { stream: await open(true), fellBack: true };
    }
  } catch (e) {
    throw micError(e);
  }
};

export type Microphone = { id: string; label: string };

/**
 * the available input devices. browsers hide their names (and ids) until the page
 * has had microphone access; `ask` requests it first, otherwise an empty list
 * means "not allowed yet"
 */
export async function listMicrophones(ask = false): Promise<Microphone[]> {
  if (ask) {
    const { stream } = await openMic('');
    for (const t of stream.getTracks()) t.stop();
  }
  return (await navigator.mediaDevices.enumerateDevices())
    .filter((d) => d.kind === 'audioinput' && d.deviceId && d.label)
    .map((d) => ({ id: d.deviceId, label: d.label }));
}

/** asks for the microphone and starts recording; `onLimit` fires if MAX_SECONDS is reached */
export async function startRecording(
  onLimit: () => void,
  deviceId = '',
): Promise<Recording> {
  const { stream, fellBack } = await openMic(deviceId);
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const release = () => {
    clearTimeout(limit);
    for (const t of stream.getTracks()) t.stop();
  };
  const limit = setTimeout(onLimit, MAX_SECONDS * 1000);
  const track = stream.getAudioTracks()[0];
  const startedAt = Date.now();
  /* a timeslice flushes the encoder every 250 ms instead of only at stop(), so a
     take is a run of chunks rather than one blob that can come back header-only */
  rec.start(250);
  console.info(`[recorder] recording from “${track?.label ?? 'unknown'}”`);
  return {
    fellBack,
    label: track?.label ?? '',
    stop: () =>
      new Promise<File>((resolve, reject) => {
        rec.onstop = () => {
          /* read the microphone's state before release() ends the track */
          const mic = {
            label: track?.label,
            readyState: track?.readyState,
            muted: track?.muted,
            enabled: track?.enabled,
            ms: Date.now() - startedAt,
          };
          release();
          const blob = new Blob(chunks, { type: rec.mimeType });
          /* a webm/opus take with real audio is well over 1 KB after a fraction of
             a second; ~100 B is just the container header, i.e. no audio arrived —
             decoding that only throws "Unable to decode audio data" */
          if (blob.size < 1000) {
            console.error(
              `[recorder] no audio captured (${blob.size} B in ${mic.ms} ms)`,
              mic,
            );
            return reject(
              new Error(
                mic.ms < 700
                  ? 'The recording was too short — hold it a little longer'
                  : mic.muted
                    ? `No sound reached the browser — the microphone${mic.label ? ` “${mic.label}”` : ''} is muted`
                    : `No audio was captured (${blob.size} bytes in ${(mic.ms / 1000).toFixed(1)} s) — check the system’s input device`,
              ),
            );
          }
          toWavFile(blob).then(resolve, (e: unknown) =>
            reject(
              new Error(
                `Could not read the recording: ${e instanceof Error ? e.message : String(e)}`,
              ),
            ),
          );
        };
        if (rec.state === 'inactive') rec.onstop(new Event('stop'));
        else rec.stop();
      }),
    cancel: () => {
      rec.onstop = null;
      if (rec.state !== 'inactive') rec.stop();
      release();
    },
  };
}
