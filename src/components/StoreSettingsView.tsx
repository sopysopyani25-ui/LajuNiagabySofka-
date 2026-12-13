import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bluetooth,
  CheckCircle2,
  Printer,
  Save,
  SlidersHorizontal,
  Store,
} from 'lucide-react';
import type { BusinessMode, StoreProfile } from '../types';
import {
  getEffectiveBusinessMode,
  getEffectiveLowStockThreshold,
} from '../utils/recipeMath';
import {
  connectBluetoothPrinter,
  getConnectedPrinterName,
  isWebBluetoothSupported,
  printTestReceiptViaBluetooth,
} from '../utils/bluetoothPrinter';
import { BusinessModeSelector } from './BusinessModeSelector';

export interface StoreProfileUpdatePayload {
  storeName: string;
  businessMode: BusinessMode;
  storeAddress: string;
  storePhone: string;
  receiptFooter: string;
  lowStockThreshold: number;
}

interface StoreSettingsViewProps {
  profile: StoreProfile;
  onSave: (payload: StoreProfileUpdatePayload) => Promise<void>;
  onBack: () => void;
}

export function StoreSettingsView({
  profile,
  onSave,
  onBack,
}: StoreSettingsViewProps) {
  const [storeName, setStoreName] = useState(profile.storeName);
  const [storeAddress, setStoreAddress] = useState(profile.storeAddress ?? '');
  const [storePhone, setStorePhone] = useState(profile.storePhone ?? '');
  const [receiptFooter, setReceiptFooter] = useState(
    profile.receiptFooter ?? 'Terima kasih sudah berbelanja!'
  );
  const [businessMode, setBusinessMode] = useState<BusinessMode>(
    getEffectiveBusinessMode(profile)
  );
  const [lowStockInput, setLowStockInput] = useState(
    String(getEffectiveLowStockThreshold(profile))
  );

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [connectedPrinter, setConnectedPrinter] = useState<string | null>(() =>
    getConnectedPrinterName()
  );
  const [connectingBt, setConnectingBt] = useState(false);
  const [testingBt, setTestingBt] = useState(false);
  const [btFeedback, setBtFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const bluetoothSupported = useMemo(() => isWebBluetoothSupported(), []);

  useEffect(() => {
    setStoreName(profile.storeName);
    setStoreAddress(profile.storeAddress ?? '');
    setStorePhone(profile.storePhone ?? '');
    setReceiptFooter(
      profile.receiptFooter ?? 'Terima kasih sudah berbelanja!'
    );
    setBusinessMode(getEffectiveBusinessMode(profile));
    setLowStockInput(String(getEffectiveLowStockThreshold(profile)));
  }, [profile]);

  const handleConnectPrinter = async () => {
    setBtFeedback(null);
    if (!bluetoothSupported) {
      setBtFeedback({
        type: 'error',
        message:
          'Browser atau perangkat ini tidak mendukung Web Bluetooth. Gunakan Google Chrome di Android atau Desktop melalui HTTPS pada tab terpisah.',
      });
      return;
    }

    setConnectingBt(true);
    try {
      const { printerName } = await connectBluetoothPrinter();
      setConnectedPrinter(printerName);
      setBtFeedback({
        type: 'success',
        message: `Berhasil terhubung ke printer "${printerName}".`,
      });
    } catch (err) {
      setBtFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal menghubungkan printer Bluetooth.',
      });
    } finally {
      setConnectingBt(false);
    }
  };

  const handleTestPrint = async () => {
    setBtFeedback(null);
    if (!bluetoothSupported) {
      setBtFeedback({
        type: 'error',
        message:
          'Browser atau perangkat ini tidak mendukung Web Bluetooth. Buka aplikasi di Google Chrome (HTTPS) pada tab terpisah untuk mencetak ke printer 58mm.',
      });
      return;
    }

    setTestingBt(true);
    try {
      const { printerName } = await printTestReceiptViaBluetooth({
        storeName: storeName.trim() || profile.storeName,
        storeAddress: storeAddress.trim(),
        storePhone: storePhone.trim(),
        receiptFooter: receiptFooter.trim() || 'Terima kasih sudah berbelanja!',
      });
      setConnectedPrinter(printerName);
      setBtFeedback({
        type: 'success',
        message: `Struk uji coba berhasil dicetak melalui "${printerName}".`,
      });
    } catch (err) {
      setBtFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal mencetak struk uji coba.',
      });
    } finally {
      setTestingBt(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setToastMsg(null);

    const cleanName = storeName.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      setErrorMsg('Nama toko harus antara 2 hingga 80 karakter.');
      return;
    }

    const cleanAddress = storeAddress.trim();
    if (cleanAddress.length > 160) {
      setErrorMsg('Alamat toko maksimal 160 karakter.');
      return;
    }

    const cleanPhone = storePhone.trim();
    if (cleanPhone.length > 30) {
      setErrorMsg('Nomor WhatsApp toko maksimal 30 karakter.');
      return;
    }

    const cleanFooter = receiptFooter.trim();
    if (cleanFooter.length > 160) {
      setErrorMsg('Pesan bawah struk maksimal 160 karakter.');
      return;
    }

    const parsedThreshold = Number(lowStockInput);
    if (
      !Number.isFinite(parsedThreshold) ||
      parsedThreshold < 0 ||
      parsedThreshold > 100000
    ) {
      setErrorMsg('Batas stok menipis harus berupa angka antara 0 sampai 100.000.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        storeName: cleanName,
        businessMode,
        storeAddress: cleanAddress,
        storePhone: cleanPhone,
        receiptFooter: cleanFooter,
        lowStockThreshold: Math.round(parsedThreshold),
      });
      setToastMsg('Pengaturan toko berhasil disimpan dan diterapkan.');
      setTimeout(() => {
        setToastMsg(null);
      }, 3500);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan toko.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Success Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-18 right-4 left-4 sm:left-auto sm:max-w-sm z-50 bg-[#0F766E] text-white px-4 py-3.5 rounded-xl shadow-lg flex items-center gap-3"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <p className="text-xs sm:text-sm font-semibold">{toastMsg}</p>
        </div>
      )}

      {/* Top Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] hover:underline mb-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Dashboard</span>
          </button>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Pengaturan Toko
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Akun aktif: {profile.ownerEmail} · Kelola identitas struk, mode usaha, dan printer kasir.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Card 1: Profil & Identitas Struk Toko */}
          <section className="lg:col-span-6 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
              <div className="w-10 h-10 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                  1. Profil &amp; Identitas Struk Toko
                </h2>
                <p className="text-xs text-slate-500">
                  Tampil di header aplikasi serta bagian atas dan bawah struk pembayaran.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="store-settings-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Nama Toko *
                </label>
                <input
                  id="store-settings-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="Contoh: Kedai Kopi & Roti Sofka"
                  className="w-full min-h-[44px] px-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <label
                  htmlFor="store-settings-address"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Alamat Toko
                </label>
                <textarea
                  id="store-settings-address"
                  rows={2}
                  maxLength={160}
                  value={storeAddress}
                  onChange={(e) => setStoreAddress(e.target.value)}
                  placeholder="Contoh: Jl. Merdeka No. 18, Bandung"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <label
                  htmlFor="store-settings-phone"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Nomor WhatsApp Toko
                </label>
                <input
                  id="store-settings-phone"
                  type="tel"
                  inputMode="tel"
                  maxLength={30}
                  value={storePhone}
                  onChange={(e) => setStorePhone(e.target.value)}
                  placeholder="Contoh: 0812-3456-7890"
                  className="w-full min-h-[44px] px-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <label
                  htmlFor="store-settings-footer"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Pesan Bawah Struk (Footer)
                </label>
                <textarea
                  id="store-settings-footer"
                  rows={2}
                  maxLength={160}
                  value={receiptFooter}
                  onChange={(e) => setReceiptFooter(e.target.value)}
                  placeholder="Terima kasih sudah berbelanja! Follow IG @tokoanda"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>
            </div>
          </section>

          {/* Card 2: Pilihan Mode Usaha */}
          <section className="lg:col-span-6 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
              <div className="w-10 h-10 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                  2. Pilihan Mode Usaha (Sesuai Kebutuhan)
                </h2>
                <p className="text-xs text-slate-500">
                  Menyesuaikan menu Bahan Baku, Produksi, dan opsi form Tambah Produk secara instan.
                </p>
              </div>
            </div>

            <BusinessModeSelector
              value={businessMode}
              onChange={setBusinessMode}
            />
          </section>
        </div>

        {/* Card 3: Pengaturan Kasir & Printer Bluetooth */}
        <section className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
            <div className="w-10 h-10 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                3. Pengaturan Kasir &amp; Printer Bluetooth
              </h2>
              <p className="text-xs text-slate-500">
                Atur batas pengingat stok menipis dan hubungkan printer thermal Bluetooth 58mm.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Batas Default Stok Menipis */}
            <div className="lg:col-span-5 space-y-2">
              <label
                htmlFor="store-settings-low-stock"
                className="block text-xs font-semibold text-slate-700"
              >
                Batas Default Stok Menipis
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  id="store-settings-low-stock"
                  type="number"
                  min={0}
                  max={100000}
                  inputMode="numeric"
                  required
                  value={lowStockInput}
                  onChange={(e) => setLowStockInput(e.target.value)}
                  className="w-32 min-h-[44px] px-3.5 text-sm font-semibold tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
                <span className="text-xs text-slate-500">unit / porsi</span>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Produk atau bahan baku dengan sisa stok kurang dari atau sama dengan angka ini akan ditandai menipis di Dashboard dan Kasir.
              </p>
            </div>

            {/* Printer Thermal Bluetooth */}
            <div className="lg:col-span-7 space-y-3 lg:border-l lg:border-slate-100 lg:pl-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-800">
                    Printer Thermal Bluetooth 58mm (Web Bluetooth API)
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {connectedPrinter
                      ? `Status: Terhubung ke ${connectedPrinter}`
                      : bluetoothSupported
                      ? 'Status: Belum terhubung · Siap dipasangkan'
                      : 'Browser/mode saat ini belum mendukung Web Bluetooth'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={connectingBt || testingBt}
                  onClick={handleConnectPrinter}
                  className="min-h-[44px] px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <Bluetooth className="w-4 h-4" />
                  <span>
                    {connectingBt
                      ? 'Menghubungkan...'
                      : connectedPrinter
                      ? 'Ganti / Hubungkan Printer'
                      : 'Hubungkan Printer'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={testingBt || connectingBt}
                  onClick={handleTestPrint}
                  className="min-h-[44px] px-4 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <Printer className="w-4 h-4 text-[#0F766E]" />
                  <span>
                    {testingBt ? 'Mencetak Uji Coba...' : 'Cetak Struk Uji Coba'}
                  </span>
                </button>
              </div>

              {btFeedback && (
                <div
                  role={btFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    btFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  {btFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0F766E] mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                  )}
                  <span className="leading-relaxed">{btFeedback.message}</span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Save Bar */}
        <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Perubahan disimpan langsung ke profil akun toko Anda dan langsung aktif di kasir serta struk.
          </p>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[46px] px-6 bg-[#0F766E] hover:bg-[#115E59] disabled:bg-slate-300 text-white text-sm font-semibold rounded-xl shadow-sm transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
