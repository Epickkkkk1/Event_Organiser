'use client';

import { useEffect, useState } from 'react';
import { ColorPicker } from '@/components/ColorPicker';
import { pickNextUnusedColor } from '@/lib/colors';
import { loadStoredProfile } from '@/lib/localProfile';
import type { ParticipantDTO } from '@/lib/types';

interface JoinModalProps {
  participants: ParticipantDTO[];
  t: (key: string, vars?: Record<string, string | number>) => string;
  onClose: () => void;
  onJoin: (name: string, color: string, pin: string | null) => Promise<void>;
  onRejoin: (participantId: string, pin: string | null) => Promise<boolean>;
}

export function JoinModal({ participants, t, onClose, onJoin, onRejoin }: JoinModalProps) {
  const usedColors = participants.map((p) => p.color);
  const [name, setName] = useState('');
  const [color, setColor] = useState(() => pickNextUnusedColor(usedColors));
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [pinTarget, setPinTarget] = useState<ParticipantDTO | null>(null);
  const [rejoinPin, setRejoinPin] = useState('');

  useEffect(() => {
    const profile = loadStoredProfile();
    if (profile.name && !participants.some((p) => p.name.toLowerCase() === profile.name!.toLowerCase())) {
      setName(profile.name);
    }
    if (profile.color && !usedColors.some((c) => c.toLowerCase() === profile.color!.toLowerCase())) {
      setColor(profile.color);
    } else {
      setColor(pickNextUnusedColor(usedColors));
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSubmitting(true);
    await onJoin(trimmed, color, pin.trim() || null);
    setSubmitting(false);
  };

  const handleRejoinClick = async (p: ParticipantDTO) => {
    if (p.hasPin) {
      setPinTarget(p);
      setRejoinPin('');
      return;
    }
    setSubmitting(true);
    await onRejoin(p.id, null);
    setSubmitting(false);
  };

  const handlePinRejoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinTarget) return;
    setSubmitting(true);
    const ok = await onRejoin(pinTarget.id, rejoinPin.trim());
    setSubmitting(false);
    if (ok) {
      setPinTarget(null);
      setRejoinPin('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'color-mix(in srgb, var(--background) 70%, transparent)' }}
    >
      <div className="w-full max-w-sm rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">{t('joinModalTitle')}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] text-base leading-none cursor-pointer"
          >
            ×
          </button>
        </div>

        <p className="text-xs text-[var(--muted-foreground)]">{t('joinModalDesc')}</p>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-medium text-[var(--foreground)]">{t('displayNameLabel')}</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('displayNamePlaceholder')}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
            />
          </label>

          <div className="space-y-1.5">
            <span className="block font-medium text-[var(--foreground)]">{t('chooseColorLabel')}</span>
            <ColorPicker value={color} onChange={setColor} />
          </div>

          <label className="block space-y-1">
            <span className="font-medium text-[var(--foreground)]">{t('pinLabel')}</span>
            <input
              type="text"
              maxLength={4}
              pattern="[0-9]{4}"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder={t('pinPlaceholder')}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-2 text-xs"
            />
          </label>

          <div className="flex justify-between items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] hover-soft-blue text-[var(--muted-foreground)] transition-colors cursor-pointer"
            >
              {t('justViewingBtn')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-medium hover:opacity-90 disabled:opacity-60 cursor-pointer"
            >
              {t('joinEventBtn')}
            </button>
          </div>
        </form>

        {participants.length > 0 && (
          <div className="pt-3 border-t border-[var(--card-border)] space-y-2 text-xs">
            <div className="font-medium text-[var(--muted-foreground)]">{t('alreadyOnListTitle')}</div>
            <div className="flex flex-wrap gap-1.5">
              {participants.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleRejoinClick(p)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border)] bg-[var(--content)] hover-soft-blue text-xs text-[var(--foreground)] transition-colors cursor-pointer"
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color }} />
                  <span>{p.name}</span>
                  {p.hasPin && <span className="text-[var(--muted-foreground)]">({t('pinProtectedTag')})</span>}
                </button>
              ))}
            </div>

            {pinTarget && (
              <form onSubmit={handlePinRejoinSubmit} className="pt-2 flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={4}
                  pattern="[0-9]{4}"
                  required
                  value={rejoinPin}
                  onChange={(e) => setRejoinPin(e.target.value)}
                  placeholder={t('pinRequiredPrompt', { name: pinTarget.name })}
                  className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-2.5 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-medium cursor-pointer"
                >
                  {t('rejoinBtn')}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
