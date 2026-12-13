import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bluetooth,
  CheckCircle2,
  MessageCircle,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import { formatRupiah } from '../firebase';
import type { PosTransaction } from '../types';
import {
  buildWhatsAppReceiptUrl,
  formatPaymentMethodLabel,
  formatReceiptTimestamp,
  isWebBluetoothSupported,
  printReceiptViaBluetooth,
  type StoreReceiptIdentity,
} from '../utils/bluetoothPrinter';

interface ReceiptModalProps {
  receipt: PosTransaction | null;
  storeProfile: StoreReceiptIdentity;
  onNewTransaction: () => void;
}

export function ReceiptModal({
  receipt,
  storeProfile,
  onNewTransaction,
}: ReceiptModalProps) {
  const [printingBt, setPrintingBt] = useState(false);
  const [btStatus, setBtStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [customerPhone, setCustomerPhone] = useState('');

  const bluetoothSupported = useMemo(() => isWebBluetoothSupported(), []);

  if (!receipt) return null;

  const subtotal =
    typeof receipt.subtotalAmount === 'number'
      ? receipt.subtotalAmount
      : receipt.items.reduce((sum, item) => sum + item.subtotal, 0);
  const discount = Math.max(0, receipt.discountAmount ?? 0);
  const whatsappUrl = buildWhatsAppReceiptUrl(receipt, storeProfile, customerPhone);
  const footerMessage =
    storeProfile.receiptFooter?.trim() || 'Terima kasih sudah berbelanja!';

  const handleBluetoothPrint = async () => {
    setBtStatus(null);
    if (!bluetoothSupported) {
      setBtStatus({
        type: 'error',
        message:
          'Browser atau perangkat ini belum mendukung Web Bluetooth. Buka aplikasi di Google Chrome (Android / Desktop HTTPS) pada tab terpisah untuk terhubung ke printer thermal 58mm.',
      });
      return;
    }

    setPrintingBt(true);
    try {
      const { printerName } = await printReceiptViaBluetooth(receipt, storeProfile);
      setBtStatus({
        type: 'success',
        message: `Struk berhasil dikirim ke ${printerName}.`,
      });
    } catch (err) {
      setBtStatus({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal mencetak struk melalui printer Bluetooth.',
      });
    } finally {
      setPrintingBt(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0"
    >
      <div className="w-full sm:max-w-md bg-slate-100 sm:rounded-2xl rounded-t-3xl shadow-2xl border border-slate-200 max-h-[94vh] flex flex-col overflow-hidden print:shadow-none print:border-0 print:bg-white print:max-h-none">
        {/* Top Modal Header */}
        <div className="bg-white px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="receipt-modal-title"
                className="font-display text-base font-semibold text-slate-900"
              >
                Pembayaran Berhasil
              </h2>
              <p className="text-[11px] text-slate-500">
                Struk digital siap dicetak atau dikirim
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onNewTransaction}
            aria-label="Tutup struk"
            className="w-9 h-9 rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Thermal Receipt Paper */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4 print:p-0 print:overflow-visible">
          <div className="bg-white border border-slate-200/90 shadow-sm rounded-xl p-5 font-mono text-xs text-slate-800 relative print:border-0 print:shadow-none print:p-2">
            {/* Store Header */}
            <div className="text-center space-y-1 pb-3 border-b border-dashed border-slate-300">
              <p className="text-base font-bold text-slate-900 tracking-tight font-sans">
                {storeProfile.storeName}
              </p>
              {storeProfile.storeAddress?.trim() && (
                <p className="text-[11px] text-slate-600 leading-snug">
                  {storeProfile.storeAddress.trim()}
                </p>
              )}
              {storeProfile.storePhone?.trim() && (
                <p className="text-[11px] text-slate-600">
                  WA: {storeProfile.storePhone.trim()}
                </p>
              )}
              <p className="text-[11px] text-slate-500 pt-0.5">
                {formatReceiptTimestamp(receipt.createdAt)}
              </p>
            </div>

            {/* Receipt Meta */}
            <div className="py-2.5 border-b border-dashed border-slate-300 flex items-center justify-between text-[11px] text-slate-600">
              <span>No: #{receipt.receiptNumber}</span>
              <span className="font-semibold text-slate-900">
                {formatPaymentMethodLabel(receipt.paymentMethod)}
              </span>
            </div>

            {/* Sold Line Items */}
            <div className="py-3 border-b border-dashed border-slate-300 space-y-2.5">
              {receipt.items.map((item, idx) => (
                <div key={`${item.productId}-${idx}`} className="space-y-0.5">
                  <p className="font-semibold text-slate-900 leading-snug">
                    {item.name}
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                    <span>
                      {item.quantity} {item.unit} × {formatRupiah(item.unitPrice)}
                    </span>
                    <span className="font-semibold text-slate-900">
                      {formatRupiah(item.subtotal)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Totals Breakdown */}
            <div className="py-3 border-b border-dashed border-slate-300 space-y-1.5 tabular-nums">
              <div className="flex items-center justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{formatRupiah(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Diskon</span>
                <span className={discount > 0 ? 'text-red-700 font-medium' : ''}>
                  {discount > 0 ? `-${formatRupiah(discount)}` : formatRupiah(0)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-100">
                <span>TOTAL</span>
                <span>{formatRupiah(receipt.totalAmount)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-600 pt-1">
                <span>Bayar ({formatPaymentMethodLabel(receipt.paymentMethod)})</span>
                <span>{formatRupiah(receipt.cashPaid)}</span>
              </div>
              <div className="flex items-center justify-between font-semibold text-[#0F766E]">
                <span>Kembalian</span>
                <span>{formatRupiah(receipt.changeAmount)}</span>
              </div>
            </div>

            {/* Footer */}
            <div className="pt-3 text-center space-y-0.5 text-[11px] text-slate-500">
              <p className="font-semibold text-slate-700 whitespace-pre-line">
                {footerMessage}
              </p>
              <p className="text-[10px] text-slate-400">LajuNiagabySofka POS</p>
            </div>
          </div>

          {/* Optional Customer WhatsApp Target */}
          <div className="bg-white border border-slate-200/80 rounded-xl p-3 space-y-1.5 print:hidden">
            <label
              htmlFor="wa-customer-phone"
              className="block text-[11px] font-semibold text-slate-600"
            >
              Nomor WhatsApp Pelanggan (Opsional)
            </label>
            <input
              id="wa-customer-phone"
              type="tel"
              inputMode="tel"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Contoh: 081234567890 (kosongkan untuk pilih kontak)"
              className="w-full min-h-[38px] px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          {/* Bluetooth Status or Guidance */}
          {btStatus && (
            <div
              role={btStatus.type === 'error' ? 'alert' : 'status'}
              className={`p-3 rounded-xl border text-xs flex flex-col gap-2 print:hidden ${
                btStatus.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-2">
                {btStatus.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0F766E] mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                )}
                <span className="leading-relaxed">{btStatus.message}</span>
              </div>
              {btStatus.type === 'error' && (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="self-start px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-[11px] font-semibold text-amber-900 hover:bg-amber-100 inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Alternatif: Cetak via Browser</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* 3 Required Action Buttons Footer */}
        <div className="bg-white px-4 sm:px-5 py-3.5 border-t border-slate-200 space-y-2.5 shrink-0 print:hidden">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={printingBt}
              onClick={handleBluetoothPrint}
              className="min-h-[44px] px-3 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-xs font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Bluetooth className="w-4 h-4 shrink-0" />
              <span>{printingBt ? 'Mencetak...' : 'Cetak Bluetooth'}</span>
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>Kirim WhatsApp</span>
            </a>
          </div>

          <button
            type="button"
            onClick={onNewTransaction}
            className="w-full min-h-[46px] px-4 bg-[#0F766E] hover:bg-[#115E59] text-white text-sm font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2 shadow-sm"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Transaksi Baru</span>
          </button>
        </div>
      </div>
    </div>
  );
}
