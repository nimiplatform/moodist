import { HiSparkles } from 'react-icons/hi2/index';

import { Container } from '@/components/container';
import { Menu } from './menu';
import { ScrollToTop } from './scroll-to-top';
import { StarterMixes } from '@/components/starter-mixes/starter-mixes';
import { OPEN_AI_DIRECTOR } from '@/constants/events';
import { dispatch } from '@/lib/event';

import styles from './toolbar.module.css';

export function Toolbar() {
  return (
    <div className={styles.wrapper}>
      <Container className={styles.container} wide>
        <ScrollToTop />
        <div className={styles.actions}>
          <button
            className={styles.directorButton}
            type="button"
            onClick={() => dispatch(OPEN_AI_DIRECTOR)}
          >
            <HiSparkles aria-hidden="true" />
            AI Director
          </button>
          <StarterMixes />
          <Menu />
        </div>
      </Container>
    </div>
  );
}
