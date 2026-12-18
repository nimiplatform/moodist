import { TbWaveSine } from 'react-icons/tb/index';
import { BsSoundwave } from 'react-icons/bs/index';

import type { Category } from '../types';

import { getAssetPath } from '@/helpers/path';

export const binaural: Category = {
  icon: <TbWaveSine />,
  id: 'binaural',
  sounds: [
    {
      icon: <BsSoundwave />,
      id: 'binaural-delta',
      label: 'Delta',
      src: getAssetPath('/sounds/binaural/binaural-delta.mp3'),
    },
    {
      icon: <BsSoundwave />,
      id: 'binaural-theta',
      label: 'Theta',
      src: getAssetPath('/sounds/binaural/binaural-theta.mp3'),
    },
    {
      icon: <BsSoundwave />,
      id: 'binaural-alpha',
      label: 'Alpha',
      src: getAssetPath('/sounds/binaural/binaural-alpha.mp3'),
    },
    {
      icon: <BsSoundwave />,
      id: 'binaural-beta',
      label: 'Beta',
      src: getAssetPath('/sounds/binaural/binaural-beta.mp3'),
    },
    {
      icon: <BsSoundwave />,
      id: 'binaural-gamma',
      label: 'Gamma',
      src: getAssetPath('/sounds/binaural/binaural-gamma.mp3'),
    },
  ],
  title: 'Binaural Beats',
};
