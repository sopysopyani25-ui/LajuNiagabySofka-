import { useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AlertCircle, LogOut, Store } from 'lucide-react';
import {
  db,
  logoutUser,
  mapDatabaseErrorMessage,
} from '../firebase';
import type { BusinessMode } from '../types';
import { BusinessModeSelector } from './BusinessModeSelector';

interface StoreSetupScreenProps {
  user: User;
  onProfileSaved: () => void;
}

const BUSINESS_CATEGORIES = [
  'Warung / Sembako',
  'Kuliner / Minuman',
  'Roti & Kue',
  'Fashion & Aksesoris',
  'Kosmetik & Perawatan',
  'Elektronik & Jasa',
  'Lainnya',
];

function suggestModeForCategory(cat: string): BusinessMode {
  if (cat === 'Kuliner / Minuman' || cat === 'Roti & Kue') {
    return 'culinary_production';
  }
  if (cat === 'Lainnya') {
    return 'hybrid';
  }
  return 'retail';
}

export function StoreSetupScreen({ user, onProfileSaved }: StoreSetupScreenProps) {
  const [storeName, setStoreName] = useState('');
  const [businessCategory, setBusinessCategory] = useState(BUSINESS_CATEGORIES[0]);
  const [businessMode, setBusinessMode] = useState<BusinessMode>('retail');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanName = storeName.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      setErrorMsg('Nama toko harus antara 2 hingga 80 karakter.');
      return;
    }

    setSaving(true);
    try {
      await setDoc(doc(db, 'profiles', user.uid), {
        userId: user.uid,
        storeName: cleanName,
        ownerEmail: (user.email || 'user@umkm.local').slice(0, 150),
        businessCategory,
        businessMode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      onProfileSaved();
    } catch (err) {
      setErrorMsg(mapDatabaseErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-sm">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <p className="font-display text-base font-semibold text-slate-900 leading-tight">
                LajuNiagabySofka
              </p>
              <p className="text-xs text-slate-500">
                Temani usahamu bertumbuh
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => logoutUser()}
            className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-100 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar</span>
          </button>
        </div>

        <p className="text-xs font-medium text-slate-500 mb-1">
          Langkah Terakhir · {user.email}
        </p>
        <h1 className="font-display text-2xl font-semibold text-slate-900 mb-2">
          Siapkan Profil Toko Anda
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed mb-6">
          Masukkan nama toko dan pilih mode operasional yang paling sesuai dengan jenis usaha Anda. Mode ini dapat diubah kapan saja nanti.
        </p>

        {errorMsg && (
          <div
            role="alert"
            className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="store-name-input"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Nama Toko / Usaha
              </label>
              <input
                id="store-name-input"
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Contoh: Toko Berkah Jaya"
                className="w-full min-h-[46px] px-4 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>

            <div>
              <label
                htmlFor="store-cat-select"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Bidang Usaha
              </label>
              <select
                id="store-cat-select"
                value={businessCategory}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setBusinessCategory(nextCat);
                  setBusinessMode(suggestModeForCategory(nextCat));
                }}
                className="w-full min-h-[46px] px-3.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              >
                {BUSINESS_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">
              Mode Operasional Toko
            </p>
            <BusinessModeSelector
              value={businessMode}
              onChange={setBusinessMode}
              compact
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[48px] px-5 bg-[#0F766E] text-white text-sm font-semibold rounded-xl hover:bg-[#115E59] disabled:bg-slate-300 transition-colors mt-2"
          >
            {saving ? 'Menyimpan Profil...' : 'Simpan & Masuk ke Dashboard'}
          </button>
        </form>
      </div>
    </div>
  );
}
