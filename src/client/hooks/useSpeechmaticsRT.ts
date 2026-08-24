import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { getSpeechmaticsTempKey } from '~/client/lib/api';

export type TranscriptSegment = {
  startMs: number;
  endMs: number;
  speaker: string | null;
  text: string;
};

type Status = 'idle' | 'connecting' | 'recording' | 'ended' | 'error';

type State = {
  status: Status;
  error: string | null;
  segments: TranscriptSegment[];
  partial: TranscriptSegment | null;
  durationMs: number;
};

const initialState: State = {
  status: 'idle',
  error: null,
  segments: [],
  partial: null,
  durationMs: 0,
};

/**
 * Temp keys stay valid for their whole TTL and allow multiple connections
 * (up to the account's connection quota), so a key minted moments ago is
 * reused across start attempts instead of burning provider quota per click.
 */
export const TEMP_KEY_QUERY_KEY = ['speechmatics', 'temp-key'] as const;

type CachedTempKey = { tempKey: string; endpoint: string; expiresAt: number };

function dropCachedKey(queryClient: QueryClient) {
  queryClient.removeQueries({ queryKey: TEMP_KEY_QUERY_KEY });
}

/**
 * Dedupes concurrent starts through TanStack Query while keeping a TTL-based
 * freshness window derived from the minted key's own lifetime.
 */
async function acquireTempKey(queryClient: QueryClient): Promise<CachedTempKey> {
  return queryClient.fetchQuery({
    queryKey: TEMP_KEY_QUERY_KEY,
    queryFn: async (): Promise<CachedTempKey> => {
      const { tempKey, endpoint, ttlSec } = await getSpeechmaticsTempKey();
      return {
        tempKey,
        endpoint,
        // Two-minute safety margin so an at-expiry key never reaches the socket.
        expiresAt: Date.now() + Math.max(60, ttlSec - 120) * 1000,
      };
    },
    staleTime: (query) => {
      const expiresAt = (query.state.data as CachedTempKey | undefined)?.expiresAt ?? 0;
      return Math.max(0, expiresAt - Date.now());
    },
  });
}

/**
 * Close codes documented at docs.speechmatics.com/api-ref/
 * realtime-transcription-websocket — surfaced verbatim so users can tell a
 * quota problem apart from an auth problem before hitting retry.
 */
const CLOSE_MESSAGES: Record<number, string> = {
  1003: 'The transcription service rejected the session protocol.',
  1008: 'The session was closed by policy (idle or maximum duration reached).',
  1011: 'Provider internal error. Please try again shortly.',
  4001: 'The transcription service rejected the credentials.',
  4003: 'This account is not allowed to start real-time transcription.',
  4004: 'The requested language or model is not available for this account.',
  4005: 'Concurrent session limit reached. End another session, then try again.',
  4006: 'Usage limit reached for this account this period.',
  4013: 'The recognition job failed on the provider side. Please try again.',
};

/** Convert Float32 samples to 16-bit little-endian PCM for Speechmatics raw audio. */
function floatToPcm16(input: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(input.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

export function useSpeechmaticsRT(language = 'en') {
  const [state, setState] = useState<State>(initialState);
  const queryClient = useQueryClient();

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);

  const setStatus = useCallback((status: Status) => {
    setState((prev) => (prev.status === status ? prev : { ...prev, status }));
  }, []);

  const teardownAudio = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    processorRef.current?.disconnect();
    processorRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void contextRef.current?.close().catch(() => {});
    contextRef.current = null;
  }, []);

  const stopRecording = useCallback(async () => {
    const ws = wsRef.current;
    teardownAudio();
    if (ws?.readyState === WebSocket.OPEN) {
      // Let the service flush final transcripts before closing.
      ws.send(JSON.stringify({ message: 'EndOfStream', last_seq_no: 0 }));
      await new Promise((resolve) => setTimeout(resolve, 1500));
      ws.close();
    }
    wsRef.current = null;
    setStatus('ended');
  }, [teardownAudio, setStatus]);

  const startRecording = useCallback(async () => {
    if (wsRef.current || streamRef.current) return;
    setState({ ...initialState, status: 'connecting' });

    let ws: WebSocket;
    try {
      const { tempKey, endpoint } = await acquireTempKey(queryClient);
      ws = new WebSocket(`${endpoint}?jwt=${tempKey}`);
    } catch (err) {
      dropCachedKey(queryClient);
      const message =
        err instanceof Error ? err.message : 'Could not start the transcription session.';
      setState((prev) => ({ ...prev, status: 'error', error: message }));
      return;
    }
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          message: 'StartRecognition',
          audio_format: { type: 'raw', encoding: 'pcm_s16le', sample_rate: 16000 },
          transcription_config: {
            language,
            diarization: 'speaker',
            enable_partials: true,
            max_delay: 1,
          },
        }),
      );
    };

    ws.onmessage = (event: MessageEvent) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data as string);
      } catch {
        return;
      }
      switch (msg.message) {
        case 'RecognitionStarted': {
          startedAtRef.current = Date.now();
          setStatus('recording');
          timerRef.current = window.setInterval(() => {
            setState((prev) => ({ ...prev, durationMs: Date.now() - startedAtRef.current }));
          }, 500);
          break;
        }
        case 'AddPartialTranscript':
        case 'AddTranscript': {
          const metadata = msg.metadata as Record<string, unknown>;
          const alternatives = (msg.results as Array<Record<string, unknown>> | undefined)?.[0]
            ?.alternatives as Array<Record<string, unknown>> | undefined;
          const text = String(metadata?.transcript ?? '');
          if (!text.trim()) break;
          const segment: TranscriptSegment = {
            startMs: Math.round(Number(metadata?.start_time ?? 0) * 1000),
            endMs: Math.round(Number(metadata?.end_time ?? 0) * 1000),
            speaker:
              typeof alternatives?.[0]?.speaker === 'string' ? alternatives[0].speaker : null,
            text,
          };
          setState((prev) =>
            msg.message === 'AddPartialTranscript'
              ? { ...prev, partial: segment }
              : {
                  ...prev,
                  partial: null,
                  segments: [...prev.segments, segment],
                },
          );
          break;
        }
        case 'Error':
          teardownAudio();
          dropCachedKey(queryClient);
          setState((prev) => ({
            ...prev,
            status: 'error',
            error: String(msg.reason ?? 'Transcription failed.'),
          }));
          ws.close();
          break;
      }
    };

    ws.onerror = () => {
      teardownAudio();
      setState((prev) => {
        // A rejection before recognition started means the cached key is bad.
        if (prev.status === 'connecting') dropCachedKey(queryClient);
        return {
          ...prev,
          status: 'error',
          error: 'Connection to the transcription service failed.',
        };
      });
    };

    ws.onclose = (event: CloseEvent) => {
      wsRef.current = null;
      const detail = CLOSE_MESSAGES[event.code];
      setState((prev) => {
        if (prev.status === 'connecting') {
          // Never authenticated — assume the key is unusable and mint fresh
          // on the next attempt.
          dropCachedKey(queryClient);
          return {
            ...prev,
            status: 'error',
            error: detail ?? 'Transcription connection was rejected.',
          };
        }
        return prev.status === 'recording'
          ? {
              ...prev,
              status: 'error',
              error:
                detail ??
                `Transcription connection was closed unexpectedly${
                  Number.isFinite(event.code) && event.code !== 1005 && event.code !== 1006
                    ? ` (code ${event.code})`
                    : ''
                }.`,
            }
          : prev;
      });
    };
  }, [language, setStatus, teardownAudio, queryClient]);

  // Pipe the microphone into the socket once recognition has started.
  useEffect(() => {
    if (state.status !== 'recording' || !wsRef.current) return;

    let cancelled = false;
    void navigator.mediaDevices
      .getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      .then((stream) => {
        if (cancelled || wsRef.current?.readyState !== WebSocket.OPEN) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        // The context resamples mic input to the rate declared in
        // StartRecognition, so the raw PCM frames match what was promised.
        const context = new AudioContext({ sampleRate: 16000 });
        contextRef.current = context;
        const source = context.createMediaStreamSource(stream);
        // The browser resamples mic input to the context rate; Speechmatics
        // accepts any rate for raw pcm_s16le despite the configured one.
        const processor = context.createScriptProcessor(4096, 1, 1);
        processor.onaudioprocess = (event) => {
          if (wsRef.current?.readyState !== WebSocket.OPEN) return;
          wsRef.current.send(floatToPcm16(event.inputBuffer.getChannelData(0)));
        };
        source.connect(processor);
        processor.connect(context.destination);
        processorRef.current = processor;
      })
      .catch(() => {
        setState((prev) => ({
          ...prev,
          status: 'error',
          error: 'Microphone access was denied. Check browser permissions and try again.',
        }));
        wsRef.current?.close();
      });

    return () => {
      cancelled = true;
    };
  }, [state.status]);

  // Close everything on unmount.
  useEffect(
    () => () => {
      wsRef.current?.close();
      teardownAudio();
    },
    [teardownAudio],
  );

  const reset = useCallback(() => setState(initialState), []);

  return { state, startRecording, stopRecording, reset };
}
