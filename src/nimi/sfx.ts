import type { NimiRequireRuntimeBlockedResult } from '@nimiplatform/app-shell';
import type {
  NimiLocalAppScenarioArtifact,
  NimiLocalAppScenarioJob,
  NimiLocalAppScenarioJobSpec,
} from '@nimiplatform/sdk/app';

import {
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  nimiActiveTasks,
  NIMI_SLOT_SFX,
} from './runtime';

export type SoundEffectGenerateSpec = Extract<
  NimiLocalAppScenarioJobSpec,
  { readonly type: 'sound-effect-generate' }
>;

export interface AmbientSfxProgress {
  readonly status: NimiLocalAppScenarioJob['status'];
  readonly progressPercent: number;
}

export interface GeneratedAmbientLayer {
  readonly id: string;
  readonly title: string;
  readonly prompt: string;
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly durationMs: number;
  readonly artifactId: string;
}

export type AmbientSfxResult =
  | {
      readonly ok: true;
      readonly layer: GeneratedAmbientLayer;
    }
  | {
      readonly ok: false;
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly ok: false;
      readonly cancelled: true;
    }
  | {
      readonly ok: false;
      readonly error: Error;
    };

export function buildAmbientSfxSpec(input: {
  readonly prompt: string;
  readonly durationSeconds?: number;
  readonly loop?: boolean;
  readonly promptInfluence?: number;
}): SoundEffectGenerateSpec {
  const durationSeconds = Math.min(
    10,
    Math.max(2, Math.round(input.durationSeconds ?? 6)),
  );
  const spec: {
    type: 'sound-effect-generate';
    prompt: string;
    durationSeconds: number;
    loop?: boolean;
    promptInfluence?: number;
  } = {
    type: 'sound-effect-generate',
    prompt: input.prompt.trim(),
    durationSeconds,
  };
  if (typeof input.loop === 'boolean') {
    spec.loop = input.loop;
  }
  if (
    typeof input.promptInfluence === 'number' &&
    Number.isFinite(input.promptInfluence)
  ) {
    spec.promptInfluence = Math.min(1, Math.max(0, input.promptInfluence));
  }
  return spec;
}

function createSubmissionId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return `moodist-sfx-${crypto.randomUUID()}`;
  }
  return `moodist-sfx-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function pickPrimaryAudioArtifact(
  artifacts: readonly NimiLocalAppScenarioArtifact[],
): NimiLocalAppScenarioArtifact | null {
  if (artifacts.length === 0) return null;
  return (
    artifacts.find(item => item.artifactRole === 'primary') ??
    artifacts.find(item => item.mimeType.startsWith('audio/')) ??
    artifacts[0]
  );
}

function deriveLayerTitle(prompt: string, explicitTitle?: string): string {
  if (explicitTitle?.trim()) {
    return explicitTitle.trim().slice(0, 48);
  }
  const cleaned = prompt.trim().replace(/\s+/gu, ' ');
  if (cleaned.length <= 36) return cleaned;
  return `${cleaned.slice(0, 35).trimEnd()}…`;
}

/**
 * Generates a custom loopable ambient audio layer via the optional `sfx`
 * (`audio.sound_effect.generate`) slot using `scope.client.ai.scenarioJobs`.
 */
export async function runAmbientSfxGeneration(options: {
  readonly prompt: string;
  readonly title?: string;
  readonly durationSeconds?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: AmbientSfxProgress) => void;
}): Promise<AmbientSfxResult> {
  const prompt = options.prompt.trim();
  if (!prompt) {
    return {
      ok: false,
      error: new Error('Describe the ambient texture you want to generate.'),
    };
  }

  const guard = await guardNimiRuntime({
    feature: 'Custom Ambient Layer',
    action: 'ai',
    slotId: NIMI_SLOT_SFX,
  });

  if (!guard.ok) {
    if (isNimiConnectionRequiredResult(guard)) {
      return { ok: false, blocked: guard };
    }
    return {
      ok: false,
      error: new Error('Nimi Runtime is unavailable.'),
    };
  }

  const scope = guard.scope;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { ok: false, cancelled: true };
  }

  const spec = buildAmbientSfxSpec({
    prompt,
    durationSeconds: options.durationSeconds ?? 6,
  });

  let cancelled = false;
  let activeJobId: string | null = null;
  let cancelSubscription: (() => Promise<void>) | null = null;

  const triggerCancel = () => {
    cancelled = true;
    void cancelSubscription?.().catch(() => undefined);
    if (activeJobId) {
      const jobToCancel = activeJobId;
      activeJobId = null;
      void scope.client.ai.scenarioJobs
        .cancel(jobToCancel, 'cancelled_by_user')
        .catch(() => undefined);
    }
  };

  const unregisterTask = nimiActiveTasks.register(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  try {
    const submitted = await scope.client.ai.scenarioJobs.submit(spec, {
      clientSubmissionId: createSubmissionId(),
      selection: { slotId: NIMI_SLOT_SFX },
    });

    let job = submitted.job;
    activeJobId = job.jobId;
    options.onProgress?.({
      status: job.status,
      progressPercent: job.progressPercent,
    });

    if (cancelled || options.signal?.aborted || scope.signal.aborted) {
      triggerCancel();
      return { ok: false, cancelled: true };
    }

    const isTerminalStatus = (status: string) =>
      status === 'completed' ||
      status === 'failed' ||
      status === 'canceled' ||
      status === 'timeout';

    if (!isTerminalStatus(job.status)) {
      let pollTimer: ReturnType<typeof setInterval> | null = null;
      let subscriptionClosed = false;
      const closeSubscription = () => {
        if (subscriptionClosed) return;
        subscriptionClosed = true;
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        void cancelSubscription?.().catch(() => undefined);
      };

      const subscription = await scope.client.ai.scenarioJobs.subscribe(
        job.jobId,
      );
      cancelSubscription = () => subscription.cancel();

      // Poll scenarioJobs.get as a safety net for async cloud providers whose
      // subscribe stream stalls after emitting `running`.
      pollTimer = setInterval(() => {
        if (
          cancelled ||
          subscriptionClosed ||
          options.signal?.aborted ||
          scope.signal.aborted
        ) {
          closeSubscription();
          return;
        }
        void scope.client.ai.scenarioJobs
          .get(job.jobId)
          .then(res => {
            if (!res?.job || subscriptionClosed) return;
            job = res.job;
            options.onProgress?.({
              status: job.status,
              progressPercent: job.progressPercent,
            });
            if (isTerminalStatus(job.status)) {
              closeSubscription();
            }
          })
          .catch(() => undefined);
      }, 2000);

      try {
        for await (const event of subscription) {
          if (cancelled || options.signal?.aborted || scope.signal.aborted) {
            triggerCancel();
            return { ok: false, cancelled: true };
          }
          job = event.job;
          options.onProgress?.({
            status: job.status,
            progressPercent: job.progressPercent,
          });
          if (
            isTerminalStatus(job.status) ||
            event.eventType === 'completed' ||
            event.eventType === 'failed' ||
            event.eventType === 'canceled' ||
            event.eventType === 'timeout'
          ) {
            break;
          }
        }
      } finally {
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      }
    }

    activeJobId = null;

    if (cancelled || job.status === 'canceled') {
      return { ok: false, cancelled: true };
    }

    if (job.status !== 'completed') {
      const detail =
        job.reasonDetail || job.reasonCode || `status=${job.status}`;
      return {
        ok: false,
        error: new Error(`Ambient sound generation failed (${detail}).`),
      };
    }

    let primaryArtifact = pickPrimaryAudioArtifact(job.artifacts);
    if (!primaryArtifact) {
      const refreshed = await scope.client.ai.scenarioJobs.get(job.jobId);
      primaryArtifact = pickPrimaryAudioArtifact(refreshed.job.artifacts);
    }

    if (!primaryArtifact) {
      return {
        ok: false,
        error: new Error(
          'Sound generation completed without an audio artifact.',
        ),
      };
    }

    let bytes = primaryArtifact.bytes;
    let mimeType = primaryArtifact.mimeType || 'audio/mpeg';
    if (!bytes || bytes.byteLength === 0) {
      const fetched = await scope.client.ai.artifacts.read(
        primaryArtifact.artifactId,
      );
      bytes = fetched.bytes;
      mimeType = fetched.mimeType || mimeType;
    }

    if (!bytes || bytes.byteLength === 0) {
      return {
        ok: false,
        error: new Error('Generated audio artifact was empty.'),
      };
    }

    return {
      ok: true,
      layer: {
        id: `sfx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: deriveLayerTitle(prompt, options.title),
        prompt,
        bytes,
        mimeType,
        durationMs:
          primaryArtifact.durationMs > 0
            ? primaryArtifact.durationMs
            : (spec.durationSeconds ?? 10) * 1000,
        artifactId: primaryArtifact.artifactId,
      },
    };
  } catch (error) {
    if (cancelled || options.signal?.aborted || scope.signal.aborted) {
      return { ok: false, cancelled: true };
    }
    return {
      ok: false,
      error: error instanceof Error ? error : new Error(String(error)),
    };
  } finally {
    unregisterTask();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal.removeEventListener('abort', triggerCancel);
  }
}
