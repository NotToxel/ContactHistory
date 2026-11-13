import { expect, test } from 'bun:test';
import {
  photoHistoryFrames,
  photoHistoryLabel,
  type PhotoHistoryEntry,
} from '../src/lib/photo-history';

const frame = (
  id: string,
  source_kind: PhotoHistoryEntry['source_kind'],
  status: PhotoHistoryEntry['status'],
): PhotoHistoryEntry => ({
  id,
  source_kind,
  status,
  first_sequence: 1,
  last_sequence: 1,
  first_seen: '2026-11-01T00:00:00Z',
  last_seen: '2026-11-01T00:00:00Z',
  observations: 1,
  source_url: '',
  sha256: null,
  thumbnail_data_url: null,
});

test('source filtering retains observation gaps without showing another source’s photos', () => {
  const entries = [
    frame('a', 'contact', 'available'),
    frame('b', 'profile', 'available'),
    frame('c', 'none', 'none'),
  ];
  expect(photoHistoryFrames(entries, 'contact', true).map((item) => item.id)).toEqual(['a', 'c']);
  expect(entries).toHaveLength(3);
});

test('preserved-only filtering excludes unavailable and generated images even when URLs exist', () => {
  const entries = [
    frame('a', 'contact', 'available'),
    frame('b', 'contact', 'unavailable'),
    frame('c', 'contact', 'generated'),
  ];
  expect(photoHistoryFrames(entries, 'all', false).map((item) => item.id)).toEqual(['a']);
});

test('labels distinguish generated avatars, absent archives and Google profiles', () => {
  expect(photoHistoryLabel(frame('a', 'profile', 'generated'))).toBe('Generated avatar');
  expect(photoHistoryLabel(frame('b', 'none', 'none'))).toBe('No archived photo');
  expect(photoHistoryLabel(frame('c', 'profile', 'available'))).toBe('Google profile photo');
});

test('generated avatars never appear, including with gaps enabled and preserved thumbnails', () => {
  const generated = {
    ...frame('generated', 'profile', 'generated'),
    thumbnail_data_url: 'data:image/png;base64,placeholder',
  };
  const entries = [
    frame('photo', 'profile', 'available'),
    generated,
    frame('missing', 'profile', 'unavailable'),
    frame('gap', 'none', 'none'),
  ];
  expect(photoHistoryFrames(entries, 'all', true).map((item) => item.id)).toEqual([
    'photo',
    'missing',
    'gap',
  ]);
  expect(photoHistoryFrames(entries, 'profile', true).map((item) => item.id)).toEqual([
    'photo',
    'missing',
    'gap',
  ]);
  expect(photoHistoryFrames([generated], 'all', true)).toEqual([]);
});
