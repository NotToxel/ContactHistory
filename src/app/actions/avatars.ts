import { GOOGLE_AVATAR_COLORS } from '../configuration';
import { type Contact, type MediaView } from '../../lib/ipc';
import type { AppModel } from '../model.svelte';
// Contact Parsing Helpers
export function getDisplayName(
  this: Pick<AppModel, 'getPrimaryEmail' | 'getPrimaryPhone'>,
  c: Contact,
): string {
  if (c.display_name && c.display_name.trim()) return c.display_name.trim();
  const payload = c.payload || {};
  const names = (payload.names as Array<any>) || [];
  if (names[0]?.displayName) return names[0].displayName;
  const email = this.getPrimaryEmail(payload);
  if (email) return email;
  const phone = this.getPrimaryPhone(payload);
  if (phone) return phone;
  return 'Unknown';
}

export function computeAvatarColor(name: string): string {
  if (!name) return GOOGLE_AVATAR_COLORS[0];
  const char = name.trim().charAt(0).toUpperCase();
  const code = char.charCodeAt(0);
  return GOOGLE_AVATAR_COLORS[code % GOOGLE_AVATAR_COLORS.length];
}

export function getAvatarColor(this: Pick<AppModel, 'GOOGLE_AVATAR_COLORS'>, name: string): string {
  return computeAvatarColor(name);
}

export function getAvatarInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  return trimmed.charAt(0).toUpperCase();
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/[\s@._-]+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
}

export function getPhotoUrl(payload: Record<string, unknown>): string {
  if (!payload) return '';
  const photos = (payload.photos as Array<any>) || [];
  if (!photos.length) return '';
  // Priority 1: User explicitly set contact photo (source.type === 'CONTACT' or url has /contacts/)
  const contactPhoto = photos.find((p) => {
    if (!p || p.default || !p.url) return false;
    const sourceType = p.metadata?.source?.type || p.source?.type;
    return sourceType === 'CONTACT' || p.url.includes('/contacts/');
  });
  if (contactPhoto?.url) return contactPhoto.url;
  // Priority 2: Primary non-profile photo
  const primaryNonProfile = photos.find((p) => {
    if (!p || p.default || !p.url) return false;
    const sourceType = p.metadata?.source?.type || p.source?.type;
    return (
      (p.metadata?.primary || p.primary) &&
      sourceType !== 'PROFILE' &&
      sourceType !== 'DOMAIN_PROFILE' &&
      !p.url.includes('/a/') &&
      !p.url.includes('/a-/')
    );
  });
  if (primaryNonProfile?.url) return primaryNonProfile.url;
  // Priority 3: Any non-default photo that is not an account profile picture
  const nonProfile = photos.find((p) => {
    if (!p || p.default || !p.url) return false;
    const sourceType = p.metadata?.source?.type || p.source?.type;
    return (
      sourceType !== 'PROFILE' &&
      sourceType !== 'DOMAIN_PROFILE' &&
      !p.url.includes('/a/') &&
      !p.url.includes('/a-/')
    );
  });
  if (nonProfile?.url) return nonProfile.url;
  // Priority 4: Fall back to Google profile photo
  const anyNonDefault = photos.find((p) => p && !p.default && p.url);
  if (anyNonDefault?.url) return anyNonDefault.url;
  return photos[0]?.url || '';
}

export function getAvatarSource(
  this: Pick<AppModel, 'avatarMap' | 'detail' | 'getPhotoUrl' | 'previewSequence' | 'selectedPhotoUrl'>,
  c: Contact,
  mediaList: MediaView[] = [],
): string {
  const isDetail = c === this.detail;
  const preferredUrl = (isDetail && this.selectedPhotoUrl) || this.getPhotoUrl(c.payload);
  const exactPhoto = mediaList.find((media) => media.source_url === preferredUrl && media.data_url);
  if (exactPhoto?.data_url) return exactPhoto.data_url;
  if (preferredUrl.startsWith('data:image/')) return preferredUrl;
  const snapshotAvatar = isDetail && this.previewSequence !== null ? '' : this.avatarMap[c.resource_name];
  return snapshotAvatar || (isDetail && mediaList.find((media) => media.data_url)?.data_url) || '';
}
