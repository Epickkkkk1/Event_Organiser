'use client';

import { CalendarDays, Clock, Globe, Moon, Plus, Sun, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ColorPicker } from './ColorPicker';
import { DatePicker, DateTimePicker } from './DatePicker';
import { PRESET_COLORS } from '@/lib/colors';
import { validateEventDatesAndDuration } from '@/lib/consensus';
import { addDays, diffDays, formatDateSpan, formatMinutes, getTodayDateStr } from '@/lib/dates';
import { createTranslator } from '@/lib/i18n';
import {
  loadRecentEvents,
  loadStoredProfile,
  recordRecentEvent,
  saveEventCreds,
  saveStoredProfile,
} from '@/lib/localProfile';
import type { DurationMode, EventMode, Lang, RecentEvent, ThemeMode } from '@/lib/types';

export function CreateEventForm() {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>('en');
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [recentEvents, setRecentEvents] = useState<RecentEvent[]>([]);

  const today = getTodayDateStr();
  const [mode, setMode] = useState<EventMode>('timeSlot');
  const [title, setTitle] = useState('');
  const [hostName, setHostName] = useState('');
  const [hostColor, setHostColor] = useState<string>(PRESET_COLORS[0]);
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [searchStart, setSearchStart] = useState(() => addDays(today, 3));
  const [searchEnd, setSearchEnd] = useState(() => addDays(today, 9));
  const [dayStartMin, setDayStartMin] = useState(540);
  const [dayEndMin, setDayEndMin] = useState(1320);
  const [durationMode, setDurationMode] = useState<DurationMode>('fixed');
  const [durationValue, setDurationValue] = useState(4); // 2h in timeSlot, 3d in dateOnly
  const [deadline, setDeadline] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const t = createTranslator(lang);

  useEffect(() => {
    const profile = loadStoredProfile();
    if (profile.lang === 'zh' || profile.lang === 'en') {
      setLang(profile.lang);
      document.documentElement.lang = profile.lang === 'zh' ? 'zh-Hant' : 'en';
    }
    if (profile.theme === 'light' || profile.theme === 'dark') {
      setTheme(profile.theme);
      document.documentElement.classList.toggle('light', profile.theme === 'light');
    }
    if (profile.name) setHostName(profile.name);
    if (profile.color) setHostColor(profile.color);
    setRecentEvents(loadRecentEvents());
  }, []);

  const toggleLang = () => {
    const next: Lang = lang === 'en' ? 'zh' : 'en';
    setLang(next);
    document.documentElement.lang = next === 'zh' ? 'zh-Hant' : 'en';
    saveStoredProfile({ lang: next });
  };

  const toggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.classList.toggle('light', next === 'light');
    saveStoredProfile({ theme: next });
  };

  const handleModeChange = (nextMode: EventMode) => {
    setMode(nextMode);
    setErrorMsg('');
    if (nextMode === 'dateOnly') {
      setSearchEnd(addDays(searchStart, 20));
      setDurationValue(3);
    } else {
      setSearchEnd(addDays(searchStart, 6));
      setDurationValue(4);
    }
  };

  const maxDays = Math.max(1, diffDays(searchStart, searchEnd) + 1);
  const maxSlots = Math.max(1, Math.floor((dayEndMin - dayStartMin) / 30));

  const handleSearchStartChange = (val: string) => {
    setSearchStart(val);
    if (val && searchEnd < val) {
      setSearchEnd(val);
    }
    if (val && deadline && deadline.slice(0, 10) > val) {
      setDeadline(`${val}T23:59`);
    }
    if (mode === 'dateOnly' && val && searchEnd >= val) {
      const span = Math.max(1, diffDays(val, searchEnd) + 1);
      if (durationValue > span) setDurationValue(span);
    }
  };

  const handleSearchEndChange = (val: string) => {
    setSearchEnd(val);
    if (mode === 'dateOnly' && searchStart && val >= searchStart) {
      const span = Math.max(1, diffDays(searchStart, val) + 1);
      if (durationValue > span) setDurationValue(span);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const validation = validateEventDatesAndDuration({
      mode,
      searchStart,
      searchEnd,
      dayStartMin,
      dayEndMin,
      durationMode,
      durationValue,
      deadline: deadline || null,
    });

    if (!validation.ok) {
      if (validation.code === 'INVALID_DATE_RANGE') setErrorMsg(t('toastSearchEndInvalid'));
      else if (validation.code === 'DATE_SPAN_TOO_LONG')
        setErrorMsg(t('toastDateSpanTooLong', { max: validation.maxDays || 60 }));
      else if (validation.code === 'INVALID_DEADLINE') setErrorMsg(t('toastDeadlineInvalid'));
      else if (validation.code === 'INVALID_DAILY_WINDOW') setErrorMsg(t('toastDailyEndInvalid'));
      else if (validation.code === 'DURATION_EXCEEDS_RANGE')
        setErrorMsg(t('toastDurationExceedsRange', { max: validation.maxDays || maxDays }));
      else if (validation.code === 'SLOT_DURATION_EXCEEDS_RANGE') setErrorMsg(t('toastSlotDurationExceedsRange'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          hostName,
          hostColor,
          mode,
          searchStart,
          searchEnd,
          dayStartMin,
          dayEndMin,
          durationMode,
          durationValue,
          location,
          description,
          deadline: deadline || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || t('toastActionFailed'));
        setSubmitting(false);
        return;
      }

      saveStoredProfile({ name: hostName.trim(), color: hostColor, lang, theme });
      saveEventCreds(data.eventId, {
        hostToken: data.hostToken,
        participantId: data.participantId,
        participantToken: data.participantToken,
      });
      recordRecentEvent({
        id: data.eventId,
        title: title.trim(),
        mode,
        searchStart,
        searchEnd,
        status: 'polling',
        visitedAt: Date.now(),
      });

      router.push(`/e/${data.eventId}`);
    } catch {
      setErrorMsg(t('toastActionFailed'));
      setSubmitting(false);
    }
  };

  const clearRecent = (id: string) => {
    const next = recentEvents.filter((r) => r.id !== id);
    setRecentEvents(next);
    try {
      window.localStorage.setItem('syncslot_recent_events_v1', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const timeOptions = (start: number, end: number) => {
    const out: number[] = [];
    for (let m = start; m <= end; m += 30) out.push(m);
    return out;
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 sm:py-10 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] flex items-center justify-center font-bold text-sm">
              S
            </span>
            <h1 className="text-xl font-semibold text-[var(--foreground)]">{t('appName')}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] hover-soft-blue text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{theme === 'dark' ? t('themeToggleLight') : t('themeToggleDark')}</span>
          </button>
          <button
            type="button"
            onClick={toggleLang}
            title={t('langToggleTitle')}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] hover-soft-blue text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{t('langToggleTarget')}</span>
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.9fr)] gap-5 items-start">
        <section className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--foreground)]">{t('createEventTitle')}</h2>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleModeChange('timeSlot')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  mode === 'timeSlot'
                    ? 'border-[var(--primary)] spotlit-soft-blue'
                    : 'border-[var(--border)] bg-[var(--content)] hover-soft-blue'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-[var(--foreground)]">
                  <Clock className="w-4 h-4 text-[var(--primary)]" />
                  <span>{t('modeTimeSlot')}</span>
                </div>
                <p className="text-xs text-[var(--muted-foreground)] mt-1">{t('modeTimeSlotDesc')}</p>
              </button>

              <button
                type="button"
                onClick={() => handleModeChange('dateOnly')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  mode === 'dateOnly'
                    ? 'border-[var(--primary)] spotlit-soft-blue'
                    : 'border-[var(--border)] bg-[var(--content)] hover-soft-blue'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-[var(--foreground)]">
                  <CalendarDays className="w-4 h-4 text-[var(--primary)]" />
                  <span>{t('modeDateOnly')}</span>
                </div>
                <p className="text-xs text-[var(--muted-foreground)] mt-1">{t('modeDateOnlyDesc')}</p>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-medium text-[var(--foreground)]">{t('eventNameLabel')}</span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-[var(--foreground)]">{t('hostNameLabel')}</span>
                <input
                  type="text"
                  required
                  value={hostName}
                  onChange={(e) => setHostName(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="block font-medium text-[var(--foreground)]">{t('chooseColorLabel')}</span>
              <ColorPicker value={hostColor} onChange={setHostColor} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <span className="block font-medium text-[var(--foreground)]">{t('searchStartLabel')}</span>
                <DatePicker
                  value={searchStart}
                  onChange={handleSearchStartChange}
                  lang={lang}
                  ariaLabel={t('searchStartLabel')}
                />
              </div>

              <div className="space-y-1">
                <span className="block font-medium text-[var(--foreground)]">{t('searchEndLabel')}</span>
                <DatePicker
                  value={searchEnd}
                  min={searchStart}
                  onChange={handleSearchEndChange}
                  lang={lang}
                  ariaLabel={t('searchEndLabel')}
                />
              </div>
            </div>

            {mode === 'timeSlot' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-[var(--foreground)]">{t('dailyStartLabel')}</span>
                  <select
                    value={dayStartMin}
                    onChange={(e) => setDayStartMin(Number(e.target.value))}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
                  >
                    {timeOptions(420, 1200).map((m) => (
                      <option key={m} value={m}>
                        {formatMinutes(m)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-[var(--foreground)]">{t('dailyEndLabel')}</span>
                  <select
                    value={dayEndMin}
                    onChange={(e) => setDayEndMin(Number(e.target.value))}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
                  >
                    {timeOptions(480, 1410).map((m) => (
                      <option key={m} value={m}>
                        {formatMinutes(m)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-medium text-[var(--foreground)]">{t('durationModeLabel')}</span>
                <select
                  value={durationMode}
                  onChange={(e) => setDurationMode(e.target.value === 'flexible' ? 'flexible' : 'fixed')}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
                >
                  <option value="fixed">{t('targetDurationOption')}</option>
                  <option value="flexible">{t('flexibleOption')}</option>
                </select>
              </label>

              {durationMode === 'fixed' && (
                <label className="block space-y-1">
                  <span className="font-medium text-[var(--foreground)]">
                    {mode === 'dateOnly' ? t('targetDaysLabel') : t('targetDurationLabel')}{' '}
                    {mode === 'dateOnly' && (
                      <span className="text-[var(--muted-foreground)] font-normal">
                        {t('maxDaysHint', { n: maxDays })}
                      </span>
                    )}
                  </span>
                  {mode === 'dateOnly' ? (
                    <input
                      type="number"
                      min={1}
                      max={maxDays}
                      value={Math.min(durationValue, maxDays)}
                      onChange={(e) => setDurationValue(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
                    />
                  ) : (
                    <select
                      value={Math.min(durationValue, maxSlots)}
                      onChange={(e) => setDurationValue(Number(e.target.value))}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
                    >
                      {[1, 2, 3, 4, 5, 6, 8, 10, 12]
                        .filter((s) => s <= maxSlots)
                        .map((slots) => (
                          <option key={slots} value={slots}>
                            {t('hoursOption', { n: (slots * 0.5).toFixed(1).replace(/\.0$/, '') })}
                          </option>
                        ))}
                    </select>
                  )}
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-medium text-[var(--foreground)]">{t('locationFieldLabel')}</span>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
                />
              </label>

              <div className="space-y-1">
                <span className="block font-medium text-[var(--foreground)]">{t('deadlineFieldLabel')}</span>
                <DateTimePicker
                  value={deadline}
                  max={`${searchStart}T23:59`}
                  onChange={setDeadline}
                  lang={lang}
                  ariaLabel={t('deadlineFieldLabel')}
                />
              </div>
            </div>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--foreground)]">{t('descriptionFieldLabel')}</span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('descriptionPlaceholder')}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
              />
            </label>

            {errorMsg && (
              <div
                className="rounded-lg border border-[var(--error)] px-3 py-2 text-xs text-[var(--error)]"
                style={{ background: 'color-mix(in srgb, var(--error) 10%, var(--card))' }}
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-medium text-xs inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{submitting ? t('creatingEventBtn') : t('createEventBtn')}</span>
            </button>
          </form>
        </section>

        <aside className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">{t('recentEventsTitle')}</h2>
          {recentEvents.length === 0 ? (
            <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">{t('noRecentEvents')}</p>
          ) : (
            <div className="space-y-2">
              {recentEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-lg border border-[var(--card-border)] bg-[var(--content)] hover-soft-blue p-3 flex items-center justify-between gap-2 transition-colors"
                >
                  <Link href={`/e/${ev.id}`} className="min-w-0 flex-1">
                    <div className="font-semibold text-xs text-[var(--foreground)] truncate">{ev.title}</div>
                    <div className="text-xs text-[var(--muted-foreground)] mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span>{ev.mode === 'dateOnly' ? t('modeDateOnly') : t('modeTimeSlot')}</span>
                      <span>·</span>
                      <span>{formatDateSpan(ev.searchStart, ev.searchEnd, lang)}</span>
                    </div>
                  </Link>
                  <button
                    type="button"
                    onClick={() => clearRecent(ev.id)}
                    aria-label="Remove from recent"
                    className="p-1 text-[var(--muted-foreground)] hover:text-[var(--error)] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
