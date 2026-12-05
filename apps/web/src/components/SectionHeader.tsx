'use client';

import { Link } from '@/components/Link';
import { useI18n } from '@/lib/i18n-client';
import { Icon, type IconName } from './Icon';

interface SectionHeaderProps {
  title: string;
  /** Shows a "הכל ›" link when provided. */
  seeAllHref?: string;
  id?: string;
  /** A small colored icon before the title, to tell sections apart at a glance. */
  icon?: IconName;
}

export function SectionHeader({ title, seeAllHref, id, icon }: SectionHeaderProps) {
  const { t, forward } = useI18n();
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-sm)' }}>
      <h2 className="t-title" id={id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
        {icon ? (
          <span aria-hidden="true" style={{ display: 'inline-grid', placeItems: 'center', width: 36, height: 36, flex: 'none', borderRadius: 'var(--radius-md)', background: 'var(--color-primary-soft)', color: 'var(--color-primary)' }}>
            <Icon name={icon} size={22} />
          </span>
        ) : null}
        {title}
      </h2>
      {seeAllHref ? (
        <Link
          href={seeAllHref}
          aria-label={`${t('common.seeAll')}: ${title}`}
          className="t-body-strong"
          style={{ display: 'inline-flex', alignItems: 'center', minHeight: 'var(--touch)', color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}
        >
          {t('common.seeAll')}
          <Icon name={forward} size={20} />
        </Link>
      ) : null}
    </div>
  );
}
