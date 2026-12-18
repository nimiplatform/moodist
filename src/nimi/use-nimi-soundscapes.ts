import { useEffect, useSyncExternalStore } from 'react';
import {
  nimiSoundscapeStorage,
  type NimiSoundscapesSnapshot,
} from './pc-storage';

export function useNimiSoundscapes(): NimiSoundscapesSnapshot {
  useEffect(() => {
    nimiSoundscapeStorage.start();
  }, []);

  return useSyncExternalStore(
    listener => nimiSoundscapeStorage.subscribe(listener),
    () => nimiSoundscapeStorage.getSnapshot(),
    () => nimiSoundscapeStorage.getSnapshot(),
  );
}
