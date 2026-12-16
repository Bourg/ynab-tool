import { useId, useRef } from 'react';

import BalanceCheck from './BalanceCheck';
import { ANY_ACCOUNT, slotTotals } from './filing';
import type { Filing } from './filing';
import styles from './SortingDesk.module.css';

import type { Account, Category, Plan } from '~/generated/prisma/client';
import { useCurrency } from '~/hooks/useCurrency';

interface SortingDeskProps {
  plan: Plan;
  /** The next unfiled category, or null when everything is filed */
  next: Category | null;
  /** Accounts that can hold category money */
  accounts: Account[];
  /** Active (not hidden or internal) categories */
  categories: Category[];
  pending: boolean;
  onFile: (categoryId: string, filing: Filing) => Promise<void>;
}

/**
 * The plan's sorting desk: the next category as an envelope, filed with one
 * click into an account's slot. Once everything is filed, the slots show the
 * balance check instead.
 */
export default function SortingDesk({
  plan,
  next,
  accounts,
  categories,
  pending,
  onFile,
}: SortingDeskProps) {
  const currency = useCurrency(plan.isoCurrencyCode);
  const totals = slotTotals(categories);
  const filedCount = categories.length - (totals.get('unfiled')?.count ?? 0);
  const titleId = useId();
  const envelopeRef = useRef<HTMLDivElement>(null);

  // The app's one movement: the envelope drops into the slot it was filed
  // in. The new envelope (a new `key`) simply appears.
  const file = async (slot: HTMLElement, filing: Filing) => {
    if (next == null) return;
    const envelope = envelopeRef.current;
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    let animation: Animation | undefined;
    if (envelope && !reduceMotion) {
      const from = envelope.getBoundingClientRect();
      const to = slot.getBoundingClientRect();
      const dx = to.left + to.width / 2 - (from.left + from.width / 2);
      const dy = to.top + to.height / 2 - (from.top + from.height / 2);
      const style = getComputedStyle(envelope);
      animation = envelope.animate(
        [
          { transform: 'none', opacity: 1 },
          { transform: `translate(${dx}px, ${dy}px) scale(0.2)`, opacity: 0 },
        ],
        {
          duration:
            parseFloat(style.getPropertyValue('--file-duration')) || 260,
          easing: style.getPropertyValue('--file-easing') || 'ease-in',
          fill: 'forwards',
        },
      );
    }
    await onFile(next.id, filing);
    // On success the next envelope has replaced this one; on failure this
    // brings the envelope back.
    animation?.cancel();
  };

  return (
    <section className={styles.desk} aria-labelledby={titleId}>
      <div className={styles.status}>
        <h2 id={titleId}>
          {next == null ? 'Everything is filed' : 'Next to file'}
        </h2>
        <p className={styles.progress}>
          {filedCount} of {categories.length} filed
        </p>
      </div>

      {next == null ? (
        <BalanceCheck plan={plan} accounts={accounts} categories={categories} />
      ) : (
        <>
          {/* Stable live region, so each new envelope is announced */}
          <div role="status" className={styles.tray}>
            <div key={next.id} ref={envelopeRef} className={styles.envelope}>
              <p className={styles.address}>{next.name}</p>
              <p className={`${styles.amount} figures`}>
                {currency(next.balance)}
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-labelledby={`${titleId}-into`}
            className={styles.fileInto}
          >
            <h3 id={`${titleId}-into`} className={styles.fileIntoTitle}>
              File into
            </h3>
            <ul className={styles.slots}>
              {[...accounts, null].map((account) => {
                const key = account?.id ?? ANY_ACCOUNT;
                const name = account?.name ?? 'Any account';
                const slot = totals.get(key);
                const statsId = `${titleId}-${key}`;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      className={styles.slot}
                      aria-label={name}
                      aria-describedby={statsId}
                      disabled={pending}
                      onClick={(e) =>
                        void file(
                          e.currentTarget,
                          account ? { accountId: account.id } : 'anyAccount',
                        )
                      }
                    >
                      <span className={styles.label}>{name}</span>
                      <span id={statsId} className={styles.stats}>
                        <span>{slot?.count ?? 0} filed</span>
                        <span className="figures">
                          {currency(slot?.total ?? 0n)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
