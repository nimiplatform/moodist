import type { NimiRequireRuntimeBlockedResult } from '@nimiplatform/app-shell';
import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';

import {
  formatMoodistCatalogForPrompt,
  getMoodistSoundCatalog,
  type MoodistSoundDescriptor,
} from './catalog';
import {
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  nimiActiveTasks,
  NIMI_SLOT_DIRECTOR,
} from './runtime';

export interface DirectedTrack {
  readonly id: string;
  readonly label: string;
  readonly volume: number;
  readonly reason?: string;
}

export interface DirectedFocusRitual {
  readonly focusMinutes: number;
  readonly breakMinutes: number;
  readonly intention: string;
}

export interface DirectedSoundscape {
  readonly title: string;
  readonly atmosphere: string;
  readonly tracks: readonly DirectedTrack[];
  readonly ritual?: DirectedFocusRitual;
  readonly customLayerPrompt?: string;
}

export type DirectorRunResult =
  | {
      readonly ok: true;
      readonly soundscape: DirectedSoundscape;
      readonly rawText: string;
    }
  | {
      readonly ok: false;
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly ok: false;
      readonly cancelled: true;
      readonly partialText: string;
    }
  | {
      readonly ok: false;
      readonly error: Error;
      readonly partialText: string;
    };

export interface RunSoundscapeDirectorOptions {
  readonly prompt: string;
  readonly currentMix?: Readonly<Record<string, number>>;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, fullText: string) => void;
  readonly catalog?: readonly MoodistSoundDescriptor[];
}

function buildDirectorSystemPrompt(
  catalog: readonly MoodistSoundDescriptor[],
): string {
  return [
    'You are the Moodist AI Soundscape Director.',
    'Given a natural-language mood, setting, weather, or focus task, compose a serene, balanced multi-track ambient soundscape using ONLY the exact built-in Moodist sound IDs listed below.',
    '',
    'Available Moodist sounds (exact id followed by label):',
    formatMoodistCatalogForPrompt(catalog),
    '',
    'Respond with ONLY a single valid JSON object (no markdown fences, no commentary) matching this exact schema:',
    '{',
    '  "title": "Short evocative mix title (2-6 words, match the user\'s language)",',
    '  "atmosphere": "1-2 serene sentences describing the sensory atmosphere (match the user\'s language)",',
    '  "tracks": [',
    '    { "id": "exact-sound-id", "volume": 0.45, "reason": "brief role of this layer" }',
    '  ],',
    '  "ritual": {',
    '    "focusMinutes": 45,',
    '    "breakMinutes": 10,',
    '    "intention": "short calming Pomodoro/focus suggestion matching the user\'s language"',
    '  },',
    '  "customLayerPrompt": "optional short English audio sound-effect prompt for a bespoke loopable texture that complements this mix"',
    '}',
    '',
    'Mixing rules:',
    '- Pick 3 to 5 complementary tracks using ONLY exact IDs from the available list.',
    '- Keep volumes balanced between 0.15 and 0.85 (primary bed around 0.45-0.75, subtle accent layers around 0.15-0.35).',
    '- Never invent sound IDs that are not in the list.',
  ].join('\n');
}

function normalizeLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/gu, '-')
    .replace(/[^a-z0-9-]/gu, '');
}

function clampVolume(raw: unknown): number | null {
  let num: number;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    num = raw;
  } else if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/%$/u, '');
    num = Number(cleaned);
    if (!Number.isFinite(num)) return null;
    if (raw.includes('%') && num > 1) {
      num = num / 100;
    }
  } else {
    return null;
  }

  if (num > 1 && num <= 100) {
    num = num / 100;
  }
  const clamped = Math.min(1, Math.max(0.05, num));
  return Math.round(clamped * 100) / 100;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(
    /```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```/iu,
  );
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Could not parse a JSON soundscape from the AI response.');
  }
}

export function parseDirectedSoundscape(
  rawText: string,
  catalog: readonly MoodistSoundDescriptor[] = getMoodistSoundCatalog(),
): DirectedSoundscape {
  const parsed = extractJsonObject(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI response did not return a soundscape object.');
  }

  const record = parsed as Record<string, unknown>;

  const exactById = new Map<string, MoodistSoundDescriptor>();
  const normalizedMap = new Map<string, MoodistSoundDescriptor>();
  for (const item of catalog) {
    exactById.set(item.id, item);
    normalizedMap.set(normalizeLookupKey(item.id), item);
    normalizedMap.set(normalizeLookupKey(item.label), item);
  }

  const resolveSound = (rawId: unknown): MoodistSoundDescriptor | null => {
    if (typeof rawId !== 'string' || !rawId.trim()) return null;
    const direct = exactById.get(rawId.trim());
    if (direct) return direct;
    return normalizedMap.get(normalizeLookupKey(rawId)) ?? null;
  };

  const tracks: DirectedTrack[] = [];
  const seen = new Set<string>();

  const rawTracks = Array.isArray(record.tracks)
    ? record.tracks
    : Array.isArray(record.sounds)
      ? record.sounds
      : null;

  if (rawTracks) {
    for (const entry of rawTracks) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const sound = resolveSound(
        obj.id ?? obj.soundId ?? obj.sound ?? obj.name,
      );
      if (!sound || seen.has(sound.id)) continue;
      const volume = clampVolume(obj.volume ?? obj.level) ?? 0.45;
      seen.add(sound.id);
      tracks.push({
        id: sound.id,
        label: sound.label,
        volume,
        ...(typeof obj.reason === 'string' && obj.reason.trim()
          ? { reason: obj.reason.trim() }
          : {}),
      });
      if (tracks.length >= 6) break;
    }
  } else if (
    record.sounds &&
    typeof record.sounds === 'object' &&
    !Array.isArray(record.sounds)
  ) {
    for (const [key, val] of Object.entries(
      record.sounds as Record<string, unknown>,
    )) {
      const sound = resolveSound(key);
      if (!sound || seen.has(sound.id)) continue;
      const volume = clampVolume(val) ?? 0.45;
      seen.add(sound.id);
      tracks.push({
        id: sound.id,
        label: sound.label,
        volume,
      });
      if (tracks.length >= 6) break;
    }
  }

  if (tracks.length === 0) {
    throw new Error(
      'The AI response did not include any valid Moodist sound tracks. Try rephrasing your scene.',
    );
  }

  const title =
    typeof record.title === 'string' && record.title.trim()
      ? record.title.trim().slice(0, 72)
      : 'AI Soundscape';

  const atmosphere =
    typeof record.atmosphere === 'string' && record.atmosphere.trim()
      ? record.atmosphere.trim().slice(0, 280)
      : typeof record.description === 'string' && record.description.trim()
        ? record.description.trim().slice(0, 280)
        : `Balanced ${tracks.length}-track ambient mix crafted for your scene.`;

  let ritual: DirectedFocusRitual | undefined;
  if (record.ritual && typeof record.ritual === 'object') {
    const r = record.ritual as Record<string, unknown>;
    const focusRaw = Number(r.focusMinutes ?? r.focus ?? 25);
    const breakRaw = Number(r.breakMinutes ?? r.break ?? 5);
    const intention =
      typeof r.intention === 'string' && r.intention.trim()
        ? r.intention.trim().slice(0, 200)
        : typeof r.note === 'string' && r.note.trim()
          ? r.note.trim().slice(0, 200)
          : '';
    if (intention || Number.isFinite(focusRaw)) {
      ritual = {
        focusMinutes: Number.isFinite(focusRaw)
          ? Math.min(120, Math.max(5, Math.round(focusRaw)))
          : 25,
        breakMinutes: Number.isFinite(breakRaw)
          ? Math.min(30, Math.max(1, Math.round(breakRaw)))
          : 5,
        intention:
          intention || 'Settle into one calm focus block without distractions.',
      };
    }
  }

  const customLayerPrompt =
    typeof record.customLayerPrompt === 'string' &&
    record.customLayerPrompt.trim()
      ? record.customLayerPrompt.trim().slice(0, 220)
      : undefined;

  return {
    title,
    atmosphere,
    tracks,
    ...(ritual ? { ritual } : {}),
    ...(customLayerPrompt ? { customLayerPrompt } : {}),
  };
}

export function soundscapeToMixMap(
  soundscape: DirectedSoundscape,
): Record<string, number> {
  const mix: Record<string, number> = {};
  for (const track of soundscape.tracks) {
    mix[track.id] = track.volume;
  }
  return mix;
}

export async function runSoundscapeDirector(
  options: RunSoundscapeDirectorOptions,
): Promise<DirectorRunResult> {
  const scenePrompt = options.prompt.trim();
  if (!scenePrompt) {
    return {
      ok: false,
      error: new Error('Describe a mood, place, or focus session first.'),
      partialText: '',
    };
  }

  const guard = await guardNimiRuntime({
    feature: 'AI Soundscape Director',
    action: 'ai',
    slotId: NIMI_SLOT_DIRECTOR,
  });

  if (!guard.ok) {
    if (isNimiConnectionRequiredResult(guard)) {
      return { ok: false, blocked: guard };
    }
    return {
      ok: false,
      error: new Error('Nimi Runtime is unavailable.'),
      partialText: '',
    };
  }

  const scope = guard.scope;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { ok: false, cancelled: true, partialText: '' };
  }

  const catalog = options.catalog ?? getMoodistSoundCatalog();
  const currentEntries = options.currentMix
    ? Object.entries(options.currentMix).filter(([, vol]) => vol > 0)
    : [];

  const userLines = [`Scene / mood request: ${scenePrompt}`];
  if (currentEntries.length > 0) {
    userLines.push(
      `Currently playing mix (for context, replace cleanly): ${currentEntries
        .map(([id, vol]) => `${id}=${Math.round(vol * 100)}%`)
        .join(', ')}`,
    );
  }

  const messages: NimiLocalAppTextMessage[] = [
    { role: 'system', text: buildDirectorSystemPrompt(catalog) },
    { role: 'user', text: userLines.join('\n') },
  ];

  const input: NimiLocalAppTextTurnInput = {
    selection: { slotId: NIMI_SLOT_DIRECTOR },
    messages,
    temperature: 0.65,
    maxTokens: 700,
  };

  let cancelled = false;
  let cancelStream: (() => Promise<void>) | null = null;
  let accumulated = '';

  const triggerCancel = () => {
    cancelled = true;
    void cancelStream?.().catch(() => undefined);
  };

  const unregisterTask = nimiActiveTasks.register(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  try {
    const stream = await scope.client.ai.text.streamTurn(input);
    cancelStream = () => stream.cancel();

    if (cancelled || options.signal?.aborted || scope.signal.aborted) {
      await stream.cancel().catch(() => undefined);
      return { ok: false, cancelled: true, partialText: accumulated };
    }

    let sawTerminal = false;
    for await (const event of stream) {
      if (cancelled || options.signal?.aborted || scope.signal.aborted) {
        await stream.cancel().catch(() => undefined);
        return { ok: false, cancelled: true, partialText: accumulated };
      }

      if (event.type === 'delta' && event.text) {
        accumulated += event.text;
        options.onDelta?.(event.text, accumulated);
      } else if (event.type === 'completed') {
        sawTerminal = true;
        break;
      } else if (event.type === 'failed') {
        sawTerminal = true;
        const msg = event.actionHint
          ? `${event.reasonCode}: ${event.actionHint}`
          : `Nimi AI failed (${event.reasonCode})`;
        return {
          ok: false,
          error: new Error(msg),
          partialText: accumulated,
        };
      }
    }

    if (cancelled || options.signal?.aborted || scope.signal.aborted) {
      return { ok: false, cancelled: true, partialText: accumulated };
    }

    if (!sawTerminal && !accumulated.trim()) {
      return {
        ok: false,
        error: new Error('Nimi Runtime stream ended without output.'),
        partialText: accumulated,
      };
    }

    const soundscape = parseDirectedSoundscape(accumulated, catalog);
    return {
      ok: true,
      soundscape,
      rawText: accumulated,
    };
  } catch (error) {
    if (cancelled || options.signal?.aborted || scope.signal.aborted) {
      return { ok: false, cancelled: true, partialText: accumulated };
    }
    return {
      ok: false,
      error: error instanceof Error ? error : new Error(String(error)),
      partialText: accumulated,
    };
  } finally {
    unregisterTask();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal.removeEventListener('abort', triggerCancel);
  }
}
