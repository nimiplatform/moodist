import { GiSoundWaves } from 'react-icons/gi/index';
import { BsSoundwave } from 'react-icons/bs/index';

import type { Category } from '../types';

import { getAssetPath } from '@/helpers/path';

export const noise: Category = {
  icon: <BsSoundwave />,
  id: 'noise',
  sounds: [
    {
      icon: <GiSoundWaves />,
      id: 'white-noise',
      label: 'White Noise',
      src: getAssetPath('/sounds/noise/white-noise.mp3'),
    },
    {
      icon: <GiSoundWaves />,
      id: 'pink-noise',
      label: 'Pink Noise',
      src: getAssetPath('/sounds/noise/pink-noise.mp3'),
    },
    {
      icon: <GiSoundWaves />,
      id: 'brown-noise',
      label: 'Brown Noise',
      src: getAssetPath('/sounds/noise/brown-noise.mp3'),
    },
  ],
  title: 'Noise',
};
