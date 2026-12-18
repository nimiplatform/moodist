import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FaPlay, FaRegTrashAlt } from 'react-icons/fa/index';
import { HiSparkles } from 'react-icons/hi2/index';

import {
  Modal,
  ModalDescription,
  ModalHeader,
  ModalTitle,
} from '@/components/modal';
import { useSoundStore } from '@/stores/sound';
import { useSnackbar } from '@/contexts/snackbar';
import {
  runSoundscapeDirector,
  soundscapeToMixMap,
  type DirectedSoundscape,
} from '@/nimi/director';
import { runAmbientSfxGeneration, type AmbientSfxProgress } from '@/nimi/sfx';
import { useCustomSfxStore } from '@/nimi/sfx-player';
import { nimiSoundscapeStorage } from '@/nimi/pc-storage';
import { cn } from '@/helpers/styles';
import { NimiPcMixesSection } from './NimiPcMixesSection';

import styles from './NimiDirectorModal.module.css';

type DirectorTab = 'director' | 'sfx' | 'saved';

interface NimiDirectorModalProps {
  onClose: () => void;
  show: boolean;
}

const SCENE_SUGGESTIONS = [
  '深夜东京旧书店写代码，外面下着细雨',
  'Sunlit alpine cabin writing morning pages',
  'Quiet rainstorm aboard a night sleeper train',
  'Deep work sprint in a cozy rainy Parisian café',
] as const;

const SFX_SUGGESTIONS = [
  'Gentle rain tapping on cedar wooden eaves, warm and seamless ambient loop',
  'Soft warm vinyl record crackle with subtle room tone, seamless loop',
  'Distant wind chimes and soft mountain breeze at dusk, calm loop',
] as const;

const DURATION_CHOICES = [8, 12, 16] as const;

export function NimiDirectorModal({ onClose, show }: NimiDirectorModalProps) {
  const [tab, setTab] = useState<DirectorTab>('director');

  // Director tab state
  const [scenePrompt, setScenePrompt] = useState('');
  const [directorLoading, setDirectorLoading] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [directorError, setDirectorError] = useState<string | null>(null);
  const [result, setResult] = useState<DirectedSoundscape | null>(null);
  const [savingResult, setSavingResult] = useState(false);
  const directorAbortRef = useRef<AbortController | null>(null);

  // Custom SFX layer tab state
  const [sfxPrompt, setSfxPrompt] = useState('');
  const [sfxDuration, setSfxDuration] = useState<number>(12);
  const [sfxLoading, setSfxLoading] = useState(false);
  const [sfxProgress, setSfxProgress] = useState<AmbientSfxProgress | null>(
    null,
  );
  const [sfxError, setSfxError] = useState<string | null>(null);
  const sfxAbortRef = useRef<AbortController | null>(null);

  const sounds = useSoundStore(state => state.sounds);
  const override = useSoundStore(state => state.override);
  const play = useSoundStore(state => state.play);
  const customLayers = useCustomSfxStore(state => state.layers);
  const addCustomLayer = useCustomSfxStore(state => state.addLayer);
  const removeCustomLayer = useCustomSfxStore(state => state.removeLayer);
  const showSnackbar = useSnackbar();

  useEffect(() => {
    return () => {
      directorAbortRef.current?.abort();
      sfxAbortRef.current?.abort();
    };
  }, []);

  const getCurrentMixMap = (): Record<string, number> => {
    const mix: Record<string, number> = {};
    for (const [id, item] of Object.entries(sounds)) {
      if (item.isSelected) {
        mix[id] = item.volume;
      }
    }
    return mix;
  };

  const handleDirectSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (directorLoading) return;

    const trimmed = scenePrompt.trim();
    if (!trimmed) {
      setDirectorError('Describe a mood, setting, or focus task first.');
      return;
    }

    directorAbortRef.current?.abort();
    const controller = new AbortController();
    directorAbortRef.current = controller;

    setDirectorLoading(true);
    setDirectorError(null);
    setStreamText('');

    try {
      const outcome = await runSoundscapeDirector({
        prompt: trimmed,
        currentMix: getCurrentMixMap(),
        signal: controller.signal,
        onDelta: (_delta, full) => setStreamText(full),
      });

      if (!outcome.ok) {
        if ('blocked' in outcome || 'cancelled' in outcome) {
          return;
        }
        setDirectorError(outcome.error.message);
        return;
      }

      setResult(outcome.soundscape);
    } finally {
      if (directorAbortRef.current === controller) {
        directorAbortRef.current = null;
      }
      setDirectorLoading(false);
    }
  };

  const handleCancelDirector = () => {
    directorAbortRef.current?.abort();
    directorAbortRef.current = null;
    setDirectorLoading(false);
  };

  const handleApplyMix = (soundscape: DirectedSoundscape) => {
    const mixMap = soundscapeToMixMap(soundscape);
    override(mixMap, true);
    play();
    showSnackbar(`Applied "${soundscape.title}".`);
  };

  const handleSaveDirectedMix = async (soundscape: DirectedSoundscape) => {
    if (savingResult) return;
    setSavingResult(true);
    setDirectorError(null);
    try {
      const saved = await nimiSoundscapeStorage.saveSoundscape({
        label: soundscape.title,
        sounds: soundscapeToMixMap(soundscape),
        description: soundscape.atmosphere,
        ritual: soundscape.ritual,
      });
      if (!saved.ok) {
        if ('blocked' in saved) return;
        setDirectorError(saved.error.message);
        return;
      }
      showSnackbar(`Saved "${soundscape.title}" to Nimi PC.`);
    } finally {
      setSavingResult(false);
    }
  };

  const handleSfxSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sfxLoading) return;

    const trimmed = sfxPrompt.trim();
    if (!trimmed) {
      setSfxError('Describe the custom ambient texture to synthesize.');
      return;
    }

    sfxAbortRef.current?.abort();
    const controller = new AbortController();
    sfxAbortRef.current = controller;

    setSfxLoading(true);
    setSfxError(null);
    setSfxProgress({ status: 'submitted', progressPercent: 5 });

    try {
      const outcome = await runAmbientSfxGeneration({
        prompt: trimmed,
        durationSeconds: sfxDuration,
        signal: controller.signal,
        onProgress: progress => setSfxProgress(progress),
      });

      if (!outcome.ok) {
        if ('blocked' in outcome || 'cancelled' in outcome) {
          return;
        }
        setSfxError(outcome.error.message);
        return;
      }

      addCustomLayer(outcome.layer);
      play();
      showSnackbar(`Added custom layer "${outcome.layer.title}".`);
    } finally {
      if (sfxAbortRef.current === controller) {
        sfxAbortRef.current = null;
      }
      setSfxLoading(false);
      setSfxProgress(null);
    }
  };

  const handleCancelSfx = () => {
    sfxAbortRef.current?.abort();
    sfxAbortRef.current = null;
    setSfxLoading(false);
    setSfxProgress(null);
  };

  return (
    <Modal show={show} wide onClose={onClose}>
      <div className={styles.wrapper}>
        <ModalHeader>
          <div>
            <ModalTitle>Nimi AI Soundscape Director</ModalTitle>
            <ModalDescription>
              Turn a mood or focus scene into a live Moodist mix, synthesize
              custom ambient textures, or manage your Nimi PC saved mixes.
            </ModalDescription>
          </div>
        </ModalHeader>

        <div
          className={styles.tabs}
          role="tablist"
          aria-label="Nimi soundscape tools"
        >
          <button
            aria-selected={tab === 'director'}
            className={cn(styles.tab, tab === 'director' && styles.activeTab)}
            role="tab"
            type="button"
            onClick={() => setTab('director')}
          >
            AI Director
          </button>
          <button
            aria-selected={tab === 'sfx'}
            className={cn(styles.tab, tab === 'sfx' && styles.activeTab)}
            role="tab"
            type="button"
            onClick={() => setTab('sfx')}
          >
            Custom Layer
          </button>
          <button
            aria-selected={tab === 'saved'}
            className={cn(styles.tab, tab === 'saved' && styles.activeTab)}
            role="tab"
            type="button"
            onClick={() => setTab('saved')}
          >
            Nimi PC Mixes
          </button>
        </div>

        {tab === 'director' && (
          <>
            <div className={styles.slotBar}>
              <div className={styles.slotCopy}>
                <strong>Soundscape Director Model</strong>
                <span>
                  Composes live multi-track mixes from Moodist&apos;s built-in
                  catalog
                </span>
              </div>
              <nimi-model-pill slot-id="director" />
            </div>

            <form className={styles.form} onSubmit={handleDirectSubmit}>
              <textarea
                aria-label="Describe your mood, scene, or focus task"
                className={styles.textarea}
                disabled={directorLoading}
                placeholder="e.g. 深夜东京旧书店写代码，外面下着细雨 — or Quiet autumn library during a rainstorm"
                value={scenePrompt}
                onChange={e => setScenePrompt(e.target.value)}
              />

              <div className={styles.chips}>
                {SCENE_SUGGESTIONS.map(sample => (
                  <button
                    className={styles.chip}
                    disabled={directorLoading}
                    key={sample}
                    type="button"
                    onClick={() => setScenePrompt(sample)}
                  >
                    {sample}
                  </button>
                ))}
              </div>

              <div className={styles.actionRow}>
                {directorLoading ? (
                  <button
                    className={styles.btn}
                    type="button"
                    onClick={handleCancelDirector}
                  >
                    Cancel
                  </button>
                ) : (
                  <button
                    className={cn(styles.btn, styles.primary)}
                    disabled={!scenePrompt.trim()}
                    type="submit"
                  >
                    <HiSparkles aria-hidden="true" />
                    Direct Soundscape
                  </button>
                )}
              </div>
            </form>

            {directorLoading && (
              <div className={styles.streamingBox} aria-live="polite">
                <span className={styles.streamingLabel}>
                  Composing soundscape with Nimi Runtime…
                </span>
                {streamText && (
                  <pre className={styles.streamPreview}>{streamText}</pre>
                )}
              </div>
            )}

            {directorError && (
              <p className={styles.errorBox} role="alert">
                {directorError}
              </p>
            )}

            {result && !directorLoading && (
              <div className={styles.resultCard}>
                <div>
                  <h3 className={styles.resultTitle}>{result.title}</h3>
                  <p className={styles.resultAtmosphere}>{result.atmosphere}</p>
                </div>

                <div className={styles.tracksList}>
                  {result.tracks.map(track => (
                    <div className={styles.trackRow} key={track.id}>
                      <div className={styles.trackMeta}>
                        <strong>{track.label}</strong>
                        {track.reason && <span>{track.reason}</span>}
                      </div>
                      <div className={styles.volBar} aria-hidden="true">
                        <div
                          style={{
                            width: `${Math.round(track.volume * 100)}%`,
                          }}
                        />
                      </div>
                      <span className={styles.volNum}>
                        {Math.round(track.volume * 100)}%
                      </span>
                    </div>
                  ))}
                </div>

                {result.ritual && (
                  <div className={styles.ritualBox}>
                    <strong>
                      Suggested Focus Ritual · {result.ritual.focusMinutes}m
                      focus / {result.ritual.breakMinutes}m break
                    </strong>
                    <p>{result.ritual.intention}</p>
                  </div>
                )}

                <div className={styles.resultActions}>
                  <button
                    className={cn(styles.btn, styles.primary)}
                    type="button"
                    onClick={() => handleApplyMix(result)}
                  >
                    <FaPlay aria-hidden="true" />
                    Apply Mix
                  </button>
                  <button
                    className={styles.btn}
                    disabled={savingResult}
                    type="button"
                    onClick={() => handleSaveDirectedMix(result)}
                  >
                    {savingResult ? 'Saving…' : 'Save to Nimi PC'}
                  </button>
                  {result.customLayerPrompt && (
                    <button
                      className={styles.btn}
                      type="button"
                      onClick={() => {
                        setSfxPrompt(result.customLayerPrompt || '');
                        setTab('sfx');
                      }}
                    >
                      Synthesize Custom Layer →
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'sfx' && (
          <>
            <div className={styles.slotBar}>
              <div className={styles.slotCopy}>
                <strong>Custom Ambient Layer (Optional)</strong>
                <span>
                  Generates a bespoke loopable audio texture via Nimi Runtime
                </span>
              </div>
              <nimi-model-pill slot-id="sfx" />
            </div>

            <form className={styles.form} onSubmit={handleSfxSubmit}>
              <textarea
                aria-label="Describe a custom ambient texture"
                className={styles.textarea}
                disabled={sfxLoading}
                placeholder="Describe a subtle loopable ambient texture (e.g. soft vinyl crackle with distant rain on wooden eaves)..."
                value={sfxPrompt}
                onChange={e => setSfxPrompt(e.target.value)}
              />

              <div className={styles.chips}>
                {SFX_SUGGESTIONS.map(sample => (
                  <button
                    className={styles.chip}
                    disabled={sfxLoading}
                    key={sample}
                    type="button"
                    onClick={() => setSfxPrompt(sample)}
                  >
                    {sample}
                  </button>
                ))}
              </div>

              <div className={styles.controlsRow}>
                <div className={styles.durationGroup}>
                  <span>Loop length:</span>
                  {DURATION_CHOICES.map(sec => (
                    <button
                      className={cn(
                        styles.durationBtn,
                        sfxDuration === sec && styles.durationActive,
                      )}
                      disabled={sfxLoading}
                      key={sec}
                      type="button"
                      onClick={() => setSfxDuration(sec)}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>

                {sfxLoading ? (
                  <button
                    className={styles.btn}
                    type="button"
                    onClick={handleCancelSfx}
                  >
                    Cancel
                  </button>
                ) : (
                  <button
                    className={cn(styles.btn, styles.primary)}
                    disabled={!sfxPrompt.trim()}
                    type="submit"
                  >
                    <HiSparkles aria-hidden="true" />
                    Generate Loop Layer
                  </button>
                )}
              </div>
            </form>

            {sfxLoading && sfxProgress && (
              <div className={styles.streamingBox} aria-live="polite">
                <span className={styles.streamingLabel}>
                  Synthesizing ambient layer ({sfxProgress.status}
                  {sfxProgress.progressPercent > 0
                    ? ` · ${Math.round(sfxProgress.progressPercent)}%`
                    : ''}
                  )…
                </span>
                <div className={styles.progressTrack}>
                  <div
                    className={styles.progressFill}
                    style={{
                      width: `${Math.max(8, Math.min(100, sfxProgress.progressPercent))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {sfxError && (
              <p className={styles.errorBox} role="alert">
                {sfxError}
              </p>
            )}

            {customLayers.length > 0 && (
              <div className={styles.layerList}>
                {customLayers.map(layer => (
                  <div className={styles.layerItem} key={layer.id}>
                    <div>
                      <strong>{layer.title}</strong>
                      <span>
                        Looping alongside Moodist mixer ·{' '}
                        {Math.round(layer.volume * 100)}%
                      </span>
                    </div>
                    <button
                      aria-label={`Remove ${layer.title}`}
                      className={styles.btn}
                      type="button"
                      onClick={() => removeCustomLayer(layer.id)}
                    >
                      <FaRegTrashAlt aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'saved' && <NimiPcMixesSection onApplied={onClose} />}
      </div>
    </Modal>
  );
}
