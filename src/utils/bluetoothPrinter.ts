import type { PosPaymentMethod, PosTransaction } from '../types';

export interface StoreReceiptIdentity {
  storeName: string;
  storeAddress?: string;
  storePhone?: string;
  receiptFooter?: string;
}

const COMMON_THERMAL_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
];

interface MinimalBluetoothCharacteristic {
  properties: {
    write: boolean;
    writeWithoutResponse: boolean;
  };
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
}

interface MinimalBluetoothService {
  getCharacteristics: () => Promise<MinimalBluetoothCharacteristic[]>;
}

interface MinimalBluetoothServer {
  connected: boolean;
  connect: () => Promise<MinimalBluetoothServer>;
  disconnect?: () => void;
  getPrimaryServices: () => Promise<MinimalBluetoothService[]>;
}

interface MinimalBluetoothDevice {
  name?: string;
  gatt?: MinimalBluetoothServer;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<MinimalBluetoothDevice>;
  };
}

let cachedPrinterDevice: MinimalBluetoothDevice | null = null;
let cachedWriteChar: MinimalBluetoothCharacteristic | null = null;

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as NavigatorWithBluetooth).bluetooth);
}

export function getConnectedPrinterName(): string | null {
  if (cachedPrinterDevice?.gatt?.connected && cachedWriteChar) {
    return cachedPrinterDevice.name || 'Printer Thermal 58mm';
  }
  return null;
}

export function disconnectBluetoothPrinter(): void {
  try {
    if (cachedPrinterDevice?.gatt?.connected && cachedPrinterDevice.gatt.disconnect) {
      cachedPrinterDevice.gatt.disconnect();
    }
  } catch {
    // Ignore disconnect errors
  }
  cachedPrinterDevice = null;
  cachedWriteChar = null;
}

export function formatAsciiRupiah(amount: number): string {
  const safe = Math.round(Number(amount) || 0);
  const absFormatted = new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(Math.abs(safe));
  return `${safe < 0 ? '-' : ''}Rp ${absFormatted}`;
}

export function formatPaymentMethodLabel(method: PosPaymentMethod): string {
  if (method === 'qris') return 'QRIS';
  if (method === 'transfer') return 'Transfer Bank';
  return 'Tunai';
}

export function formatReceiptTimestamp(createdAt?: unknown): string {
  let date = new Date();
  const ts = createdAt as { toDate?: () => Date } | undefined;
  if (ts && typeof ts.toDate === 'function') {
    date = ts.toDate();
  } else if (createdAt instanceof Date) {
    date = createdAt;
  }
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sanitizeAscii(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function padColumns(left: string, right: string, width = 32): string {
  const l = sanitizeAscii(left);
  const r = sanitizeAscii(right);
  if (l.length + r.length + 1 <= width) {
    return `${l}${' '.repeat(width - l.length - r.length)}${r}`;
  }
  const maxLeft = Math.max(4, width - r.length - 1);
  return `${l.slice(0, maxLeft)} ${r}`;
}

function wrapCenter(text: string, width = 32): string[] {
  const clean = sanitizeAscii(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word.slice(0, width);
    } else if (current.length + 1 + word.length <= width) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word.slice(0, width);
    }
  }
  if (current) lines.push(current);
  return lines;
}

function buildEscPosPayload(
  receipt: PosTransaction,
  identity: StoreReceiptIdentity
): Uint8Array {
  const encoder = new TextEncoder();
  const bytes: number[] = [];

  const pushRaw = (...vals: number[]) => bytes.push(...vals);
  const pushLine = (line: string) => {
    const encoded = encoder.encode(`${line}\n`);
    bytes.push(...encoded);
  };

  const subtotal =
    typeof receipt.subtotalAmount === 'number'
      ? receipt.subtotalAmount
      : receipt.items.reduce((sum, item) => sum + item.subtotal, 0);
  const discount = Math.max(0, receipt.discountAmount ?? 0);
  const divider = '-'.repeat(32);

  // Initialize printer
  pushRaw(0x1b, 0x40);
  // Center align + Bold Store Name
  pushRaw(0x1b, 0x61, 0x01);
  pushRaw(0x1b, 0x45, 0x01);
  for (const line of wrapCenter(identity.storeName || 'Toko LajuNiagabySofka', 32)) {
    pushLine(line);
  }
  pushRaw(0x1b, 0x45, 0x00);

  if (identity.storeAddress?.trim()) {
    for (const line of wrapCenter(identity.storeAddress, 32)) {
      pushLine(line);
    }
  }
  if (identity.storePhone?.trim()) {
    pushLine(`WA: ${sanitizeAscii(identity.storePhone).slice(0, 28)}`);
  }

  pushLine(sanitizeAscii(formatReceiptTimestamp(receipt.createdAt)));
  pushLine(divider);

  // Left align metadata & items
  pushRaw(0x1b, 0x61, 0x00);
  pushLine(
    padColumns(
      `No: ${receipt.receiptNumber}`,
      formatPaymentMethodLabel(receipt.paymentMethod)
    )
  );
  pushLine(divider);

  for (const item of receipt.items) {
    const itemName = sanitizeAscii(item.name);
    pushLine(itemName.slice(0, 32));
    const qtyLabel = `${item.quantity} ${sanitizeAscii(item.unit)} x ${formatAsciiRupiah(item.unitPrice)}`;
    pushLine(padColumns(qtyLabel, formatAsciiRupiah(item.subtotal)));
  }

  pushLine(divider);
  pushLine(padColumns('Subtotal', formatAsciiRupiah(subtotal)));
  if (discount > 0) {
    pushLine(padColumns('Diskon', `-${formatAsciiRupiah(discount)}`));
  }

  pushRaw(0x1b, 0x45, 0x01);
  pushLine(padColumns('TOTAL', formatAsciiRupiah(receipt.totalAmount)));
  pushRaw(0x1b, 0x45, 0x00);

  pushLine(
    padColumns(
      `Bayar (${formatPaymentMethodLabel(receipt.paymentMethod)})`,
      formatAsciiRupiah(receipt.cashPaid)
    )
  );
  pushLine(padColumns('Kembalian', formatAsciiRupiah(receipt.changeAmount)));
  pushLine(divider);

  // Center footer
  pushRaw(0x1b, 0x61, 0x01);
  const footerText =
    identity.receiptFooter?.trim() || 'Terima kasih telah berbelanja!';
  for (const line of wrapCenter(footerText, 32)) {
    pushLine(line);
  }
  pushLine('LajuNiagabySofka POS');
  pushRaw(0x0a, 0x0a, 0x0a, 0x0a);

  return new Uint8Array(bytes);
}

async function resolveWritableCharacteristic(): Promise<{
  deviceName: string;
  characteristic: MinimalBluetoothCharacteristic;
}> {
  if (cachedPrinterDevice?.gatt?.connected && cachedWriteChar) {
    return {
      deviceName: cachedPrinterDevice.name || 'Printer Thermal 58mm',
      characteristic: cachedWriteChar,
    };
  }

  const nav = navigator as NavigatorWithBluetooth;
  if (!nav.bluetooth) {
    throw new Error(
      'Browser atau perangkat ini tidak mendukung Web Bluetooth. Gunakan Google Chrome di Android/Desktop melalui HTTPS atau buka aplikasi di tab baru.'
    );
  }

  let device: MinimalBluetoothDevice;
  try {
    device = await nav.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: COMMON_THERMAL_SERVICES,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('cancel')) {
      throw new Error('Pemilihan printer Bluetooth dibatalkan.');
    }
    if (
      msg.toLowerCase().includes('permission') ||
      msg.toLowerCase().includes('disallowed')
    ) {
      throw new Error(
        'Akses Bluetooth dibatasi pada mode pratinjau/iframe. Buka tautan aplikasi langsung di tab baru Google Chrome untuk mencetak ke printer 58mm.'
      );
    }
    throw new Error(`Gagal memilih printer Bluetooth: ${msg}`);
  }

  if (!device.gatt) {
    throw new Error(
      'Perangkat Bluetooth yang dipilih tidak mendukung koneksi GATT printer.'
    );
  }

  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();

  let foundChar: MinimalBluetoothCharacteristic | null = null;
  for (const service of services) {
    try {
      const chars = await service.getCharacteristics();
      const writable = chars.find(
        (c) => c.properties.writeWithoutResponse || c.properties.write
      );
      if (writable) {
        foundChar = writable;
        break;
      }
    } catch {
      // Skip unreadable service characteristics
    }
  }

  if (!foundChar) {
    throw new Error(
      'Karakteristik cetak tidak ditemukan pada printer ini. Pastikan printer thermal 58mm mendukung mode BLE/GATT.'
    );
  }

  cachedPrinterDevice = device;
  cachedWriteChar = foundChar;

  return {
    deviceName: device.name || 'Printer Thermal 58mm',
    characteristic: foundChar,
  };
}

export async function connectBluetoothPrinter(): Promise<{ printerName: string }> {
  const { deviceName } = await resolveWritableCharacteristic();
  return { printerName: deviceName };
}

async function sendEscPosBytes(
  payload: Uint8Array,
  deviceName: string,
  characteristic: MinimalBluetoothCharacteristic
): Promise<void> {
  const chunkSize = 20;
  try {
    for (let offset = 0; offset < payload.length; offset += chunkSize) {
      const chunk = payload.slice(offset, offset + chunkSize);
      if (
        characteristic.properties.writeWithoutResponse &&
        characteristic.writeValueWithoutResponse
      ) {
        await characteristic.writeValueWithoutResponse(chunk);
      } else if (characteristic.writeValueWithResponse) {
        await characteristic.writeValueWithResponse(chunk);
      } else if (characteristic.writeValue) {
        await characteristic.writeValue(chunk);
      } else {
        throw new Error('Printer tidak mendukung penulisan data BLE.');
      }
      await new Promise((resolve) => setTimeout(resolve, 18));
    }
  } catch (err) {
    cachedWriteChar = null;
    cachedPrinterDevice = null;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Gagal mengirim data ke printer (${deviceName}): ${msg}`);
  }
}

export async function printReceiptViaBluetooth(
  receipt: PosTransaction,
  identity: StoreReceiptIdentity
): Promise<{ printerName: string }> {
  const { deviceName, characteristic } = await resolveWritableCharacteristic();
  const payload = buildEscPosPayload(receipt, identity);
  await sendEscPosBytes(payload, deviceName, characteristic);
  return { printerName: deviceName };
}

export async function printTestReceiptViaBluetooth(
  identity: StoreReceiptIdentity
): Promise<{ printerName: string }> {
  const sampleReceipt: PosTransaction = {
    id: 'test-print',
    userId: 'test',
    receiptNumber: 'TEST-58MM-OK',
    items: [
      {
        productId: 'sample-1',
        name: 'Produk Uji Coba 1',
        unit: 'pcs',
        quantity: 2,
        unitPrice: 15000,
        subtotal: 30000,
      },
      {
        productId: 'sample-2',
        name: 'Produk Uji Coba 2',
        unit: 'pcs',
        quantity: 1,
        unitPrice: 10000,
        subtotal: 10000,
      },
    ],
    subtotalAmount: 40000,
    discountAmount: 0,
    totalAmount: 40000,
    cashPaid: 50000,
    changeAmount: 10000,
    paymentMethod: 'tunai',
    createdAt: new Date(),
  };

  return printReceiptViaBluetooth(sampleReceipt, identity);
}

export function buildWhatsAppReceiptText(
  receipt: PosTransaction,
  identity: StoreReceiptIdentity
): string {
  const subtotal =
    typeof receipt.subtotalAmount === 'number'
      ? receipt.subtotalAmount
      : receipt.items.reduce((sum, item) => sum + item.subtotal, 0);
  const discount = Math.max(0, receipt.discountAmount ?? 0);

  const lines: string[] = [`*${identity.storeName}*`];
  if (identity.storeAddress?.trim()) {
    lines.push(identity.storeAddress.trim());
  }
  if (identity.storePhone?.trim()) {
    lines.push(`WA Toko: ${identity.storePhone.trim()}`);
  }
  lines.push(`Struk Pembelian #${receipt.receiptNumber}`);
  lines.push(`Tanggal: ${formatReceiptTimestamp(receipt.createdAt)}`);
  lines.push(`Metode: ${formatPaymentMethodLabel(receipt.paymentMethod)}`);
  lines.push('--------------------------------');

  for (const item of receipt.items) {
    lines.push(
      `${item.name}\n${item.quantity} ${item.unit} x ${formatAsciiRupiah(item.unitPrice)} = ${formatAsciiRupiah(item.subtotal)}`
    );
  }

  lines.push('--------------------------------');
  lines.push(`Subtotal : ${formatAsciiRupiah(subtotal)}`);
  if (discount > 0) {
    lines.push(`Diskon   : -${formatAsciiRupiah(discount)}`);
  }
  lines.push(`*TOTAL   : ${formatAsciiRupiah(receipt.totalAmount)}*`);
  lines.push(
    `Bayar    : ${formatAsciiRupiah(receipt.cashPaid)} (${formatPaymentMethodLabel(receipt.paymentMethod)})`
  );
  lines.push(`Kembali  : ${formatAsciiRupiah(receipt.changeAmount)}`);
  lines.push('--------------------------------');
  lines.push(
    identity.receiptFooter?.trim() || 'Terima kasih telah berbelanja!'
  );

  return lines.join('\n');
}

export function buildWhatsAppReceiptUrl(
  receipt: PosTransaction,
  identity: StoreReceiptIdentity,
  phoneNumber?: string
): string {
  const text = buildWhatsAppReceiptText(receipt, identity);
  const cleanDigits = (phoneNumber ?? '').replace(/\D/g, '');
  let formattedPhone = '';
  if (cleanDigits.startsWith('0')) {
    formattedPhone = `62${cleanDigits.slice(1)}`;
  } else if (cleanDigits) {
    formattedPhone = cleanDigits;
  }
  const base = formattedPhone ? `https://wa.me/${formattedPhone}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}
