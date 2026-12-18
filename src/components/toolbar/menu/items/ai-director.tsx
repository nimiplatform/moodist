import { HiSparkles } from 'react-icons/hi2/index';

import { Item } from '../item';

interface AiDirectorProps {
  open: () => void;
}

export function AiDirector({ open }: AiDirectorProps) {
  return (
    <Item
      icon={<HiSparkles />}
      label="AI Soundscape Director"
      shortcut="Shift + A"
      onClick={open}
    />
  );
}
