import { Link } from '@tanstack/react-router';

import styles from './Wordmark.module.css';

/** The app's name set in Archivo Expanded, linking home. */
export default function Wordmark() {
  return (
    <Link to="/" className={styles.wordmark}>
      YNAB Tool
    </Link>
  );
}
