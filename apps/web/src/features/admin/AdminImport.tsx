'use client';

import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CATEGORY_SLUGS, IMPORT_COLUMNS, LAUNCH_CITIES, looksLikeMapPoint, parseImport, toCsvLine, type CategorySlug, type ImportDraft, type ImportLabels } from '@whats-poppin/shared';
import { Button, ButtonLink } from '@/components/Button';
import { Alert, FormCard, TextArea } from '@/components/Form';
import { LANGS, getTranslator } from '@/lib/i18n';
import { useI18n } from '@/lib/i18n-client';
import { cityLabel, emptyPopupForm, loadCities, localityCenter, savePopupForm, uploadPopupImage, type City, type PopupImageValue } from '@/lib/popup-editor';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import styles from './Admin.module.css';

/**
 * Bulk import: paste a table from Google Sheets / Excel (or upload a CSV), check every row
 * (names, dates, hours, address on the map, duplicates), add photos, then save them all at once.
 */

type Geo = { state: 'finding' } | { state: 'found'; lat: number; lng: number; label: string } | { state: 'notFound' };

interface Row extends ImportDraft {
  geo: Geo | null;
  duplicate: boolean;
  include: boolean;
  images: PopupImageValue[];
  uploading: boolean;
}

/** Header, category, city and weekday names in all three languages, so any of them works in the sheet. */
function buildLabels(cities: City[]): ImportLabels {
  const all = LANGS.map((l) => getTranslator(l));
  const columns = Object.fromEntries(IMPORT_COLUMNS.map((c) => [c, all.map((i) => i.t(`import.columns.${c}`))])) as ImportLabels['columns'];
  const categories = Object.fromEntries(CATEGORY_SLUGS.map((s) => [s, all.map((i) => i.t(`categories.${s}`))]));
  const cityNames: Record<string, string> = {};
  for (const c of cities) {
    cityNames[c.name_he] = c.slug;
    if (c.name_en) cityNames[c.name_en] = c.slug;
    for (const i of all) cityNames[i.city(c.slug, c.name_he)] = c.slug;
  }
  return { columns, categories, cities: cityNames, weekdays: all.map((i) => i.tList('weekdays')) };
}

const ddmmyyyy = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function AdminImport() {
  const i18n = useI18n();
  const { t, tList, lang, city: cityName } = i18n;
  const qc = useQueryClient();
  const citiesQuery = useQuery({ queryKey: ['cities'], queryFn: loadCities });
  const cities = useMemo(() => citiesQuery.data ?? [], [citiesQuery.data]);
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ saved: number; failed: string[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const run = useRef(0);

  const patch = (line: number, change: Partial<Row>) => setRows((prev) => prev?.map((r) => (r.line === line ? { ...r, ...change } : r)) ?? prev);

  const downloadTemplate = () => {
    const start = new Date(Date.now() + 7 * 86_400_000);
    const end = new Date(Date.now() + 14 * 86_400_000);
    const header = IMPORT_COLUMNS.map((c) => t(`import.columns.${c}`));
    const example: Record<string, string> = {
      title: t('import.example.title'),
      short_description: t('import.example.short'),
      description: '',
      category: t('categories.markets'),
      city: cityName('tel-aviv', LAUNCH_CITIES[0]?.slug ?? ''),
      address: t('import.example.address'),
      start_date: ddmmyyyy(start),
      end_date: ddmmyyyy(end),
      days: t('import.example.days'),
      opens: '10:00',
      closes: '22:00',
      instagram: t('import.example.instagram'),
      website: '',
      image: '',
    };
    const csv = '﻿' + [toCsvLine(header), toCsvLine(IMPORT_COLUMNS.map((c) => example[c] ?? ''))].join('\r\n') + '\r\n';
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'whats-poppin-import.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const check = async (input = text) => {
    setResult(null);
    setNotice(null);
    const { drafts, missingColumns } = parseImport(input, buildLabels(cities));
    if (missingColumns.length && drafts.length) {
      setRows(null);
      setNotice(t('import.missingColumns', { columns: missingColumns.map((c) => t(`import.columns.${c}`)).join(', ') }));
      return;
    }
    if (!drafts.length) {
      setRows(null);
      setNotice(t('import.empty'));
      return;
    }
    const id = ++run.current;

    // Duplicates: same name already on the site.
    let existing = new Set<string>();
    const titles = [...new Set(drafts.map((d) => d.title).filter(Boolean))];
    const supabase = getSupabaseBrowserClient();
    if (titles.length && supabase) {
      const { data } = await supabase.from('popups').select('title').in('title', titles);
      existing = new Set((data ?? []).map((r) => (r.title as string).trim()));
    }
    const initial: Row[] = drafts.map((d) => {
      const duplicate = existing.has(d.title);
      return { ...d, duplicate, include: !duplicate, geo: null, images: d.image ? [{ url: d.image, storage_path: null }] : [], uploading: false };
    });
    setRows(initial);

    // Find every address on the map, one at a time (the free map service allows ~1 request a second).
    for (const d of initial) {
      if (run.current !== id) return;
      if (!d.city) continue;
      const city = cities.find((c) => c.slug === d.city);
      // No address (kibbutz, moshav): the town's center, no lookup needed.
      if (!d.address) {
        const center = await localityCenter(d.city);
        const town = city ? cityLabel(i18n, city) : d.city;
        if (run.current === id) patch(d.line, { geo: center ? { state: 'found', ...center, label: t('import.atTownCenter', { city: town }) } : { state: 'notFound' } });
        continue;
      }
      patch(d.line, { geo: { state: 'finding' } });
      const started = Date.now();
      try {
        // A map link / coordinates is looked up as is; a street address together with the town.
        const q = looksLikeMapPoint(d.address) ? d.address : [d.address, city?.name_he].filter(Boolean).join(', ');
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&country=${city?.country_code ?? 'IL'}`);
        if (!res.ok) throw new Error();
        const hit = (await res.json()) as { lat: number; lng: number; label: string; point?: boolean };
        if (run.current === id) patch(d.line, { geo: { state: 'found', lat: hit.lat, lng: hit.lng, label: hit.point ? t('form.pointFromMap') : hit.label } });
      } catch {
        if (run.current === id) patch(d.line, { geo: { state: 'notFound' } });
      }
      await wait(Math.max(0, 1100 - (Date.now() - started)));
    }
  };

  const onFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const content = await file.text();
    setText(content);
    void check(content);
  };

  const addPhotos = async (row: Row, files: FileList | null) => {
    if (!files?.length) return;
    patch(row.line, { uploading: true });
    const added: PopupImageValue[] = [];
    for (const file of Array.from(files).slice(0, 6)) {
      try {
        added.push(await uploadPopupImage(file));
      } catch {
        /* skip a file that failed; the others still count */
      }
    }
    setRows((prev) => prev?.map((r) => (r.line === row.line ? { ...r, uploading: false, images: [...r.images, ...added].slice(0, 6) } : r)) ?? prev);
  };

  const ready = (r: Row) => r.problems.length === 0 && r.geo?.state === 'found';
  const toImport = rows?.filter((r) => r.include && ready(r)) ?? [];
  const problemCount = rows?.filter((r) => !ready(r) && r.geo?.state !== 'finding' && !(r.problems.length === 0 && r.geo === null)).length ?? 0;
  const stillFinding = rows?.some((r) => r.geo?.state === 'finding' || (r.problems.length === 0 && r.geo === null)) ?? false;

  const importAll = async () => {
    const list = toImport;
    const failed: string[] = [];
    let saved = 0;
    setProgress({ done: 0, total: list.length });
    for (const [i, r] of list.entries()) {
      const geo = r.geo as Extract<Geo, { state: 'found' }>;
      const v = {
        ...emptyPopupForm(),
        title: r.title,
        short_description: r.short_description,
        description: r.description,
        category: r.category as CategorySlug,
        city_slug: r.city!,
        address: r.address,
        lat: geo.lat,
        lng: geo.lng,
        geocoded_label: geo.label,
        start_date: r.start_date!,
        end_date: r.end_date!,
        all_day: r.hours === null,
        hours: r.hours ? [r.hours] : emptyPopupForm().hours,
        instagram_url: r.instagram,
        website_url: r.website,
        images: r.images,
        status: 'approved' as const,
      };
      try {
        await savePopupForm(v, { cities, asAdmin: true });
        saved++;
      } catch (e) {
        failed.push(t('import.failedRow', { line: r.line, message: (e as Error).message }));
      }
      setProgress({ done: i + 1, total: list.length });
    }
    setProgress(null);
    setResult({ saved, failed });
    setRows(null);
    setText('');
    void qc.invalidateQueries({ queryKey: ['admin'] });
  };

  const daysText = (days: number[]) => {
    const names = tList('weekdays');
    return days.length === 7 ? t('import.everyDay') : days.map((d) => names[d]).join(', ');
  };
  const categoryList = CATEGORY_SLUGS.map((s) => t(`categories.${s}`)).join(', ');
  const fmtDate = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-IL-u-nu-latn' : `${lang}-IL`, { day: 'numeric', month: 'numeric', year: 'numeric' }) : '');

  if (result) {
    return (
      <div className={styles.stack}>
        {result.saved ? <Alert tone="ok">{t('import.done', { count: result.saved })}</Alert> : null}
        {result.failed.map((f) => (
          <Alert key={f} tone="error">
            {f}
          </Alert>
        ))}
        <div className={styles.actions}>
          <ButtonLink href="/admin?tab=popups" icon="format-list-bulleted">
            {t('import.toList')}
          </ButtonLink>
          <Button variant="secondary" icon="plus" onClick={() => setResult(null)}>
            {t('import.again')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.stack}>
      <p className="t-body t-secondary">{t('import.intro')}</p>

      <FormCard title={t('import.step1')}>
        <p className="t-body">{t('import.step1Body')}</p>
        <p className="t-meta t-secondary">{t('import.formatHelp')}</p>
        <Button variant="secondary" icon="export-variant" onClick={downloadTemplate}>
          {t('import.download')}
        </Button>
      </FormCard>

      <FormCard title={t('import.step2')}>
        <p className="t-body">{t('import.step2Body')}</p>
        <TextArea label={t('import.pasteLabel')} dir="auto" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
        <div className={styles.actions}>
          <Button icon="check-bold" onClick={() => void check()} disabled={!text.trim() || citiesQuery.isPending} loading={citiesQuery.isPending}>
            {t('import.check')}
          </Button>
          <Button variant="secondary" icon="plus-box-outline" onClick={() => fileInput.current?.click()}>
            {t('import.uploadCsv')}
          </Button>
          <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={(e) => void onFile(e.target.files)} />
        </div>
        {notice ? <Alert tone="error">{notice}</Alert> : null}
      </FormCard>

      {rows ? (
        <FormCard title={t('import.step3')}>
          <p className="t-body-strong" role="status">
            {t('import.summary', { ready: rows.filter(ready).length, problems: problemCount })}
          </p>
          {problemCount ? <p className="t-meta t-secondary">{t('import.fixHint')}</p> : null}
          <ul className={styles.list}>
            {rows.map((r) => {
              const ok = ready(r);
              return (
                <li key={r.line} className={styles.item}>
                  <div className={styles.itemHead}>
                    <strong>{r.title || '—'}</strong>
                    <span className="t-meta t-secondary">{t('import.line', { line: r.line })}</span>
                  </div>
                  <p className="t-meta">
                    {[r.category ? t(`categories.${r.category}`) : null, r.city ? cityName(r.city, r.city) : null, r.start_date && r.end_date ? `${fmtDate(r.start_date)} – ${fmtDate(r.end_date)}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {r.hours && !r.problems.includes('days') && !r.problems.includes('hours') ? (
                    <p className="t-meta" dir="auto">
                      {daysText(r.hours.days)} · <bdi dir="ltr">{`${r.hours.opens}–${r.hours.closes}`}</bdi>
                    </p>
                  ) : r.hours === null ? (
                    <p className="t-meta">{t('import.allDay')}</p>
                  ) : null}
                  {r.problems.map((p) => (
                    <Alert key={p} tone="error">
                      {t(`import.problems.${p}`, { list: categoryList })}
                    </Alert>
                  ))}
                  {r.geo?.state === 'finding' ? <p className="t-meta t-secondary">{t('import.findingAddress')}</p> : null}
                  {r.geo?.state === 'found' ? <p className="t-meta t-secondary">{t('import.addressFound', { place: r.geo.label })}</p> : null}
                  {r.geo?.state === 'notFound' ? <Alert tone="error">{t('import.addressNotFound')}</Alert> : null}
                  {r.duplicate ? <Alert tone="info">{t('import.duplicate')}</Alert> : null}
                  {ok ? (
                    <div className={styles.actions}>
                      <label className={styles.check}>
                        <input type="checkbox" checked={r.include} onChange={(e) => patch(r.line, { include: e.target.checked })} />
                        {t('import.include')}
                      </label>
                      <RowPhotos row={r} onAdd={(files) => void addPhotos(r, files)} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {progress ? (
            <p className="t-body-strong" role="status">
              {t('import.importing', progress)}
            </p>
          ) : null}
          <Button icon="check-bold" fullWidth onClick={() => void importAll()} disabled={!toImport.length || stillFinding} loading={!!progress}>
            {t('import.importButton', { count: toImport.length })}
          </Button>
        </FormCard>
      ) : null}
    </div>
  );
}

function RowPhotos({ row, onAdd }: { row: Row; onAdd: (files: FileList | null) => void }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant="secondary" size="medium" icon="image-plus" loading={row.uploading} onClick={() => input.current?.click()}>
        {row.images.length ? t('import.photos', { count: row.images.length }) : t('import.addPhotos')}
      </Button>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => onAdd(e.target.files)} />
    </>
  );
}
