import type { ReactNode } from 'react';

import styles from './Notice.module.css';

/**
 * A page-level message (not found, an error): a heading, what happened, and
 * what to do next. Renders inside whatever layout the failing route has.
 */
export default function Notice({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <main className={styles.notice}>
      <h1>{title}</h1>
      {children}
      <div className={styles.actions}>{actions}</div>
    </main>
  );
}
