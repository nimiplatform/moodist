import { useState, type FormEvent } from 'react';
import { FaPlay, FaRegTrashAlt } from 'react-icons/fa/index';

import { useSoundStore } from '@/stores/sound';
import { useSnackbar } from '@/contexts/snackbar';
import { getMoodistSoundById } from '@/nimi/catalog';
import {
  nimiSoundscapeStorage,
  type NimiSavedSoundscape,
} from '@/nimi/pc-storage';
import { formatNimiBlockedReason } from '@/nimi/runtime';
import { useNimiSoundscapes } from '@/nimi/use-nimi-soundscapes';
import { cn } from '@/helpers/styles';

import styles from './NimiPcMixesSection.module.css';

interface NimiPcMixesSectionProps {
  compact?: boolean;
  onApplied?: () => void;
}

function summarizeMixTracks(sounds: Readonly<Record<string, number>>): string {
  const entries = Object.entries(sounds);
  if (entries.length === 0) return 'Empty mix';
  const labels = entries.slice(0, 3).map(([id, vol]) => {
    const desc = getMoodistSoundById(id);
    return `${desc?.label ?? id} ${Math.round(vol * 100)}%`;
  });
  if (entries.length > 3) {
    labels.push(`+${entries.length - 3} more`);
  }
  return labels.join(' · ');
}

export function NimiPcMixesSection({
  compact = false,
  onApplied,
}: NimiPcMixesSectionProps) {
  const [label, setLabel] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const storageState = useNimiSoundscapes();
  const sounds = useSoundStore(state => state.sounds);
  const noSelected = useSoundStore(state => state.noSelected());
  const override = useSoundStore(state => state.override);
  const play = useSoundStore(state => state.play);
  const showSnackbar = useSnackbar();

  const collectSelectedSounds = (): Record<string, number> => {
    const selected: Record<string, number> = {};
    for (const [id, item] of Object.entries(sounds)) {
      if (item.isSelected) {
        selected[id] = item.volume;
      }
    }
    return selected;
  };

  const handleSave = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (noSelected || busy) return;
    setActionError(null);
    setBusy(true);
    try {
      const result = await nimiSoundscapeStorage.saveSoundscape({
        label: label.trim() || 'Untitled mix',
        sounds: collectSelectedSounds(),
      });
      if (!result.ok) {
        if ('blocked' in result) {
          if (!result.blocked.prompted) {
            setActionError(
              formatNimiBlockedReason(result.blocked, 'Save to Nimi PC'),
            );
          }
          return;
        }
        setActionError(result.error.message);
        return;
      }
      setLabel('');
      showSnackbar('Saved to Nimi PC.');
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    if (busy) return;
    setActionError(null);
    setBusy(true);
    try {
      const result = await nimiSoundscapeStorage.refreshOnDemand();
      if (!result.ok) {
        if ('blocked' in result) {
          if (!result.blocked.prompted) {
            setActionError(
              formatNimiBlockedReason(
                result.blocked,
                'Nimi PC Saved Soundscapes',
              ),
            );
          }
          return;
        }
        setActionError(result.error.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: NimiSavedSoundscape) => {
    if (busy) return;
    setActionError(null);
    setBusy(true);
    try {
      const result = await nimiSoundscapeStorage.deleteSoundscape(item.id);
      if (!result.ok) {
        if ('blocked' in result) {
          if (!result.blocked.prompted) {
            setActionError(
              formatNimiBlockedReason(
                result.blocked,
                'Delete Nimi PC Soundscape',
              ),
            );
          }
          return;
        }
        setActionError(result.error.message);
        return;
      }
      showSnackbar('Removed from Nimi PC.');
    } finally {
      setBusy(false);
    }
  };

  const handleApply = (item: NimiSavedSoundscape) => {
    override({ ...item.sounds }, true);
    play();
    showSnackbar(`Playing "${item.label}".`);
    onApplied?.();
  };

  return (
    <div className={styles.section}>
      <div className={styles.headerRow}>
        <div>
          <h3 className={styles.title}>
            Nimi PC Soundscapes
            {storageState.soundscapes.length > 0
              ? ` (${storageState.soundscapes.length})`
              : ''}
          </h3>
        </div>

        <button
          className={styles.refreshBtn}
          disabled={busy || storageState.status === 'loading'}
          type="button"
          onClick={handleRefresh}
        >
          Refresh
        </button>
      </div>

      <form className={styles.form} onSubmit={handleSave}>
        <input
          disabled={noSelected || busy}
          maxLength={60}
          placeholder={
            noSelected
              ? 'Select sounds first to save a mix'
              : 'Name current mix for Nimi PC'
          }
          type="text"
          value={label}
          onChange={e => setLabel(e.target.value)}
        />
        <button
          className={cn(styles.btn, styles.primary)}
          disabled={noSelected || busy}
          type="submit"
        >
          {storageState.status === 'saving' ? 'Saving…' : 'Save to Nimi PC'}
        </button>
      </form>

      {(actionError || storageState.lastError) && (
        <p className={styles.error} role="alert">
          {actionError || storageState.lastError}
        </p>
      )}

      {storageState.connected && (
        <div className={styles.list}>
          {storageState.status === 'loading' &&
            storageState.soundscapes.length === 0 && (
              <p className={styles.empty}>
                Loading saved soundscapes from Nimi PC…
              </p>
            )}

          {storageState.status !== 'loading' &&
            storageState.soundscapes.length === 0 && (
              <p className={styles.empty}>
                No soundscapes saved on your Nimi PC yet. Name your current mix
                above to save it.
              </p>
            )}

          {storageState.soundscapes.map(item => (
            <div className={styles.card} key={item.id}>
              <div className={styles.cardInfo}>
                <strong>{item.label}</strong>
                <span>{summarizeMixTracks(item.sounds)}</span>
                {!compact && item.description && (
                  <span>{item.description}</span>
                )}
              </div>

              <div className={styles.cardActions}>
                <button
                  aria-label={`Delete ${item.label} from Nimi PC`}
                  className={styles.iconBtn}
                  disabled={busy}
                  type="button"
                  onClick={() => handleDelete(item)}
                >
                  <FaRegTrashAlt />
                </button>
                <button
                  aria-label={`Play ${item.label}`}
                  className={cn(styles.iconBtn, styles.playBtn)}
                  type="button"
                  onClick={() => handleApply(item)}
                >
                  <FaPlay />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
