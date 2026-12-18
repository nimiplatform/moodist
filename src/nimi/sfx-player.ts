import { create } from 'zustand';
import type { GeneratedAmbientLayer } from './sfx';

export interface ActiveCustomLayer {
  readonly id: string;
  readonly title: string;
  readonly prompt: string;
  readonly mimeType: string;
  readonly durationMs: number;
  readonly objectUrl: string;
  readonly volume: number;
  readonly enabled: boolean;
}

interface CustomSfxStore {
  readonly layers: readonly ActiveCustomLayer[];
  addLayer: (layer: GeneratedAmbientLayer) => ActiveCustomLayer;
  setLayerVolume: (id: string, volume: number) => void;
  toggleLayerEnabled: (id: string) => void;
  removeLayer: (id: string) => void;
  clearAll: () => void;
}

function createBlobUrl(bytes: Uint8Array, mimeType: string): string {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return '';
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType || 'audio/mpeg' });
  return URL.createObjectURL(blob);
}

function revokeBlobUrl(url: string): void {
  if (
    url &&
    typeof URL !== 'undefined' &&
    typeof URL.revokeObjectURL === 'function'
  ) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore cleanup errors.
    }
  }
}

export const useCustomSfxStore = create<CustomSfxStore>((set, get) => ({
  layers: [],

  addLayer(layer) {
    const entry: ActiveCustomLayer = {
      id: layer.id,
      title: layer.title,
      prompt: layer.prompt,
      mimeType: layer.mimeType,
      durationMs: layer.durationMs,
      objectUrl: createBlobUrl(layer.bytes, layer.mimeType),
      volume: 0.55,
      enabled: true,
    };
    set({ layers: [entry, ...get().layers] });
    return entry;
  },

  setLayerVolume(id, volume) {
    const clamped = Math.min(1, Math.max(0, Math.round(volume * 100) / 100));
    set({
      layers: get().layers.map(item =>
        item.id === id ? { ...item, volume: clamped } : item,
      ),
    });
  },

  toggleLayerEnabled(id) {
    set({
      layers: get().layers.map(item =>
        item.id === id ? { ...item, enabled: !item.enabled } : item,
      ),
    });
  },

  removeLayer(id) {
    const existing = get().layers.find(item => item.id === id);
    if (existing) {
      revokeBlobUrl(existing.objectUrl);
    }
    set({ layers: get().layers.filter(item => item.id !== id) });
  },

  clearAll() {
    for (const item of get().layers) {
      revokeBlobUrl(item.objectUrl);
    }
    set({ layers: [] });
  },
}));

export function clearAllCustomSfxLayers(): void {
  useCustomSfxStore.getState().clearAll();
}
