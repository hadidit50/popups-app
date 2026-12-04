'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { AgreementCheckbox } from '@/components/AgreementCheckbox';
import { Button } from '@/components/Button';
import { FormCard } from '@/components/Form';
import { PopupCardSkeleton } from '@/components/Skeleton';
import { recordConsent, useConsentStatus } from '@/lib/consent';
import { useI18n } from '@/lib/i18n-client';
import type { Organizer } from './useOrganizer';

/**
 * Before an advertiser publishes anything, they must have approved the current version of the
 * advertiser agreement. Advertisers who joined before it existed, or before it changed, approve here.
 */
export function ConsentGate({ organizer, children }: { organizer: Organizer; children: ReactNode }) {
  const { t } = useI18n();
  const status = useConsentStatus(true);
  const qc = useQueryClient();
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status.isPending) return <PopupCardSkeleton variant="row" />;
  if (!status.data?.required) return <>{children}</>;

  const approve = async () => {
    if (!checked) {
      setError(t('consent.required'));
      return;
    }
    setBusy(true);
    const ok = await recordConsent({ context: 'reaccept', businessName: organizer.name, organizerId: organizer.id });
    setBusy(false);
    if (!ok) {
      setError(t('consent.saveFailed'));
      return;
    }
    await qc.invalidateQueries({ queryKey: ['consent-status'] });
  };

  return (
    <FormCard title={t('consent.reacceptTitle')}>
      <p className="t-body">{t('consent.reacceptBody', { version: status.data.version })}</p>
      <AgreementCheckbox
        checked={checked}
        onChange={(v) => {
          setChecked(v);
          if (v) setError(null);
        }}
        error={error}
      />
      <p className="t-meta t-secondary">{t('consent.emailNote')}</p>
      <Button fullWidth loading={busy} icon="check" onClick={() => void approve()}>
        {t('consent.reacceptCta')}
      </Button>
    </FormCard>
  );
}
