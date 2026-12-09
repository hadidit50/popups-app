'use client';

import { useId, useMemo, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { Icon } from './Icon';
import styles from './Form.module.css';

export interface CityItem {
  value: string;
  /** Shown name, in the visitor's language. */
  label: string;
  /** Other names it can be found by (Hebrew / English). */
  alt?: string[];
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[״"׳'`*]/g, '')
    .replace(/[\s\-–_.,()]+/g, ' ')
    .trim();

/** Best matches first: name starts with the text, then a word starts with it, then it appears anywhere. */
export function searchCities(items: CityItem[], query: string, limit = 8): CityItem[] {
  const q = norm(query);
  if (!q) return [];
  const scored: { item: CityItem; score: number }[] = [];
  for (const item of items) {
    let best = 0;
    for (const name of [item.label, ...(item.alt ?? [])]) {
      const n = norm(name);
      const score = n === q ? 4 : n.startsWith(q) ? 3 : n.split(' ').some((w) => w.startsWith(q)) ? 2 : n.includes(q) ? 1 : 0;
      best = Math.max(best, score);
    }
    if (best) scored.push({ item, score: best });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.item.label.length - b.item.label.length || a.item.label.localeCompare(b.item.label))
    .slice(0, limit)
    .map((s) => s.item);
}

interface CityPickerProps {
  label: string;
  items: CityItem[];
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  hint?: string;
  optional?: boolean;
}

/** Type a few letters, tap the town. Works for 1,000+ places where a dropdown doesn't. */
export function CityPicker({ label, items, value, onChange, error, hint, optional }: CityPickerProps) {
  const { t } = useI18n();
  const id = useId();
  const selected = items.find((i) => i.value === value) ?? null;
  const [query, setQuery] = useState('');
  // true after tapping "change"; with nothing chosen the search box is shown anyway.
  const [editing, setEditing] = useState(false);
  const results = useMemo(() => searchCities(items, query), [items, query]);
  const showEditor = editing || !selected;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label} {optional ? <span className={styles.optional}>{t('form.optional')}</span> : null}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {showEditor ? (
        <>
          <input
            id={id}
            type="search"
            autoComplete="off"
            className={[styles.input, error && styles.invalid].filter(Boolean).join(' ')}
            placeholder={t('form.citySearchPlaceholder')}
            value={query}
            aria-invalid={!!error || undefined}
            aria-describedby={[hint && `${id}-hint`, error && `${id}-error`, `${id}-count`].filter(Boolean).join(' ')}
            onChange={(e) => setQuery(e.target.value)}
          />
          <p id={`${id}-count`} className="visually-hidden" aria-live="polite">
            {query.trim() ? t('form.cityResults', { count: results.length }) : ''}
          </p>
          {query.trim() ? (
            results.length ? (
              <ul className={styles.cityResults}>
                {results.map((item) => (
                  <li key={item.value}>
                    <button
                      type="button"
                      className={styles.cityOption}
                      onClick={() => {
                        onChange(item.value);
                        setQuery('');
                        setEditing(false);
                      }}
                    >
                      <Icon name="map-marker-outline" size={20} />
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.hint}>{t('form.cityNoResults')}</p>
            )
          ) : null}
        </>
      ) : (
        <div className={styles.cityChosen}>
          <span id={id}>
            <Icon name="map-marker-outline" size={20} />
            {selected!.label}
          </span>
          <button type="button" className={styles.cityChange} onClick={() => setEditing(true)} aria-label={t('form.cityChange', { city: selected!.label })}>
            {t('location.change')}
          </button>
        </div>
      )}
      {error ? (
        <p id={`${id}-error`} className={styles.error} role="alert">
          <Icon name="alert-circle-outline" size={18} />
          {error}
        </p>
      ) : null}
    </div>
  );
}
