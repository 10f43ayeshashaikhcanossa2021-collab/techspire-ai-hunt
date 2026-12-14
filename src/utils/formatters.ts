import { Timestamp } from 'firebase/firestore';

export function formatFirestoreDate(value: Timestamp | Date | string | null | undefined): string {
  if (!value) {
    return 'Not yet synced';
  }
  let date: Date;
  if (value instanceof Timestamp) {
    date = value.toDate();
  } else if (value instanceof Date) {
    date = value;
  } else {
    date = new Date(value);
  }

  if (Number.isNaN(date.getTime())) {
    return 'Unavailable';
  }

  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) {
    return 'TS';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getFirstName(fullName: string): string {
  const cleaned = fullName.trim();
  if (!cleaned) {
    return 'there';
  }
  return cleaned.split(/\s+/)[0];
}
