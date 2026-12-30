import styles from './AppHeader.module.css';
import LogoutButton from './LogoutButton';
import Wordmark from './Wordmark';

/** Header for logged-in pages: the wordmark, who's logged in, and logging out. */
export default function AppHeader({ username }: { username: string }) {
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Wordmark />
        <span className={styles.user}>{username}</span>
        <LogoutButton />
      </div>
    </header>
  );
}
