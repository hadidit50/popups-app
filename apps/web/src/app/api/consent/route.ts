import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { CURRENT_LEGAL_VERSIONS } from '@whats-poppin/shared/src/legal/versions';
import { DEFAULT_LANG, getTranslator } from '@/lib/i18n';

// Advertiser agreement consents (clickwrap).
//   POST: records that an advertiser ticked "I have read and agree" — business details, time, the
//         document versions and the IP — and emails them a link to the exact version they approved.
//   GET:  whether the signed-in advertiser still has to approve the current version.
// Rows are written here, with the service role key, so the browser can't fake the IP or the time.
// Needs SUPABASE_SERVICE_ROLE_KEY; the email needs RESEND_API_KEY (skipped without it).

type Context = 'signup' | 'reaccept' | 'promote';
const CONTEXTS: Context[] = ['signup', 'reaccept', 'promote'];

function admin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url?.startsWith('http') || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** The signed-in (non-anonymous) person behind the request's bearer token, if any. */
async function userFrom(request: Request, db: SupabaseClient): Promise<User | null> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  return data.user && !data.user.is_anonymous ? data.user : null;
}

function clientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return (forwarded || request.headers.get('x-real-ip') || '').slice(0, 64) || null;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function POST(request: Request) {
  const db = admin();
  if (!db) return Response.json({ error: 'not_configured' }, { status: 503 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'bad_request' }, { status: 400 });
  }
  const context = body.context as Context;
  const businessName = text(body.businessName, 200);
  if (!CONTEXTS.includes(context) || !businessName) return Response.json({ error: 'bad_request' }, { status: 400 });

  const user = await userFrom(request, db);
  if (context !== 'promote' && !user) return Response.json({ error: 'unauthorized' }, { status: 401 });

  // Only link a business the person actually owns.
  let organizerId: string | null = null;
  const requested = text(body.organizerId, 64);
  if (user && requested) {
    const { data } = await db.from('organizers').select('id').eq('id', requested).eq('owner_id', user.id).maybeSingle();
    organizerId = (data?.id as string | undefined) ?? null;
  }

  const version = CURRENT_LEGAL_VERSIONS.advertisers;
  const termsVersion = CURRENT_LEGAL_VERSIONS.terms;
  // One confirmation email per person per agreement version.
  let alreadyEmailed = false;
  if (user) {
    const { count } = await db
      .from('advertiser_consents')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('agreement_version', version);
    alreadyEmailed = (count ?? 0) > 0;
  }

  const acceptedAt = new Date();
  const { error } = await db.from('advertiser_consents').insert({
    user_id: user?.id ?? null,
    organizer_id: organizerId,
    business_name: businessName,
    email: user?.email ?? null,
    phone: text(body.phone, 40) || null,
    agreement_version: version,
    terms_version: termsVersion,
    context,
    ip: clientIp(request),
    user_agent: request.headers.get('user-agent')?.slice(0, 300) ?? null,
    accepted_at: acceptedAt.toISOString(),
  });
  if (error) return Response.json({ error: 'save_failed' }, { status: 500 });

  let emailed = false;
  if (user?.email && !alreadyEmailed) {
    emailed = await sendConfirmation(request, { to: user.email, businessName, version, termsVersion, acceptedAt });
  }
  return Response.json({ ok: true, version, emailed });
}

export async function GET(request: Request) {
  const version = CURRENT_LEGAL_VERSIONS.advertisers;
  const db = admin();
  // Without the server key (or before the table exists) nobody gets locked out of the advertiser area.
  if (!db) return Response.json({ required: false, version, unavailable: true });
  const user = await userFrom(request, db);
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const { count, error } = await db
    .from('advertiser_consents')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .eq('agreement_version', version);
  if (error) return Response.json({ required: false, version, unavailable: true });
  return Response.json({ required: (count ?? 0) === 0, version });
}

/** A copy of the approved version, by email. Hebrew: the binding text. */
async function sendConfirmation(
  request: Request,
  m: { to: string; businessName: string; version: number; termsVersion: number; acceptedAt: Date },
): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  const { t } = getTranslator(DEFAULT_LANG);
  const site = (process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin).replace(/\/$/, '');
  const agreementUrl = `${site}/legal/advertisers/${m.version}`;
  const termsUrl = `${site}/legal/terms/${m.termsVersion}`;
  const tz = 'Asia/Jerusalem';
  const date = m.acceptedAt.toLocaleDateString('he-IL', { timeZone: tz });
  const time = m.acceptedAt.toLocaleTimeString('he-IL', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const bodyLine = t('consentEmail.body', { version: m.version, termsVersion: m.termsVersion, date, time });
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#17181b">
<p>${esc(t('consentEmail.hello', { business: m.businessName }))}</p>
<p>${esc(bodyLine)}</p>
<p><a href="${agreementUrl}">${esc(t('consentEmail.linkAgreement'))}</a><br><a href="${termsUrl}">${esc(t('consentEmail.linkTerms'))}</a></p>
<p style="color:#55585f">${esc(t('consentEmail.keep'))}</p>
<p>${esc(t('consentEmail.signature'))}</p>
</div>`;
  const textBody = [
    t('consentEmail.hello', { business: m.businessName }),
    bodyLine,
    `${t('consentEmail.linkAgreement')}: ${agreementUrl}`,
    `${t('consentEmail.linkTerms')}: ${termsUrl}`,
    t('consentEmail.keep'),
    t('consentEmail.signature'),
  ].join('\n\n');
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'WHATS POPPIN <hello@whatspoppin.co.il>',
        to: [m.to],
        reply_to: process.env.NEXT_PUBLIC_CONTACT_EMAIL || undefined,
        subject: t('consentEmail.subject', { version: m.version }),
        html,
        text: textBody,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
