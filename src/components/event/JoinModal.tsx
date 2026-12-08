'use client';

import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { ColorPicker } from '@/components/ColorPicker';
import { Button, Card } from '@/components/ui';
import { pickNextUnusedColor } from '@/lib/colors';
import { loadStoredProfile } from '@/lib/localProfile';
import type { ParticipantDTO } from '@/lib/types';

interface JoinModalProps {
  participants: ParticipantDTO[];
  onClose: () => void;
  onJoin: (name: string, color: string, pin: string | null) => Promise<void>;
  onRejoin: (participantId: string, pin: string | null) => Promise<boolean>;
}

export function JoinModal({ participants, onClose, onJoin, onRejoin }: JoinModalProps) {
  const { t } = useAppPreferences();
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="join-modal-title"
        padding="md"
        className="w-full max-w-sm space-y-3.5 max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 id="join-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t('joinModalTitle')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('cancelBtn')}
            className="tap -mr-2 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1d2634] dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">{t('joinModalDesc')}</p>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <label className="block space-y-1.5">
            <span className="font-medium text-slate-800 dark:text-slate-200">{t('displayNameLabel')}</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('displayNamePlaceholder')}
              className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm sm:text-xs dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </label>

          <div className="space-y-1.5">
            <span className="block font-medium text-slate-800 dark:text-slate-200">{t('chooseColorLabel')}</span>
            <ColorPicker value={color} onChange={setColor} />
          </div>

          <label className="block space-y-1.5">
            <span className="font-medium text-slate-800 dark:text-slate-200">{t('pinLabel')}</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              pattern="[0-9]{4}"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder={t('pinPlaceholder')}
              className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm sm:text-xs dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </label>

          <div className="flex justify-between items-center gap-2 pt-1">
            <Button variant="secondary" onClick={onClose}>
              {t('justViewingBtn')}
            </Button>
            <Button type="submit" variant="primary" busy={submitting}>
              {t('joinEventBtn')}
            </Button>
          </div>
        </form>

        {participants.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-[#242e3d] space-y-2 text-xs">
            <div className="font-medium text-slate-600 dark:text-slate-400">{t('alreadyOnListTitle')}</div>
            <div className="flex flex-wrap gap-1.5">
              {participants.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleRejoinClick(p)}
                  className="tap sm:min-h-[34px] sm:min-w-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 bg-slate-50 hover:border-brand-600 hover:bg-brand-50/50 text-xs font-medium text-slate-800 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-200 dark:hover:border-teal-500 dark:hover:bg-teal-950/30 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                  <span>{p.name}</span>
                  {p.hasPin && <span className="text-slate-500 dark:text-slate-400">({t('pinProtectedTag')})</span>}
                </button>
              ))}
            </div>

            {pinTarget && (
              <form onSubmit={handlePinRejoinSubmit} className="pt-2 flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  pattern="[0-9]{4}"
                  required
                  value={rejoinPin}
                  onChange={(e) => setRejoinPin(e.target.value)}
                  placeholder={t('pinRequiredPrompt', { name: pinTarget.name })}
                  className="flex-1 min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm sm:text-xs dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                <Button type="submit" variant="primary" busy={submitting}>
                  {t('rejoinBtn')}
                </Button>
              </form>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
