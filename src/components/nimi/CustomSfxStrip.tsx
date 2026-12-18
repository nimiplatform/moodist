import { useEffect, useRef } from 'react';
import { FaPause, FaPlay, FaRegTrashAlt } from 'react-icons/fa/index';
import { BsSoundwave } from 'react-icons/bs/index';

import { useSoundStore } from '@/stores/sound';
import { useCustomSfxStore, type ActiveCustomLayer } from '@/nimi/sfx-player';
import { cn } from '@/helpers/styles';

import styles from './CustomSfxStrip.module.css';

function CustomSfxTrack({
  layer,
  globalPlaying,
}: {
  layer: ActiveCustomLayer;
  globalPlaying: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const setLayerVolume = useCustomSfxStore(state => state.setLayerVolume);
  const toggleLayerEnabled = useCustomSfxStore(
    state => state.toggleLayerEnabled,
  );
  const removeLayer = useCustomSfxStore(state => state.removeLayer);

  const shouldPlay = globalPlaying && layer.enabled;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = layer.volume;
  }, [layer.volume]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (shouldPlay) {
      void audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }, [shouldPlay, layer.objectUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.pause();
    };
  }, []);

  return (
    <div className={styles.item}>
      <audio
        loop
        preload="auto"
        ref={audioRef}
        src={layer.objectUrl || undefined}
      />

      <button
        aria-label={
          layer.enabled ? `Mute ${layer.title}` : `Unmute ${layer.title}`
        }
        className={cn(styles.toggle, shouldPlay && styles.active)}
        type="button"
        onClick={() => toggleLayerEnabled(layer.id)}
      >
        {shouldPlay ? <FaPause /> : <FaPlay />}
      </button>

      <div className={styles.meta}>
        <strong title={layer.prompt}>{layer.title}</strong>
        <span>
          Custom AI Loop · {Math.max(1, Math.round(layer.durationMs / 1000))}s
          {!globalPlaying && layer.enabled ? ' · Paused with mixer' : ''}
        </span>
      </div>

      <label className={styles.volume}>
        <input
          aria-label={`Volume for ${layer.title}`}
          max={1}
          min={0}
          step={0.05}
          type="range"
          value={layer.volume}
          onChange={e => setLayerVolume(layer.id, Number(e.target.value))}
        />
        <span>{Math.round(layer.volume * 100)}%</span>
      </label>

      <button
        aria-label={`Remove ${layer.title}`}
        className={styles.remove}
        type="button"
        onClick={() => removeLayer(layer.id)}
      >
        <FaRegTrashAlt />
      </button>
    </div>
  );
}

export function CustomSfxStrip() {
  const layers = useCustomSfxStore(state => state.layers);
  const globalPlaying = useSoundStore(state => state.isPlaying);

  if (layers.length === 0) {
    return null;
  }

  return (
    <section aria-label="Custom AI ambient layers" className={styles.strip}>
      <div className={styles.header}>
        <h2 className={styles.heading}>
          <BsSoundwave aria-hidden="true" />
          Custom AI Ambient Layers
        </h2>
        <span className={styles.hint}>
          Session audio · synced with Play / Pause
        </span>
      </div>

      <div className={styles.list}>
        {layers.map(layer => (
          <CustomSfxTrack
            globalPlaying={globalPlaying}
            key={layer.id}
            layer={layer}
          />
        ))}
      </div>
    </section>
  );
}
