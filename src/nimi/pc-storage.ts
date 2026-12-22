import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiRequireRuntimeBlockedResult,
  NimiScopeChangeReason,
  NimiShellElement,
} from '@nimiplatform/app-shell';
import { isNimiStorageNotFoundError } from '@nimiplatform/sdk/app';
import type { NimiJsonValue } from '@nimiplatform/sdk/contracts';

import { usePresetStore } from '@/stores/preset';
import type { DirectedFocusRitual } from './director';
import {
  getActiveNimiShell,
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  nimiActiveTasks,
  waitForActiveNimiShell,
} from './runtime';
import { clearAllCustomSfxLayers } from './sfx-player';

export const NIMI_SOUNDSCAPES_DOC_PATH = 'moodist/v1/soundscapes.json';
const MAX_SOUNDSCAPES_COUNT = 120;
const MAX_JSON_BYTES = 200 * 1024;

export interface NimiSavedSoundscape {
  readonly id: string;
  readonly label: string;
  readonly sounds: Readonly<Record<string, number>>;
  readonly description?: string;
  readonly ritual?: DirectedFocusRitual;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface NimiSoundscapesDoc {
  readonly format: 'moodist.nimi-soundscapes/v1';
  readonly schemaVersion: 1;
  readonly updatedAt: string;
  readonly soundscapes: readonly NimiSavedSoundscape[];
}

export type NimiStorageStatus =
  | 'guest-local'
  | 'loading'
  | 'ready'
  | 'saving'
  | 'error';

export interface PendingGuestPresetImport {
  readonly viewKey: string;
  readonly guestCount: number;
}

export interface NimiSoundscapesSnapshot {
  readonly connected: boolean;
  readonly status: NimiStorageStatus;
  readonly accountLabel: string | null;
  readonly viewKey: string | null;
  readonly soundscapes: readonly NimiSavedSoundscape[];
  readonly lastConfirmedAt: string | null;
  readonly lastError: string | null;
  readonly pendingGuestImport: PendingGuestPresetImport | null;
}

export type NimiSoundscapeActionResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly ok: false; readonly error: Error };

type RuntimeJsonStorage = Pick<
  NimiAppScope['client']['storage'],
  'readJson' | 'writeJson'
>;
type SnapshotListener = (snapshot: NimiSoundscapesSnapshot) => void;

function createSoundscapeId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeSoundVolumes(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      result[key] = Math.round(Math.min(1, Math.max(0.05, value)) * 100) / 100;
    }
  }
  return result;
}

export function parseSoundscapesDoc(value: unknown): NimiSavedSoundscape[] {
  if (!value || typeof value !== 'object') return [];
  const doc = value as Partial<NimiSoundscapesDoc>;
  if (
    doc.format !== 'moodist.nimi-soundscapes/v1' ||
    !Array.isArray(doc.soundscapes)
  ) {
    return [];
  }
  const seen = new Set<string>();
  const valid: NimiSavedSoundscape[] = [];
  for (const entry of doc.soundscapes) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Partial<NimiSavedSoundscape>;
    if (typeof item.id !== 'string' || !item.id.trim() || seen.has(item.id)) {
      continue;
    }
    const sounds = sanitizeSoundVolumes(item.sounds);
    if (Object.keys(sounds).length === 0) continue;
    seen.add(item.id);
    valid.push({
      id: item.id,
      label:
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim().slice(0, 72)
          : 'Untitled mix',
      sounds,
      ...(typeof item.description === 'string' && item.description.trim()
        ? { description: item.description.trim().slice(0, 280) }
        : {}),
      ...(item.ritual && typeof item.ritual === 'object'
        ? {
            ritual: {
              focusMinutes:
                typeof item.ritual.focusMinutes === 'number'
                  ? item.ritual.focusMinutes
                  : 25,
              breakMinutes:
                typeof item.ritual.breakMinutes === 'number'
                  ? item.ritual.breakMinutes
                  : 5,
              intention:
                typeof item.ritual.intention === 'string'
                  ? item.ritual.intention
                  : '',
            },
          }
        : {}),
      createdAt:
        typeof item.createdAt === 'string'
          ? item.createdAt
          : new Date(0).toISOString(),
      updatedAt:
        typeof item.updatedAt === 'string'
          ? item.updatedAt
          : new Date(0).toISOString(),
    });
  }
  return valid.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function readSoundscapesFromStorage(
  storage: RuntimeJsonStorage,
): Promise<{
  readonly soundscapes: NimiSavedSoundscape[];
  readonly updatedAt: string | null;
}> {
  try {
    const doc = await storage.readJson(NIMI_SOUNDSCAPES_DOC_PATH);
    const updatedAt =
      doc.value &&
      typeof doc.value === 'object' &&
      typeof (doc.value as { updatedAt?: unknown }).updatedAt === 'string'
        ? (doc.value as { updatedAt: string }).updatedAt
        : null;
    return {
      soundscapes: parseSoundscapesDoc(doc.value),
      updatedAt,
    };
  } catch (error) {
    if (isNimiStorageNotFoundError(error)) {
      return { soundscapes: [], updatedAt: null };
    }
    throw error;
  }
}

export async function writeSoundscapesToStorage(
  storage: RuntimeJsonStorage,
  soundscapes: readonly NimiSavedSoundscape[],
  now: string,
): Promise<void> {
  const trimmed = [...soundscapes]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_SOUNDSCAPES_COUNT);
  const payload: NimiSoundscapesDoc = {
    format: 'moodist.nimi-soundscapes/v1',
    schemaVersion: 1,
    updatedAt: now,
    soundscapes: trimmed,
  };
  const normalizedPayload = JSON.parse(
    JSON.stringify(payload),
  ) as NimiJsonValue;
  const byteLength = new TextEncoder().encode(
    JSON.stringify(normalizedPayload),
  ).byteLength;
  if (byteLength > MAX_JSON_BYTES) {
    throw new Error(
      'Nimi PC saved soundscapes exceeded the single-document storage budget. Delete an older mix before saving.',
    );
  }
  await storage.writeJson(NIMI_SOUNDSCAPES_DOC_PATH, normalizedPayload);
}

function resolveAccountLabel(
  snapshot: NimiAppSessionSnapshot | null,
): string | null {
  if (!snapshot) return null;
  if (snapshot.identity.status === 'signed-in' && snapshot.identity.user) {
    return (
      snapshot.identity.user.displayName ||
      snapshot.identity.user.handle ||
      null
    );
  }
  return null;
}

function mixSignature(
  label: string,
  sounds: Readonly<Record<string, number>>,
): string {
  const entries = Object.entries(sounds)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${Math.round(v * 100)}`);
  return `${label.trim().toLowerCase()}|${entries.join(',')}`;
}

function staleScopeResult() {
  return {
    ok: false as const,
    error: new Error('Nimi PC connection changed.'),
  };
}

export class NimiSoundscapeStorageController {
  private readonly listeners = new Set<SnapshotListener>();
  private readonly resolvedGuestOfferViewKeys = new Set<string>();
  private started = false;
  private shell: NimiShellElement | null = null;
  private activeScope: NimiAppScope | null = null;
  private cleanupShellListeners: (() => void) | null = null;
  private state: NimiSoundscapesSnapshot = {
    connected: false,
    status: 'guest-local',
    accountLabel: null,
    viewKey: null,
    soundscapes: [],
    lastConfirmedAt: null,
    lastError: null,
    pendingGuestImport: null,
  };

  getSnapshot(): NimiSoundscapesSnapshot {
    return this.state;
  }

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setState(patch: Partial<NimiSoundscapesSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch {
        // Ignore subscriber error.
      }
    }
  }

  /**
   * Passive startup: observes `<nimi-shell>` without ever calling
   * `requireNimiRuntime({ silent: false })` or opening Nimi Center.
   */
  start(): void {
    if (this.started) return;
    this.started = true;

    const existing = getActiveNimiShell();
    if (existing) {
      this.attachShell(existing);
      return;
    }

    void waitForActiveNimiShell(15_000).then(shell => {
      if (!this.started || !shell) return;
      this.attachShell(shell);
    });
  }

  stop(): void {
    this.started = false;
    this.cleanupShellListeners?.();
    this.cleanupShellListeners = null;
    this.shell = null;
    this.activeScope = null;
  }

  /** Reset internal state (for unit tests). */
  resetForTests(): void {
    this.stop();
    this.resolvedGuestOfferViewKeys.clear();
    this.setState({
      connected: false,
      status: 'guest-local',
      accountLabel: null,
      viewKey: null,
      soundscapes: [],
      lastConfirmedAt: null,
      lastError: null,
      pendingGuestImport: null,
    });
  }

  attachShell(shell: NimiShellElement): void {
    if (this.shell === shell) return;
    this.cleanupShellListeners?.();
    this.shell = shell;

    const onScopeChange = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          readonly scope: NimiAppScope | null;
          readonly viewKey: string | null;
          readonly retained?: boolean;
          readonly reason?: NimiScopeChangeReason;
        }>
      ).detail;

      if (detail?.scope) {
        void this.handleScopeConnected(detail.scope, detail.viewKey);
      } else {
        const shouldClearAccount =
          detail?.reason === 'signed-out' ||
          detail?.reason === 'revoked' ||
          detail?.reason === 'session-changed' ||
          detail?.retained === false;
        if (shouldClearAccount) {
          this.handleAccountCleared();
        } else {
          // Transient disconnect (retained: true) emits scope: null while the view is retained:
          // cancel in-flight AI work only and preserve loaded soundscapes/mixes.
          this.handleTransientDisconnect();
        }
      }
    };

    const onRevoked = () => {
      this.handleAccountCleared();
    };

    const onDisconnected = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          readonly manual?: boolean;
          readonly retained?: boolean;
        }>
      ).detail;
      if (detail && detail.retained === false) {
        this.handleAccountCleared();
      } else {
        this.handleTransientDisconnect();
      }
    };

    const syncSnapshot = () => {
      const snapshot = shell.snapshot;
      if (!snapshot) return;
      if (snapshot.revoked || snapshot.identity.status === 'signed-out') {
        if (this.state.viewKey !== null || snapshot.revoked)
          this.handleAccountCleared();
        return;
      }
      const label = resolveAccountLabel(snapshot);
      if (label !== this.state.accountLabel) {
        this.setState({ accountLabel: label });
      }
      const view = snapshot.view;
      if (view?.scope && view.scope !== this.activeScope) {
        void this.handleScopeConnected(view.scope, view.viewKey);
      }
    };

    shell.addEventListener('nimi:ready', syncSnapshot);
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:revoked', onRevoked);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:state-change', syncSnapshot);

    this.cleanupShellListeners = () => {
      shell.removeEventListener('nimi:scope-change', onScopeChange);
      shell.removeEventListener('nimi:revoked', onRevoked);
      shell.removeEventListener('nimi:disconnected', onDisconnected);
      shell.removeEventListener('nimi:state-change', syncSnapshot);
      shell.removeEventListener('nimi:ready', syncSnapshot);
    };

    syncSnapshot();
  }

  private admittedViewKey(scope: NimiAppScope): string | null {
    const snapshot = (this.shell ?? getActiveNimiShell())?.snapshot;
    if (
      scope.signal.aborted ||
      snapshot?.revoked ||
      snapshot?.view?.scope !== scope
    )
      return null;
    return snapshot.view.viewKey;
  }

  private isCurrent(scope: NimiAppScope): boolean {
    return (
      this.activeScope === scope &&
      this.admittedViewKey(scope) === this.state.viewKey
    );
  }

  private beginStorageAction(
    scope: NimiAppScope,
    status: 'loading' | 'saving',
    eventKey?: string | null,
  ) {
    const viewKey = this.admittedViewKey(scope);
    if (!viewKey || (eventKey && eventKey !== viewKey)) return null;
    const isAccountSwitch =
      this.state.viewKey !== null && this.state.viewKey !== viewKey;
    if (isAccountSwitch) {
      nimiActiveTasks.abortAll();
      clearAllCustomSfxLayers();
    }

    this.activeScope = scope;
    this.setState({
      connected: true,
      viewKey,
      accountLabel: resolveAccountLabel(this.shell?.snapshot ?? null),
      status,
      soundscapes: isAccountSwitch ? [] : this.state.soundscapes,
      lastConfirmedAt: isAccountSwitch ? null : this.state.lastConfirmedAt,
      lastError: null,
      pendingGuestImport: null,
    });

    return viewKey;
  }

  private async handleScopeConnected(
    scope: NimiAppScope,
    eventKey: string | null,
  ) {
    if (!this.beginStorageAction(scope, 'loading', eventKey)) return;
    try {
      const { soundscapes, updatedAt } = await readSoundscapesFromStorage(
        scope.client.storage,
      );
      if (!this.isCurrent(scope)) return;

      this.setState({
        connected: true,
        status: 'ready',
        soundscapes,
        lastConfirmedAt: updatedAt,
        lastError: null,
        pendingGuestImport: null,
      });
    } catch (error) {
      if (!this.isCurrent(scope)) return;
      this.setState({
        status: 'error',
        lastError: error instanceof Error ? error.message : String(error),
      });
    }
  }

  handleTransientDisconnect(): void {
    nimiActiveTasks.abortAll();
    this.activeScope = null;
    this.setState({
      connected: false,
      lastError: null,
    });
  }

  handleAccountCleared(): void {
    nimiActiveTasks.abortAll();
    clearAllCustomSfxLayers();
    this.activeScope = null;
    this.setState({
      connected: false,
      status: 'guest-local',
      accountLabel: null,
      viewKey: null,
      soundscapes: [],
      lastConfirmedAt: null,
      lastError: null,
      pendingGuestImport: null,
    });
  }

  handleScopeLost(): void {
    this.handleAccountCleared();
  }

  dismissGuestImportOffer(): void {
    if (this.state.pendingGuestImport) {
      this.resolvedGuestOfferViewKeys.add(
        this.state.pendingGuestImport.viewKey,
      );
    }
    this.setState({ pendingGuestImport: null });
  }

  async refreshOnDemand(): Promise<
    NimiSoundscapeActionResult<readonly NimiSavedSoundscape[]>
  > {
    const guard = await guardNimiRuntime({
      feature: 'Nimi PC Saved Soundscapes',
      action: 'storage',
    });
    if (!guard.ok) {
      if (isNimiConnectionRequiredResult(guard)) {
        return { ok: false, blocked: guard };
      }
      return {
        ok: false,
        error: new Error('Nimi PC storage unavailable.'),
      };
    }

    const scope = guard.scope;
    if (!this.beginStorageAction(scope, 'loading')) return staleScopeResult();

    try {
      const { soundscapes, updatedAt } = await readSoundscapesFromStorage(
        scope.client.storage,
      );
      if (!this.isCurrent(scope)) return staleScopeResult();
      this.setState({
        status: 'ready',
        soundscapes,
        lastConfirmedAt: updatedAt,
        lastError: null,
      });
      return { ok: true, data: soundscapes };
    } catch (error) {
      if (!this.isCurrent(scope)) return staleScopeResult();
      const err = error instanceof Error ? error : new Error(String(error));
      this.setState({ status: 'error', lastError: err.message });
      return { ok: false, error: err };
    }
  }

  async saveSoundscape(input: {
    readonly label: string;
    readonly sounds: Readonly<Record<string, number>>;
    readonly description?: string;
    readonly ritual?: DirectedFocusRitual;
    readonly existingId?: string;
  }): Promise<
    NimiSoundscapeActionResult<{
      readonly saved: NimiSavedSoundscape;
      readonly soundscapes: readonly NimiSavedSoundscape[];
    }>
  > {
    const cleanSounds = sanitizeSoundVolumes(input.sounds);
    if (Object.keys(cleanSounds).length === 0) {
      return {
        ok: false,
        error: new Error('Select at least one sound before saving to Nimi PC.'),
      };
    }

    const guard = await guardNimiRuntime({
      feature: 'Save Soundscape to Nimi PC',
      action: 'storage',
    });
    if (!guard.ok) {
      if (isNimiConnectionRequiredResult(guard)) {
        return { ok: false, blocked: guard };
      }
      return {
        ok: false,
        error: new Error('Nimi PC storage unavailable.'),
      };
    }

    const scope = guard.scope;
    if (!this.beginStorageAction(scope, 'saving')) return staleScopeResult();
    const cleanLabel = input.label.trim().slice(0, 72) || 'Untitled mix';
    const now = new Date().toISOString();

    try {
      const { soundscapes: existingList } = await readSoundscapesFromStorage(
        scope.client.storage,
      );
      if (!this.isCurrent(scope)) return staleScopeResult();
      const existing = input.existingId
        ? existingList.find(item => item.id === input.existingId)
        : undefined;

      const saved: NimiSavedSoundscape = {
        id: existing?.id ?? createSoundscapeId(),
        label: cleanLabel,
        sounds: cleanSounds,
        ...(input.description?.trim()
          ? { description: input.description.trim().slice(0, 280) }
          : {}),
        ...(input.ritual ? { ritual: input.ritual } : {}),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      const nextList = [
        saved,
        ...existingList.filter(item => item.id !== saved.id),
      ];
      await writeSoundscapesToStorage(scope.client.storage, nextList, now);
      if (!this.isCurrent(scope)) return staleScopeResult();

      this.setState({
        status: 'ready',
        soundscapes: nextList,
        lastConfirmedAt: now,
        lastError: null,
      });

      return { ok: true, data: { saved, soundscapes: nextList } };
    } catch (error) {
      if (!this.isCurrent(scope)) return staleScopeResult();
      const err = error instanceof Error ? error : new Error(String(error));
      this.setState({ status: 'error', lastError: err.message });
      return { ok: false, error: err };
    }
  }

  async deleteSoundscape(
    id: string,
  ): Promise<NimiSoundscapeActionResult<readonly NimiSavedSoundscape[]>> {
    const guard = await guardNimiRuntime({
      feature: 'Delete Nimi PC Soundscape',
      action: 'storage',
    });
    if (!guard.ok) {
      if (isNimiConnectionRequiredResult(guard)) {
        return { ok: false, blocked: guard };
      }
      return {
        ok: false,
        error: new Error('Nimi PC storage unavailable.'),
      };
    }

    const scope = guard.scope;
    const now = new Date().toISOString();
    const viewKey = this.beginStorageAction(scope, 'saving');
    if (!viewKey) return staleScopeResult();

    try {
      const { soundscapes: existingList } = await readSoundscapesFromStorage(
        scope.client.storage,
      );
      if (!this.isCurrent(scope)) return staleScopeResult();
      const nextList = existingList.filter(item => item.id !== id);
      await writeSoundscapesToStorage(scope.client.storage, nextList, now);
      if (!this.isCurrent(scope)) return staleScopeResult();

      this.setState({
        status: 'ready',
        soundscapes: nextList,
        lastConfirmedAt: now,
        lastError: null,
      });
      return { ok: true, data: nextList };
    } catch (error) {
      if (!this.isCurrent(scope)) return staleScopeResult();
      const err = error instanceof Error ? error : new Error(String(error));
      this.setState({ status: 'error', lastError: err.message });
      return { ok: false, error: err };
    }
  }

  /**
   * Explicitly imports guest local presets into Nimi PC managed storage ONLY
   * when triggered directly by the user. Never runs automatically.
   */
  async importGuestPresetsToNimiPC(): Promise<
    NimiSoundscapeActionResult<{
      readonly importedCount: number;
      readonly soundscapes: readonly NimiSavedSoundscape[];
    }>
  > {
    const guestPresets = usePresetStore.getState().presets;
    if (guestPresets.length === 0) {
      this.dismissGuestImportOffer();
      return {
        ok: true,
        data: { importedCount: 0, soundscapes: this.state.soundscapes },
      };
    }

    const guard = await guardNimiRuntime({
      feature: 'Import Guest Mixes to Nimi PC',
      action: 'storage',
    });
    if (!guard.ok) {
      if (isNimiConnectionRequiredResult(guard)) {
        return { ok: false, blocked: guard };
      }
      return {
        ok: false,
        error: new Error('Nimi PC storage unavailable.'),
      };
    }

    const scope = guard.scope;
    const now = new Date().toISOString();
    const viewKey = this.beginStorageAction(scope, 'saving');
    if (!viewKey) return staleScopeResult();

    try {
      const { soundscapes: existingList } = await readSoundscapesFromStorage(
        scope.client.storage,
      );
      if (!this.isCurrent(scope)) return staleScopeResult();
      const existingSignatures = new Set(
        existingList.map(item => mixSignature(item.label, item.sounds)),
      );
      const imported: NimiSavedSoundscape[] = [];
      for (const preset of guestPresets) {
        const cleanSounds = sanitizeSoundVolumes(preset.sounds);
        if (Object.keys(cleanSounds).length === 0) continue;
        const label = preset.label.trim().slice(0, 72) || 'Untitled mix';
        const sig = mixSignature(label, cleanSounds);
        if (existingSignatures.has(sig)) continue;
        existingSignatures.add(sig);
        imported.push({
          id: createSoundscapeId(),
          label,
          sounds: cleanSounds,
          createdAt: now,
          updatedAt: now,
        });
      }

      const nextList = [...imported, ...existingList];
      if (imported.length > 0) {
        await writeSoundscapesToStorage(scope.client.storage, nextList, now);
      }
      if (!this.isCurrent(scope)) return staleScopeResult();
      this.resolvedGuestOfferViewKeys.add(viewKey);
      this.setState({
        status: 'ready',
        soundscapes: nextList,
        lastConfirmedAt: imported.length > 0 ? now : this.state.lastConfirmedAt,
        pendingGuestImport: null,
        lastError: null,
      });

      return {
        ok: true,
        data: { importedCount: imported.length, soundscapes: nextList },
      };
    } catch (error) {
      if (!this.isCurrent(scope)) return staleScopeResult();
      const err = error instanceof Error ? error : new Error(String(error));
      this.setState({ status: 'error', lastError: err.message });
      return { ok: false, error: err };
    }
  }
}

export const nimiSoundscapeStorage = new NimiSoundscapeStorageController();
