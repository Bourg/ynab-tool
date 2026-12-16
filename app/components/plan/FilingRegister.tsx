import { useId, useState } from 'react';

import { ANY_ACCOUNT, filingFromKey, filingKey, UNFILED } from './filing';
import type { Filing } from './filing';
import styles from './FilingRegister.module.css';

import type { Account, Category, Plan } from '~/generated/prisma/client';
import { useCurrency } from '~/hooks/useCurrency';

interface FilingRegisterProps {
  plan: Plan;
  /** Accounts that can hold category money */
  accounts: Account[];
  /** Active categories, in YNAB order */
  categories: Category[];
  pending: boolean;
  onFile: (categoryId: string, filing: Filing) => void;
}

/** Every active category and where it's filed, editable in place. */
export default function FilingRegister({
  plan,
  accounts,
  categories,
  pending,
  onFile,
}: FilingRegisterProps) {
  const currency = useCurrency(plan.isoCurrencyCode);
  const [unfiledOnly, setUnfiledOnly] = useState(false);
  const titleId = useId();

  const shown = unfiledOnly
    ? categories.filter((c) => filingKey(c) === UNFILED)
    : categories;

  return (
    <section className={styles.register} aria-labelledby={titleId}>
      <div className={styles.heading}>
        <h2 id={titleId}>All categories</h2>
        <label className={styles.filter}>
          <input
            type="checkbox"
            checked={unfiledOnly}
            onChange={(e) => setUnfiledOnly(e.target.checked)}
          />
          Show unfiled only
        </label>
      </div>

      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Category</th>
            <th scope="col" className={styles.balance}>
              Balance
            </th>
            <th scope="col">Filed in</th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((category) => {
            const key = filingKey(category);
            return (
              <tr key={category.id}>
                <th scope="row" className={styles.name}>
                  {category.name}
                </th>
                <td className={styles.balance}>{currency(category.balance)}</td>
                <td className={styles.filedIn}>
                  <select
                    aria-label={`Filed in for ${category.name}`}
                    value={key}
                    disabled={pending}
                    onChange={(e) =>
                      onFile(category.id, filingFromKey(e.target.value))
                    }
                  >
                    <option value={UNFILED}>Unfiled</option>
                    {accounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                    <option value={ANY_ACCOUNT}>Any account</option>
                  </select>
                </td>
                <td className={styles.actions}>
                  {key !== UNFILED && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={pending}
                      onClick={() => onFile(category.id, 'unfiled')}
                    >
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
          {shown.length === 0 && (
            <tr>
              <td colSpan={4} className={styles.empty}>
                Every category is filed.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
