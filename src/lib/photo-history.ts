import { invoke } from '@tauri-apps/api/core';

export type PhotoHistoryEntry = {
  id: string;
  first_sequence: number;
  last_sequence: number;
  first_seen: string;
  last_seen: string;
  observations: number;
  source_url: string;
  source_kind: 'contact' | 'profile' | 'other' | 'none';
  status: 'available' | 'unavailable' | 'generated' | 'none';
  sha256: string | null;
  thumbnail_data_url: string | null;
};

export const loadPhotoHistory = (accountId: string, resourceName: string) =>
  invoke<PhotoHistoryEntry[]>('contact_photo_history', { accountId, resourceName });

export function photoHistoryLabel(entry: PhotoHistoryEntry): string {
  if (entry.status === 'generated') return 'Generated avatar';
  if (entry.status === 'none') return 'No archived photo';
  if (entry.source_kind === 'profile') return 'Google profile photo';
  if (entry.source_kind === 'contact') return 'Contact photo';
  return 'Archived photo';
}

export function photoHistoryFrames(
  entries: PhotoHistoryEntry[],
  source: string,
  showGaps: boolean,
) {
  return entries.filter(
    (entry) =>
      entry.status !== 'generated' &&
      (source === 'all' || entry.source_kind === source || entry.source_kind === 'none') &&
      (showGaps || entry.status === 'available'),
  );
}
