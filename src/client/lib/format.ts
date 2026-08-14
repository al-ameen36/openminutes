import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** 62000 -> "1:02", 3742000 -> "1:02:22" */
export function formatMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '';
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 62000 -> "00:01:02" — the value format for <input type="time">. */
export function msToTimeInput(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '00:00:00';
  const sign = ms < 0 ? '-' : '';
  const total = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** "01:02" or "01:02:03" -> milliseconds, or null when unparseable. */
export function timeInputToMs(value: string): number | null {
  const match = /^(?:(\d{1,3}):)?([0-5]?\d):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  const h = match[1] ? Number(match[1]) : 0;
  return (h * 3600 + Number(match[2]) * 60 + Number(match[3])) * 1000;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let value = bytes;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  const digits = value >= 100 || i === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[i]}`;
}

export function stripExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** 1_200_000 B/s -> "1.2 MB/s" */
export function formatSpeed(bytesPerSec: number | null | undefined): string {
  if (bytesPerSec == null || !Number.isFinite(bytesPerSec) || bytesPerSec < 0) {
    return '';
  }
  return `${formatBytes(bytesPerSec)}/s`;
}

/** 12 -> "12s left", 142 -> "2m 22s left" */
export function formatEta(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.ceil(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `~${m}m ${s}s left` : `~${s}s left`;
}

export function titleFromFilename(filename: string): string {
  return stripExt(filename).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function languageLabel(code: string | null): string | null {
  if (!code) return null;
  const map: Record<string, string> = {
    en: 'English',
    'en-US': 'English (US)',
    'en-GB': 'English (UK)',
    es: 'Spanish',
    fr: 'French',
    de: 'German',
    it: 'Italian',
    pt: 'Portuguese',
    nl: 'Dutch',
    ja: 'Japanese',
    ko: 'Korean',
    zh: 'Chinese',
  };
  return map[code] ?? code.toUpperCase();
}

/** ISO timestamp -> "12 Aug 2026"; empty string for invalid input. */
export function formatDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/** "just now", "7m ago", "3h ago", "2d ago" or the date, from an ISO timestamp. */
export function formatRelativeTime(iso: string, now = Date.now()): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  const diff = now - time;
  if (diff < 45_000) return 'just now';
  const minutes = Math.round(diff / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDay(iso);
}

/** "S1" -> "Speaker 1"; leaves non-numeric labels untouched. */
export function speakerLabel(label: string): string {
  const n = Number.parseInt(label.replace(/\D/g, ''), 10);
  return Number.isFinite(n) ? `Speaker ${n}` : label;
}

/**
 * The name a speaker should be shown as: a user override wins, then the
 * auto-detected name from the transcript, then the "Speaker N" fallback.
 */
export function speakerDisplayName(
  label: string,
  overrides: Record<string, string>,
  detectedName: string | null | undefined,
): string {
  if (overrides[label]) return overrides[label];
  if (detectedName) return detectedName;
  return speakerLabel(label);
}
