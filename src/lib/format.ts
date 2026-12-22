import { FIELD_LIMITS } from '../types/mess';

const INDIAN_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const INDIAN_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatINR(value: number, showDecimals = false): string {
  const abs = Number.isFinite(value) ? Math.abs(value) : 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : Math.abs(abs - Math.round(abs)) > 0.005 ? 2 : 0,
  }).format(abs);
  return `₹${formatted}`;
}

export function formatSignedINR(netBalance: number): {
  label: string;
  amount: string;
  direction: 'pay' | 'receive' | 'settled';
} {
  const rounded = Math.round(netBalance * 100) / 100;
  if (rounded > 0.009) {
    return { label: 'Payable', amount: formatINR(rounded), direction: 'pay' };
  }
  if (rounded < -0.009) {
    return { label: 'Receivable', amount: formatINR(Math.abs(rounded)), direction: 'receive' };
  }
  return { label: 'Settled', amount: '₹0', direction: 'settled' };
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthKey(): string {
  return getTodayISO().slice(0, 7);
}

export function toMonthKey(dateISO: string): string {
  return dateISO.slice(0, 7);
}

export function formatIndianDate(dateISO: string): string {
  if (!dateISO || dateISO.length < 10) return dateISO;
  const [y, m, d] = dateISO.split('-').map(Number);
  if (!y || !m || !d) return dateISO;
  return `${String(d).padStart(2, '0')} ${INDIAN_MONTHS_SHORT[m - 1]} ${y}`;
}

export function formatIndianDateNumeric(dateISO: string): string {
  if (!dateISO || dateISO.length < 10) return dateISO;
  const [y, m, d] = dateISO.split('-');
  return `${d}/${m}/${y}`;
}

export function formatMonthLabel(monthKey: string): string {
  if (!monthKey || monthKey.length < 7) return monthKey;
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${INDIAN_MONTHS[m - 1]} ${y}`;
}

export function getMonthOptions(): { value: string; label: string }[] {
  return INDIAN_MONTHS.map((label, idx) => ({
    value: String(idx + 1).padStart(2, '0'),
    label,
  }));
}

export function getYearOptions(): number[] {
  const cur = new Date().getFullYear();
  const years: number[] = [];
  for (let y = cur - 3; y <= cur + 2; y++) {
    years.push(y);
  }
  return years;
}

export function makeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${cleanPrefix}_${ts}_${rand}`;
}

export function makeTxCode(): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).toUpperCase().slice(2, 6);
  return `TX-${ts}-${rand}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getSafeMealLabel(meal: 'breakfast' | 'lunch' | 'dinner'): string {
  if (meal === 'breakfast') return 'Breakfast';
  if (meal === 'lunch') return 'Lunch';
  return 'Dinner';
}

export function getCategoryLabel(category: string): string {
  switch (category) {
    case 'diet_charge':
      return 'Diet Charge';
    case 'regular_diet_charge':
      return 'Monthly Regular Diet';
    case 'manual_received':
      return 'Money Received';
    case 'manual_spent':
      return 'Money Spent';
    case 'goods_supplied':
      return 'Goods Supplied';
    case 'transfer_in':
      return 'Transfer Received';
    case 'transfer_out':
      return 'Transfer Sent';
    default:
      return category;
  }
}

export function sanitizeString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

/**
 * Compresses an uploaded image file to a crisp, lightweight JPEG data URL
 * strictly under FIELD_LIMITS.MEDIA_DATA_URL_MAX for cloud storage across devices.
 */
export async function compressImageFile(
  file: File,
  maxDim = 320,
  quality = 0.72,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, or WebP).');
  }

  const bitmapUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid image file.'));
    image.src = bitmapUrl;
  });

  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available for image compression.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  let q = quality;
  while (dataUrl.length > FIELD_LIMITS.MEDIA_DATA_URL_MAX && q > 0.3) {
    q -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', q);
  }
  if (dataUrl.length > FIELD_LIMITS.MEDIA_DATA_URL_MAX) {
    throw new Error('Image is still too large after compression. Please pick a smaller image.');
  }
  return dataUrl;
}

export function exportToCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
