import styles from './BalanceCheck.module.css';
import { ANY_ACCOUNT, slotTotals } from './filing';

import type { Account, Category, Plan } from '~/generated/prisma/client';
import { useCurrency } from '~/hooks/useCurrency';

interface BalanceCheckProps {
  plan: Plan;
  /** Accounts that can hold category money */
  accounts: Account[];
  /** Active categories, all filed */
  categories: Category[];
}

/**
 * What each account holds against what its filed categories need (its
 * minimum working balance), and the difference.
 */
export default function BalanceCheck({
  plan,
  accounts,
  categories,
}: BalanceCheckProps) {
  const currency = useCurrency(plan.isoCurrencyCode);
  const totals = slotTotals(categories);
  const anywhere = totals.get(ANY_ACCOUNT);

  return (
    <div className={styles.check}>
      <ul className={styles.accounts} aria-label="Balance check">
        {accounts.map((account) => {
          const needs = totals.get(account.id)?.total ?? 0n;
          const spare = account.balance - needs;
          return (
            <li key={account.id} className={styles.account}>
              <span className={styles.label}>{account.name}</span>
              <dl className={`${styles.figures} figures`}>
                <dt>Holds</dt>
                <dd>{currency(account.balance)}</dd>
                <dt>Needs</dt>
                <dd>{currency(needs)}</dd>
              </dl>
              <p className={spare < 0n ? styles.short : styles.spare}>
                {spare < 0n
                  ? `${currency(-spare)} short`
                  : `${currency(spare)} to spare`}
              </p>
            </li>
          );
        })}
      </ul>
      {anywhere != null && (
        <p className={styles.note}>
          {anywhere.count === 1
            ? `1 category (${currency(anywhere.total)}) can be held in any account, so it isn't counted above.`
            : `${anywhere.count} categories (${currency(anywhere.total)}) can be held in any account, so they aren't counted above.`}
        </p>
      )}
    </div>
  );
}
