'use client';

import { useId } from 'react';
import { useI18n } from '@/lib/i18n-client';
import styles from './AgreementCheckbox.module.css';

/**
 * "I have read and agree to the advertiser agreement and the terms of use". Never ticked in advance;
 * the links open in a new tab so nothing typed in the form is lost.
 */
export function AgreementCheckbox({ checked, onChange, error }: { checked: boolean; onChange: (v: boolean) => void; error?: string | null }) {
  const { t, href } = useI18n();
  const id = useId();
  return (
    <div className={styles.wrap}>
      <label htmlFor={id} className={styles.row}>
        <input
          id={id}
          type="checkbox"
          className={styles.box}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        <span className="t-body">
          {t('consent.before')}
          <a href={href('/advertisers')} target="_blank" rel="noopener" className={styles.link}>
            {t('consent.agreement')}
          </a>
          {t('consent.between')}
          <a href={href('/terms')} target="_blank" rel="noopener" className={styles.link}>
            {t('consent.terms')}
          </a>
        </span>
      </label>
      {error ? (
        <p id={`${id}-error`} className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
