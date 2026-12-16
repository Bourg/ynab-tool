import type { ReactNode } from 'react';

import styles from './NarrowPage.module.css';
import Wordmark from './Wordmark';

/** Layout for single-purpose pages: the wordmark above one narrow column. */
export default function NarrowPage({ children }: { children: ReactNode }) {
  return (
    <main className={styles.page}>
      <Wordmark />
      <div className={styles.content}>{children}</div>
    </main>
  );
}
