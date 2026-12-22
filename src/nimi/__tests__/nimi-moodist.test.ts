import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  type NimiAppScope,
  type NimiShellElement,
} from '@nimiplatform/app-shell';

import { usePresetStore } from '@/stores/preset';
import { useSoundStore } from '@/stores/sound';
import { getMoodistSoundCatalog } from '@/nimi/catalog';
import {
  parseDirectedSoundscape,
  runSoundscapeDirector,
  soundscapeToMixMap,
} from '@/nimi/director';
import {
  NIMI_SOUNDSCAPES_DOC_PATH,
  nimiSoundscapeStorage,
} from '@/nimi/pc-storage';
import {
  nimiActiveTasks,
  setNimiRuntimeOverride,
  setNimiShellOverride,
} from '@/nimi/runtime';
import { buildAmbientSfxSpec, runAmbientSfxGeneration } from '@/nimi/sfx';
import { useCustomSfxStore } from '@/nimi/sfx-player';

function createMockShell(initialScope: NimiAppScope | null = null) {
  let scope = initialScope;
  let viewKey = scope?.viewKey ?? null;
  const target = new EventTarget();
  return Object.defineProperties(target, {
    scope: {
      get: () => scope,
      set: (next: NimiAppScope | null) => {
        scope = next;
        if (next) viewKey = next.viewKey;
      },
    },
    snapshot: {
      get: () => ({
        identity: viewKey
          ? {
              status: 'signed-in',
              viewKey: 'identity-1',
              user: { displayName: 'Ada', handle: 'ada' },
            }
          : { status: 'signed-out' },
        revoked: false,
        view: viewKey ? { viewKey, scope } : null,
      }),
    },
    publish: {
      value: (next: NimiAppScope | null, key: string) => {
        scope = next;
        viewKey = key;
      },
    },
  }) as NimiShellElement & {
    scope: NimiAppScope | null;
    publish: (next: NimiAppScope | null, key: string) => void;
  };
}

function createMockScope(
  options: {
    viewKey?: string;
    initialDocs?: Record<string, unknown>;
    streamTurn?: ReturnType<typeof vi.fn>;
    scenarioJobs?: {
      submit: ReturnType<typeof vi.fn>;
      subscribe: ReturnType<typeof vi.fn>;
      get: ReturnType<typeof vi.fn>;
      cancel: ReturnType<typeof vi.fn>;
    };
    readArtifact?: ReturnType<typeof vi.fn>;
  } = {},
) {
  const abortController = new AbortController();
  const docs = new Map<string, unknown>(
    Object.entries(options.initialDocs ?? {}),
  );

  const readJson = vi.fn(async (docPath: string) => {
    if (!docs.has(docPath)) {
      const err = Object.assign(new Error('not found'), {
        code: 'NOT_FOUND',
        status: 404,
      });
      throw err;
    }
    return { value: docs.get(docPath) };
  });

  const writeJson = vi.fn(async (docPath: string, value: unknown) => {
    docs.set(docPath, value);
    return { ok: true };
  });

  const scope = {
    viewKey: options.viewKey ?? 'acct-1::pc-1',
    signal: abortController.signal,
    client: {
      ai: {
        text: {
          streamTurn: options.streamTurn ?? vi.fn(),
        },
        scenarioJobs: options.scenarioJobs ?? {
          submit: vi.fn(),
          subscribe: vi.fn(),
          get: vi.fn(),
          cancel: vi.fn(async () => ({ job: { status: 'canceled' } })),
        },
        artifacts: {
          read: options.readArtifact ?? vi.fn(),
        },
      },
      storage: {
        readJson,
        writeJson,
      },
    },
  } as unknown as NimiAppScope;

  return { scope, abortController, docs, readJson, writeJson };
}

beforeEach(() => {
  setNimiRuntimeOverride(null);
  setNimiShellOverride(null);
  nimiActiveTasks.abortAll();
  nimiSoundscapeStorage.resetForTests();
  useCustomSfxStore.getState().clearAll();
  usePresetStore.setState({ presets: [] });
  useSoundStore.getState().unselectAll(false);
  useSoundStore.getState().pause();
});

afterEach(() => {
  setNimiRuntimeOverride(null);
  setNimiShellOverride(null);
  nimiActiveTasks.abortAll();
  nimiSoundscapeStorage.resetForTests();
  useCustomSfxStore.getState().clearAll();
});

describe('Moodist AI Soundscape Director mix parser', () => {
  it('parses fenced JSON, resolves normalized labels, clamps percentages, and drops unknown IDs', () => {
    const raw = [
      '```json',
      JSON.stringify({
        title: '深夜东京旧书店',
        atmosphere: 'Soft rain on cedar glass with warm quiet pages turning.',
        tracks: [
          {
            id: 'rain-on-window',
            volume: 0.55,
            reason: 'Steady drizzle outside',
          },
          { id: 'Library', volume: 40, reason: 'Quiet bookstore room tone' },
          { id: 'vinyl_effect', volume: '25%', reason: 'Warm vintage air' },
          { id: 'nonexistent-spaceship-laser', volume: 0.8 },
          { id: 'rain-on-window', volume: 0.9 },
        ],
        ritual: {
          focusMinutes: 45,
          breakMinutes: 10,
          intention: 'Finish one clean module before pausing for tea.',
        },
        customLayerPrompt:
          'Soft paper pages turning in a quiet wooden bookstore',
      }),
      '```',
    ].join('\n');

    const parsed = parseDirectedSoundscape(raw, getMoodistSoundCatalog());
    expect(parsed.title).toBe('深夜东京旧书店');
    expect(parsed.tracks).toHaveLength(3);
    expect(parsed.tracks[0]).toMatchObject({
      id: 'rain-on-window',
      volume: 0.55,
    });
    expect(parsed.tracks[1]).toMatchObject({ id: 'library', volume: 0.4 });
    expect(parsed.tracks[2]).toMatchObject({
      id: 'vinyl-effect',
      volume: 0.25,
    });
    expect(parsed.ritual).toEqual({
      focusMinutes: 45,
      breakMinutes: 10,
      intention: 'Finish one clean module before pausing for tea.',
    });
    expect(parsed.customLayerPrompt).toContain('bookstore');

    // Applying into Moodist's live store selects exact tracks & volumes
    const mixMap = soundscapeToMixMap(parsed);
    useSoundStore.getState().override(mixMap, true);
    const liveSounds = useSoundStore.getState().sounds;
    expect(liveSounds['rain-on-window'].isSelected).toBe(true);
    expect(liveSounds['rain-on-window'].volume).toBe(0.55);
    expect(liveSounds.library.isSelected).toBe(true);
    expect(liveSounds.library.volume).toBe(0.4);
    expect(liveSounds['vinyl-effect'].isSelected).toBe(true);
    expect(liveSounds['vinyl-effect'].volume).toBe(0.25);
  });

  it('rejects responses that contain zero valid Moodist track IDs', () => {
    expect(() =>
      parseDirectedSoundscape(
        JSON.stringify({
          title: 'Invalid Mix',
          tracks: [{ id: 'made-up-sound', volume: 0.5 }],
        }),
        getMoodistSoundCatalog(),
      ),
    ).toThrow(/valid Moodist sound tracks/i);
  });
});

describe('Guest-preview passive startup & AI Director streaming/cancellation', () => {
  it('starts passively in guest-preview mode without ever invoking requireNimiRuntime', () => {
    const requireSpy = vi.fn();
    setNimiRuntimeOverride(requireSpy);
    const shell = createMockShell(null);
    setNimiShellOverride(shell);

    nimiSoundscapeStorage.start();

    expect(requireSpy).not.toHaveBeenCalled();
    expect(nimiSoundscapeStorage.getSnapshot()).toMatchObject({
      connected: false,
      status: 'guest-local',
      soundscapes: [],
    });
  });

  it('returns blocked cleanly when requireNimiRuntime reports connection required', async () => {
    const requireSpy = vi.fn(async () => ({
      ok: false as const,
      reason: 'disconnected' as const,
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
    }));
    setNimiRuntimeOverride(requireSpy);

    const outcome = await runSoundscapeDirector({
      prompt: 'Rainy Tokyo bookstore',
    });

    expect(requireSpy).toHaveBeenCalledWith({
      feature: 'AI Soundscape Director',
      action: 'ai',
      slotId: 'director',
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok && 'blocked' in outcome) {
      expect(outcome.blocked.reasonCode).toBe(
        NIMI_CONNECTION_REQUIRED_REASON_CODE,
      );
    } else {
      throw new Error('Expected blocked result');
    }
  });

  it('streams director chunks and supports immediate cancellation via AbortController', async () => {
    const cancelSpy = vi.fn(async () => undefined);
    const abortController = new AbortController();

    const streamTurn = vi.fn(async () => {
      const iterable = {
        cancel: cancelSpy,
        async *[Symbol.asyncIterator]() {
          yield { type: 'delta', text: '{"title":"Rainy Study",' };
          abortController.abort();
          yield {
            type: 'delta',
            text: '"tracks":[{"id":"light-rain","volume":0.5}]}',
          };
        },
      };
      return iterable;
    });

    const { scope } = createMockScope({ streamTurn });
    setNimiRuntimeOverride(async () => ({ ok: true as const, scope }));

    const deltas: string[] = [];
    const outcome = await runSoundscapeDirector({
      prompt: 'Quiet rain study',
      signal: abortController.signal,
      onDelta: delta => deltas.push(delta),
    });

    expect(deltas.length).toBeGreaterThan(0);
    expect(cancelSpy).toHaveBeenCalled();
    expect(outcome).toMatchObject({ ok: false, cancelled: true });
  });

  it('completes a streamed director mix end-to-end', async () => {
    const payload = JSON.stringify({
      title: 'Calm Rain Desk',
      atmosphere: 'Focused evening drizzle.',
      tracks: [
        { id: 'light-rain', volume: 0.5 },
        { id: 'brown-noise', volume: 0.35 },
      ],
    });
    const streamTurn = vi.fn(async () => ({
      cancel: vi.fn(async () => undefined),
      async *[Symbol.asyncIterator]() {
        yield { type: 'delta', text: payload.slice(0, 30) };
        yield { type: 'delta', text: payload.slice(30) };
        yield { type: 'completed', finishReason: 'stop' };
      },
    }));
    const { scope } = createMockScope({ streamTurn });
    setNimiRuntimeOverride(async () => ({ ok: true as const, scope }));

    const outcome = await runSoundscapeDirector({ prompt: 'Calm rain desk' });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.soundscape.title).toBe('Calm Rain Desk');
      expect(outcome.soundscape.tracks.map(t => t.id)).toEqual([
        'light-rain',
        'brown-noise',
      ]);
    }
  });
});

describe('Optional Custom Ambient Layer (audio.sound_effect.generate)', () => {
  it('submits canonical sound-effect-generate job, fetches artifact bytes, and supports cancel', async () => {
    const spec = buildAmbientSfxSpec({
      prompt: 'Soft rain on cedar eaves',
      durationSeconds: 6,
    });
    expect(spec).toEqual({
      type: 'sound-effect-generate',
      prompt: 'Soft rain on cedar eaves',
      durationSeconds: 6,
    });
    expect(
      buildAmbientSfxSpec({
        prompt: 'Soft rain on cedar eaves',
        durationSeconds: 12,
      }).durationSeconds,
    ).toBe(10);

    const audioBytes = new Uint8Array([0x49, 0x44, 0x33, 0x04]);
    const submit = vi.fn(async () => ({
      job: {
        jobId: 'job-sfx-1',
        scenarioType: 'sound-effect-generate',
        status: 'running',
        progressPercent: 20,
        artifacts: [],
      },
    }));
    const subscribe = vi.fn(async () => ({
      cancel: vi.fn(async () => undefined),
      async *[Symbol.asyncIterator]() {
        yield {
          eventType: 'completed',
          job: {
            jobId: 'job-sfx-1',
            scenarioType: 'sound-effect-generate',
            status: 'completed',
            progressPercent: 100,
            artifacts: [
              {
                artifactRole: 'primary',
                artifactId: 'art-sfx-1',
                mimeType: 'audio/mpeg',
                bytes: new Uint8Array(),
                durationMs: 12000,
              },
            ],
          },
        };
      },
    }));
    const readArtifact = vi.fn(async () => ({
      bytes: audioBytes,
      mimeType: 'audio/mpeg',
      sizeBytes: audioBytes.byteLength,
    }));

    const { scope } = createMockScope({
      scenarioJobs: {
        submit,
        subscribe,
        get: vi.fn(),
        cancel: vi.fn(async () => ({ job: { status: 'canceled' } })),
      },
      readArtifact,
    });
    setNimiRuntimeOverride(async () => ({ ok: true as const, scope }));

    const progressUpdates: number[] = [];
    const result = await runAmbientSfxGeneration({
      prompt: 'Soft rain on cedar eaves',
      durationSeconds: 6,
      onProgress: p => progressUpdates.push(p.progressPercent),
    });

    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'sound-effect-generate',
        durationSeconds: 6,
      }),
      expect.objectContaining({
        selection: { slotId: 'sfx' },
      }),
    );
    expect(readArtifact).toHaveBeenCalledWith('art-sfx-1');
    expect(progressUpdates).toEqual([20, 100]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.layer.bytes).toEqual(audioBytes);
      expect(result.layer.durationMs).toBe(12000);
    }
  });

  it('cancels active scenario job on AbortSignal', async () => {
    const abortController = new AbortController();
    const cancelJobSpy = vi.fn(async () => ({ job: { status: 'canceled' } }));
    const cancelSubSpy = vi.fn(async () => undefined);

    const { scope } = createMockScope({
      scenarioJobs: {
        submit: vi.fn(async () => ({
          job: {
            jobId: 'job-cancel-1',
            scenarioType: 'sound-effect-generate',
            status: 'running',
            progressPercent: 10,
            artifacts: [],
          },
        })),
        subscribe: vi.fn(async () => ({
          cancel: cancelSubSpy,
          async *[Symbol.asyncIterator]() {
            yield {
              eventType: 'running',
              job: {
                jobId: 'job-cancel-1',
                status: 'running',
                progressPercent: 40,
                artifacts: [],
              },
            };
            abortController.abort();
            yield {
              eventType: 'running',
              job: {
                jobId: 'job-cancel-1',
                status: 'running',
                progressPercent: 60,
                artifacts: [],
              },
            };
          },
        })),
        get: vi.fn(),
        cancel: cancelJobSpy,
      },
    });
    setNimiRuntimeOverride(async () => ({ ok: true as const, scope }));

    const result = await runAmbientSfxGeneration({
      prompt: 'Distant thunder',
      signal: abortController.signal,
    });

    expect(result).toEqual({ ok: false, cancelled: true });
    expect(cancelSubSpy).toHaveBeenCalled();
    expect(cancelJobSpy).toHaveBeenCalledWith(
      'job-cancel-1',
      'cancelled_by_user',
    );
  });

  it('returns cancelled when aborted during artifacts.read after job completes', async () => {
    const abortController = new AbortController();
    let resolveRead!: (value: { bytes: Uint8Array; mimeType: string }) => void;
    const { scope } = createMockScope({
      scenarioJobs: {
        submit: vi.fn(async () => ({
          job: {
            jobId: 'job-read-cancel-1',
            status: 'completed',
            artifacts: [
              {
                artifactId: 'art-delayed-1',
                mimeType: 'audio/mpeg',
                durationMs: 8000,
              },
            ],
          },
        })),
        subscribe: vi.fn(),
        get: vi.fn(),
        cancel: vi.fn(async () => ({ job: { status: 'canceled' } })),
      },
      readArtifact: vi.fn(
        () =>
          new Promise<{ bytes: Uint8Array; mimeType: string }>(resolve => {
            resolveRead = resolve;
          }),
      ),
    });
    setNimiRuntimeOverride(async () => ({ ok: true as const, scope }));

    const runPromise = runAmbientSfxGeneration({
      prompt: 'Late rain',
      signal: abortController.signal,
    });
    await vi.waitFor(() => {
      expect(resolveRead).toBeTypeOf('function');
    });
    abortController.abort();
    resolveRead({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'audio/mpeg' });
    const result = await runPromise;
    expect(result).toEqual({ ok: false, cancelled: true });
  });
});

describe('Nimi PC Saved Soundscapes, guest isolation, and revocation cleanup', () => {
  it('never silently merges guest presets on connect, imports only on explicit user action, and purges on revocation', async () => {
    // Seed a guest local preset before connecting
    usePresetStore.setState({
      presets: [
        {
          id: 'guest-1',
          label: 'Guest Rain',
          sounds: { 'light-rain': 0.6 },
        },
      ],
    });

    const { scope, writeJson } = createMockScope({
      viewKey: 'user-ada::pc-home',
    });
    const shell = createMockShell(null);
    setNimiShellOverride(shell);
    setNimiRuntimeOverride(async () => ({ ok: true as const, scope }));

    nimiSoundscapeStorage.start();

    // Connect scope via nimi:scope-change
    shell.scope = scope;
    shell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope, viewKey: scope.viewKey },
      }),
    );

    await vi.waitFor(() => {
      expect(nimiSoundscapeStorage.getSnapshot().status).toBe('ready');
    });

    // Never auto-writes browser presets to Nimi PC and does not force a guest-import prompt
    expect(writeJson).not.toHaveBeenCalled();
    expect(nimiSoundscapeStorage.getSnapshot().pendingGuestImport).toBeNull();

    // Explicit save writes normalized JSON to moodist/v1/soundscapes.json
    const saved = await nimiSoundscapeStorage.saveSoundscape({
      label: 'Guest Rain',
      sounds: { 'light-rain': 0.6 },
    });
    expect(saved.ok).toBe(true);
    expect(writeJson).toHaveBeenCalledWith(
      NIMI_SOUNDSCAPES_DOC_PATH,
      expect.objectContaining({
        format: 'moodist.nimi-soundscapes/v1',
      }),
    );
    expect(nimiSoundscapeStorage.getSnapshot().soundscapes).toHaveLength(1);

    // Add a custom session audio layer and an active in-flight task
    useCustomSfxStore.getState().addLayer({
      id: 'sfx-1',
      title: 'Cedar rain',
      prompt: 'Cedar rain',
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: 'audio/mpeg',
      durationMs: 10000,
      artifactId: 'art-1',
    });
    const abortTaskSpy = vi.fn();
    nimiActiveTasks.register(abortTaskSpy);
    expect(useCustomSfxStore.getState().layers).toHaveLength(1);

    // Transient disconnect (scope: null / retained: true) aborts in-flight tasks ONLY and preserves workspace state!
    shell.scope = null;
    shell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, viewKey: scope.viewKey },
      }),
    );
    expect(abortTaskSpy).toHaveBeenCalledTimes(1);
    expect(useCustomSfxStore.getState().layers).toHaveLength(1);
    expect(nimiSoundscapeStorage.getSnapshot().soundscapes).toHaveLength(1);

    // Revoke access -> aborts tasks, clears session SFX layers, purges cached Nimi PC mixes, keeps local presets intact
    shell.dispatchEvent(new CustomEvent('nimi:revoked'));

    expect(useCustomSfxStore.getState().layers).toHaveLength(0);
    expect(nimiSoundscapeStorage.getSnapshot()).toMatchObject({
      connected: false,
      status: 'guest-local',
      soundscapes: [],
      accountLabel: null,
      viewKey: null,
    });
    // Local preset remains completely intact
    expect(usePresetStore.getState().presets).toHaveLength(1);
  });

  it('keeps custom layers across PC refresh, save and reconnection to the same view', async () => {
    const first = createMockScope({ viewKey: 'connection-1' });
    const second = createMockScope({ viewKey: 'connection-2' });
    const other = createMockScope({ viewKey: 'connection-3' });
    const shell = createMockShell();
    shell.publish(first.scope, 'web-1');
    setNimiShellOverride(shell);
    setNimiRuntimeOverride(async () => ({ ok: true, scope: first.scope }));
    nimiSoundscapeStorage.start();
    await vi.waitFor(() =>
      expect(nimiSoundscapeStorage.getSnapshot().status).toBe('ready'),
    );
    expect(nimiSoundscapeStorage.getSnapshot().viewKey).toBe('web-1');
    useCustomSfxStore.getState().addLayer({
      id: 'draft-sfx',
      title: 'Rain',
      prompt: 'Rain',
      bytes: new Uint8Array([1]),
      mimeType: 'audio/mpeg',
      durationMs: 6000,
      artifactId: 'rain',
    });
    expect((await nimiSoundscapeStorage.refreshOnDemand()).ok).toBe(true);
    expect(nimiSoundscapeStorage.getSnapshot().viewKey).toBe('web-1');
    const mix = { label: 'Rain', sounds: { 'light-rain': 0.6 } };
    expect((await nimiSoundscapeStorage.saveSoundscape(mix)).ok).toBe(true);
    expect(nimiSoundscapeStorage.getSnapshot().viewKey).toBe('web-1');

    const change = (scope: NimiAppScope | null, viewKey: string) => {
      shell.publish(scope, viewKey);
      shell.dispatchEvent(
        new CustomEvent('nimi:scope-change', {
          detail: {
            scope,
            viewKey,
            retained: viewKey === 'web-1',
            reason: scope ? 'connected' : 'transient-disconnect',
          },
        }),
      );
    };
    change(null, 'web-1');
    change(second.scope, 'web-1');
    await vi.waitFor(() =>
      expect(nimiSoundscapeStorage.getSnapshot().status).toBe('ready'),
    );
    expect(useCustomSfxStore.getState().layers).toHaveLength(1);
    expect((await nimiSoundscapeStorage.saveSoundscape(mix)).ok).toBe(false);
    expect(first.writeJson).toHaveBeenCalledTimes(1);

    setNimiRuntimeOverride(async () => ({ ok: true, scope: second.scope }));
    let release!: () => void;
    second.readJson.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = () => resolve({ value: undefined });
        }),
    );
    const delayed = nimiSoundscapeStorage.saveSoundscape(mix);
    await vi.waitFor(() => expect(release).toBeDefined());
    change(other.scope, 'web-2');
    release();
    expect((await delayed).ok).toBe(false);
    expect(second.writeJson).not.toHaveBeenCalled();
    expect(nimiSoundscapeStorage.getSnapshot().viewKey).toBe('web-2');
    expect(useCustomSfxStore.getState().layers).toHaveLength(0);
  });

  it('handles app-shell 0.28 nimi:scope-change retained/reason semantics cleanly', async () => {
    useSoundStore.getState().override({ 'light-rain': 0.55, cafe: 0.3 }, true);
    useSoundStore.getState().play();
    usePresetStore.setState({
      presets: [
        {
          id: 'local-1',
          label: 'Desk Rain',
          sounds: { 'light-rain': 0.55, cafe: 0.3 },
        },
      ],
    });

    const { scope } = createMockScope({ viewKey: 'user-ada::pc-home' });
    const shell = createMockShell(null);
    setNimiShellOverride(shell);
    setNimiRuntimeOverride(async () => ({ ok: true as const, scope }));

    nimiSoundscapeStorage.start();
    shell.scope = scope;
    shell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope,
          viewKey: scope.viewKey,
          retained: true,
          reason: 'connected',
        },
      }),
    );

    await vi.waitFor(() => {
      expect(nimiSoundscapeStorage.getSnapshot().status).toBe('ready');
    });

    await nimiSoundscapeStorage.saveSoundscape({
      label: 'Night Library',
      sounds: { library: 0.5 },
    });
    useCustomSfxStore.getState().addLayer({
      id: 'sfx-2',
      title: 'Soft vinyl',
      prompt: 'Soft vinyl crackle',
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: 'audio/mpeg',
      durationMs: 6000,
      artifactId: 'art-2',
    });

    const abortTaskSpy = vi.fn();
    nimiActiveTasks.register(abortTaskSpy);

    // Transient disconnect (retained: true) preserves loaded Nimi PC mixes and custom layers
    shell.scope = null;
    shell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: null,
          viewKey: scope.viewKey,
          retained: true,
          reason: 'transient-disconnect',
        },
      }),
    );
    expect(abortTaskSpy).toHaveBeenCalledTimes(1);
    expect(nimiSoundscapeStorage.getSnapshot().soundscapes).toHaveLength(1);
    expect(useCustomSfxStore.getState().layers).toHaveLength(1);
    expect(useSoundStore.getState().isPlaying).toBe(true);

    // Signed-out scope-change (retained: false) clears private account state but keeps playback and local presets
    shell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: null,
          viewKey: null,
          retained: false,
          reason: 'signed-out',
        },
      }),
    );
    expect(nimiSoundscapeStorage.getSnapshot()).toMatchObject({
      connected: false,
      status: 'guest-local',
      soundscapes: [],
      accountLabel: null,
      viewKey: null,
    });
    expect(useCustomSfxStore.getState().layers).toHaveLength(0);
    expect(usePresetStore.getState().presets).toHaveLength(1);
    expect(useSoundStore.getState().isPlaying).toBe(true);
    expect(useSoundStore.getState().sounds['light-rain'].isSelected).toBe(true);
  });

  it('keeps playback and director working when optional sfx slot is unconfigured or connection is cancelled', async () => {
    useSoundStore.getState().override({ 'brown-noise': 0.5 }, true);
    useSoundStore.getState().play();
    usePresetStore.setState({
      presets: [
        {
          id: 'local-2',
          label: 'Focus Noise',
          sounds: { 'brown-noise': 0.5 },
        },
      ],
    });

    const payload = JSON.stringify({
      title: 'Rainy Desk',
      atmosphere: 'Calm drizzle with soft brown noise.',
      tracks: [
        { id: 'light-rain', volume: 0.45 },
        { id: 'brown-noise', volume: 0.35 },
      ],
    });
    const streamTurn = vi.fn(async () => ({
      cancel: vi.fn(async () => undefined),
      async *[Symbol.asyncIterator]() {
        yield { type: 'delta', text: payload };
        yield { type: 'completed', finishReason: 'stop' };
      },
    }));
    const { scope } = createMockScope({ streamTurn });

    // Optional sfx slot unconfigured does not block director or active playback/presets
    setNimiRuntimeOverride(async options => {
      if (options?.slotId === 'sfx') {
        return {
          ok: false as const,
          reason: 'slot-unconfigured' as const,
          reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
          prompted: true,
          slotId: 'sfx',
        };
      }
      return { ok: true as const, scope };
    });

    const sfxOutcome = await runAmbientSfxGeneration({
      prompt: 'Soft rain on cedar roof',
    });
    expect(sfxOutcome.ok).toBe(false);
    if (!sfxOutcome.ok && 'blocked' in sfxOutcome) {
      expect(sfxOutcome.blocked.reason).toBe('slot-unconfigured');
      expect(sfxOutcome.blocked.slotId).toBe('sfx');
    } else {
      throw new Error('Expected sfx slot-unconfigured blocked result');
    }

    const directorOutcome = await runSoundscapeDirector({
      prompt: 'Rainy desk study',
    });
    expect(directorOutcome.ok).toBe(true);
    expect(useSoundStore.getState().isPlaying).toBe(true);
    expect(usePresetStore.getState().presets).toHaveLength(1);
  });
});
