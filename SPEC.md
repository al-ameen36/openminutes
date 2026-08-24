# Recording Page with AI Assistance — Specification

## Overview
A new `/record` route that lets users prepare for a meeting with AI coaching, then record live with real-time Speechmatics transcription and live AI insights. After the meeting, the recording flows into the existing workspace for minutes generation.

## User Flow

### Phase 1: Pre-Meeting Coaching (Before Recording)
1. User navigates to `/record`
2. Sees "Meeting Goal" form — describes what they want from the meeting
3. Submits goal → LLM returns: suggested questions, approach, talking points
4. User reviews/edits coaching advice, then clicks "Start Recording"

### Phase 2: Live Recording & Transcription
1. Browser requests Speechmatics RT temp key from our server
2. Opens WebSocket to `wss://global.rt.speechmatics.com/v2?jwt=<temp_key>`
3. Streams microphone audio (PCM 16kHz mono) to Speechmatics
4. Receives partial + final transcripts in real-time
5. Displays live transcript with speaker diarization
6. AI assistant sidebar analyzes transcript incrementally:
   - Tracks action items, decisions, questions
   - Flags commitments, deadlines, blockers
   - Suggests follow-up questions in real-time
   - Updates coaching advice as context grows

### Phase 3: Post-Meeting
1. User clicks "End Meeting"
2. Sends `EndOfStream` to Speechmatics, receives final transcript
3. Server creates job via existing `/api/transcribe/batch` (uploads recorded audio)
4. Redirects to `/workspace/$jobId` for review, minutes generation, sharing

## Architecture

### Server Additions
| Endpoint | Purpose |
|----------|---------|
| `POST /api/record/temp-key` | Generate Speechmatics RT JWT (TTL ~ meeting duration + buffer) |
| `WS /api/record/ws` | Proxy WebSocket: auth validation + optional audio logging/relay |
| `POST /api/record/coach` | Pre-meeting coaching: goal → questions/approach |
| `POST /api/record/insights` | Real-time insights: transcript chunk → structured insights |

### Client Components
| Component | Responsibility |
|-----------|----------------|
| `RecordPage` | Route component, orchestrates phases |
| `PreMeetingCoach` | Goal form + AI coaching display |
| `LiveRecorder` | Mic capture, WebSocket, audio streaming |
| `LiveTranscript` | Streaming transcript display with speakers |
| `AiAssistantSidebar` | Live insights, action items, suggestions |
| `useSpeechmaticsRT` | Hook: WebSocket lifecycle, audio encoding |
| `useAiCoach` | Hook: coaching + insights API calls |

### Data Types (add to `shared/types.ts`)
```typescript
export type MeetingGoal = {
  goal: string;
  context?: string; // optional background
};

export type CoachingAdvice = {
  approach: string;
  suggestedQuestions: string[];
  talkingPoints: string[];
  risks: string[];
};

export type LiveInsight = {
  type: 'action_item' | 'decision' | 'question' | 'commitment' | 'blocker' | 'follow_up';
  text: string;
  speaker?: string;
  timestampMs: number;
  confidence: number;
};

export type RecordingSession = {
  id: string;
  goal: MeetingGoal;
  coaching: CoachingAdvice;
  startedAt: string;
  audioBlob?: Blob; // recorded audio for upload
};
```

## Speechmatics RT Integration Details

### Temp Key Generation (Server)
- POST to `https://mp.speechmatics.com/v1/api_keys?type=rt` with `{ ttl: 3600 }` (1 hour)
- Returns JWT for WebSocket auth: `wss://global.rt.speechmatics.com/v2?jwt=<token>`
- Server never exposes long-lived API key to client

### WebSocket Protocol (Client → Speechmatics)
1. Connect with temp key in query param
2. Send `StartRecognition`:
```json
{
  "message": "StartRecognition",
  "audio_format": { "type": "raw", "encoding": "pcm_s16le", "sample_rate": 16000 },
  "transcription_config": {
    "language": "en",
    "diarization": "speaker",
    "enable_partials": true,
    "max_delay": 1.0,
    "conversation_config": { "end_of_utterance_silence_trigger": 0.8 }
  }
}
```
3. Stream `AddAudio` binary chunks (PCM 16kHz mono, 20-100ms chunks)
4. Receive `AddPartialTranscript` + `AddTranscript` (final)
5. On end: send `EndOfStream` → receive `EndOfTranscript`

### Audio Capture (Browser)
- `navigator.mediaDevices.getUserMedia({ audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true, noiseSuppression: true } })`
- `AudioContext` → `ScriptProcessorNode` or `AudioWorklet` for PCM encoding
- Stream chunks via WebSocket binary frames

## AI Coaching Prompts

### Pre-Meeting (Single Call)
```
System: You are an expert meeting coach. Given a user's goal for an upcoming meeting, provide:
1. A strategic approach (2-3 sentences)
2. 5-7 specific questions to ask
3. 3-5 talking points to cover
4. 2-3 risks to watch for
Return JSON only.
```

### Real-Time Insights (Streaming/Chunked)
```
System: You are an AI meeting assistant analyzing a live transcript. Extract new action items, decisions, commitments, blockers, and suggested follow-up questions since the last chunk. Return JSON array of insights with type, text, speaker, timestamp, confidence.
```

## UI/UX (Apple-Material Hybrid)

### Tokens (extend `src/styles/app.css` @theme)
```css
/* Recording-specific */
--color-recording-red: #ff3b30;
--color-recording-pulse: #ff6b6b;
--radius-pill: 9999px;
--duration-recording-pulse: 1.5s;
```

### Layout
- **Desktop**: 3-column: [Coach/Transcript] [Live Transcript] [AI Sidebar]
- **Tablet**: 2-column: [Transcript] [Sidebar], Coach as bottom sheet
- **Mobile**: Stacked tabs: Coach → Record → Insights, Sheet for sidebar

### Visual States
| State | Indicator |
|-------|-----------|
| Pre-meeting | Calm, focus on goal input |
| Recording | Red pulsing ring, timer, live waveform |
| Processing | Spinner, "Finalizing transcript…" |
| Complete | Success checkmark, "Open workspace" CTA |

## Security
- Speechmatics API key never leaves server
- Temp keys: short TTL (1hr), no client_ref needed for RT
- All AI calls proxied through server (OpenAI key stays server-side)
- Mic permission requested only on "Start Recording"

## Error Handling
| Scenario | Handling |
|----------|----------|
| Mic denied | Inline error, link to browser settings |
| WS disconnect | Auto-reconnect (3x), show banner, preserve transcript |
| Speechmatics error | Display error, offer retry / upload file instead |
| AI coaching fails | Show cached/fallback advice, allow manual entry |

## Acceptance Criteria
1. `/record` loads, shows coaching form
2. Goal submission returns structured coaching advice
3. "Start Recording" requests mic, gets temp key, connects WS
4. Live transcript appears with speaker labels within 2s of speech
5. AI sidebar updates with new insights every 10-15s
6. "End Meeting" uploads audio, creates job, redirects to workspace
7. All gates pass: typecheck, lint, test, format, build