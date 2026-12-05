'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuth } from './auth';
import { getSupabaseBrowserClient } from './supabase/client';

// Browser side of the advertiser-agreement consent (see app/api/consent/route.ts).

async function authHeader(): Promise<Record<string, string>> {
  const { data } = (await getSupabaseBrowserClient()?.auth.getSession()) ?? { data: { session: null } };
  const session = data.session;
  return session && !session.user.is_anonymous ? { Authorization: `Bearer ${session.access_token}` } : {};
}

/** Records a ticked "I agree" box. Resolves to false if it couldn't be saved. */
export async function recordConsent(input: {
  context: 'signup' | 'reaccept' | 'promote';
  businessName: string;
  phone?: string;
  organizerId?: string;
}): Promise<boolean> {
  try {
    const res = await fetch('/api/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify(input),
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Whether the signed-in advertiser still has to approve the current agreement version. */
export function useConsentStatus(enabled: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['consent-status', user?.id],
    enabled: enabled && !!user,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<{ required: boolean; version: number }> => {
      const res = await fetch('/api/consent', { headers: await authHeader() });
      if (!res.ok) return { required: false, version: 0 };
      return res.json();
    },
  });
}
