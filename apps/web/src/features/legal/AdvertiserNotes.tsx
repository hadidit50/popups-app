'use client';

import { Icon } from '@/components/Icon';
import { useI18n } from '@/lib/i18n-client';

/** "The business provided this information and is solely responsible for it." Shown near pop-up info. */
export function AdvertiserDisclaimer({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  return (
    <p className="t-meta t-secondary" style={{ display: 'flex', gap: 'var(--space-xs)', alignItems: 'flex-start', margin: compact ? 0 : undefined }}>
      <span style={{ flex: 'none', paddingTop: 2 }}>
        <Icon name="information-outline" size={18} />
      </span>
      <span>{t('common.advertiserDisclaimer')}</span>
    </p>
  );
}
