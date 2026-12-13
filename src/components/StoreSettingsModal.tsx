import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Settings2, X } from 'lucide-react';
import type { BusinessMode, StoreProfile } from '../types';
import { getEffectiveBusinessMode } from '../utils/recipeMath';
import { BusinessModeSelector } from './BusinessModeSelector';

interface StoreSettingsModalProps {
  isOpen: boolean;
  profile: StoreProfile;
  onClose: () => void;
  onSave: (storeName: string, businessMode: BusinessMode) => Promise<void>;
}

export function StoreSettingsModal({
  isOpen,
  profile,
  onClose,
  onSave,
}: StoreSettingsModalProps) {
  const [storeName, setStoreName] = useState(profile.storeName);
  const [businessMode, setBusinessMode] = useState<BusinessMode>(
    getEffectiveBusinessMode(profile)
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStoreName(profile.storeName);
    setBusinessMode(getEffectiveBusinessMode(profile));
    setErrorMsg(null);
    setSavedMsg(null);
  }, [isOpen, profile]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedMsg(null);

    const cleanName = storeName.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      setErrorMsg('Nama toko harus antara 2 hingga 80 karakter.');
      return;
    }

    setSaving(true);
    try {
      await onSave(cleanName, businessMode);
      setSavedMsg('Pengaturan toko dan mode usaha berhasil diperbarui.');
      setTimeout(() => {
        onClose();
      }, 600);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan toko.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="store-settings-title"
    >
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col shadow-xl">
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3" />

        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <Settings2 className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="store-settings-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                Pengaturan Mode Usaha &amp; Toko
              </h2>
              <p className="text-xs text-slate-500">
                Sesuaikan tampilan aplikasi dengan jenis usaha Anda kapan saja
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan toko"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 overflow-y-auto">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {savedMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{savedMsg}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="settings-store-name"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Nama Toko / Usaha
            </label>
            <input
              id="settings-store-name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">
              Mode Usaha Aktif
            </p>
            <BusinessModeSelector
              value={businessMode}
              onChange={setBusinessMode}
              compact
            />
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 text-sm font-medium border border-slate-200 rounded-xl hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 bg-[#0F766E] text-white text-sm font-semibold rounded-xl hover:bg-[#115E59] disabled:bg-slate-300 transition-colors"
            >
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
