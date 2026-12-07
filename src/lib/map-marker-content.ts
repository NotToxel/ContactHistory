import { clusterPortraitLayout, type GroupStyle, type MapAddress } from './contact-map';

type MarkerStyle = 'faces' | 'names' | 'pins';
type RowColour = (row: MapAddress) => string;

export function mapInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function addPortrait(element: HTMLElement, row: MapAddress, eager = false) {
  const initials = document.createElement('span');
  initials.textContent = mapInitials(row.display_name);
  initials.setAttribute('aria-hidden', 'true');
  element.append(initials);
  if (!row.avatar?.startsWith('data:image/')) return;
  const image = document.createElement('img');
  image.alt = '';
  image.loading = eager ? 'eager' : 'lazy';
  image.decoding = 'async';
  image.addEventListener('error', () => image.remove(), { once: true });
  image.src = row.avatar;
  element.append(image);
}

export function markerVisualMatches(before: MapAddress, after: MapAddress) {
  return (
    before.display_name === after.display_name &&
    before.address === after.address &&
    before.avatar === after.avatar &&
    before.location?.latitude === after.location?.latitude &&
    before.location?.longitude === after.location?.longitude
  );
}

export function contactMarkerContent(row: MapAddress, style: MarkerStyle, color: string) {
  const element = document.createElement('div');
  element.className = `contact-map-marker ${style}`;
  element.style.setProperty('--marker-color', color);
  if (style === 'faces') addPortrait(element, row);
  else if (style === 'names') {
    const name = document.createElement('span');
    name.textContent = row.display_name;
    element.append(name);
  }
  return element;
}

function distinctPeople(rows: MapAddress[]) {
  return [...new Map(rows.map((row) => [row.resource_name, row])).values()].sort((a, b) =>
    a.resource_name.localeCompare(b.resource_name),
  );
}

export function groupMarkerContent(
  rows: MapAddress[],
  markerStyle: MarkerStyle,
  groupStyle: GroupStyle,
  color: RowColour,
  key: string,
  selected: boolean,
) {
  const people = distinctPeople(rows);
  if (people.length === 1) {
    const row = people[0];
    const element = document.createElement('div');
    element.className = 'contact-map-single-person';
    element.setAttribute('aria-label', row.display_name);
    element.append(contactMarkerContent(row, markerStyle, color(row)));
    return element;
  }
  const preview = clusterPortraitLayout(
    people.length,
    markerStyle === 'faces' ? groupStyle : 'number',
  );
  const element = document.createElement('div');
  element.className = `contact-map-cluster ${preview.className}`;
  element.classList.toggle('is-selected', selected);
  element.dataset.groupKey = key;
  element.setAttribute('aria-label', `${people.length} contacts. Select to explore this group.`);
  if (preview.count > 0) {
    const portraits = document.createElement('div');
    portraits.className = 'map-cluster-portraits';
    portraits.style.setProperty('--preview-count', String(preview.count));
    portraits.dataset.count = String(preview.count);
    people.slice(0, preview.count).forEach((row, index) => {
      const face = document.createElement('span');
      face.className = 'map-cluster-face';
      face.style.setProperty('--face-index', String(index));
      face.style.setProperty('--marker-color', color(row));
      addPortrait(face, row);
      portraits.append(face);
    });
    element.append(portraits);
  }
  const badge = document.createElement('span');
  badge.className = 'map-cluster-count';
  badge.textContent = preview.badge;
  element.append(badge);
  return element;
}

export function groupMarkerKey(rows: MapAddress[], rowId: (row: MapAddress) => string) {
  return JSON.stringify(rows.map(rowId).sort());
}

export function highlightGroupMarker(host: HTMLElement, key: string) {
  host.querySelector('.contact-map-cluster.is-selected')?.classList.remove('is-selected');
  if (key) {
    host
      .querySelector(`.contact-map-cluster[data-group-key="${CSS.escape(key)}"]`)
      ?.classList.add('is-selected');
  }
}

export function groupPopupContent(
  rows: MapAddress[],
  color: RowColour,
  choose: (row: MapAddress) => void,
  viewAll: () => void,
  close: () => void,
  mapWidth: number,
) {
  const people = distinctPeople(rows).sort((a, b) => a.display_name.localeCompare(b.display_name));
  const popup = document.createElement('section');
  popup.className = 'map-group-popup';
  popup.style.width = `${Math.min(340, Math.max(1, mapWidth - 40))}px`;
  const header = document.createElement('header');
  const title = document.createElement('strong');
  title.textContent = 'Contacts here';
  popup.setAttribute('aria-label', title.textContent);
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'map-group-popup-close';
  closeButton.setAttribute('aria-label', 'Close contacts popup');
  const icon = document.createElement('span');
  icon.className = 'material-symbols-outlined';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = 'close';
  closeButton.append(icon);
  closeButton.onclick = close;
  header.append(title, closeButton);
  popup.append(header);
  const list = document.createElement('ul');
  const shown = people.slice(0, 6);
  list.style.setProperty('--preview-columns', String(Math.min(3, shown.length)));
  shown.forEach((row) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', `Open ${row.display_name}`);
    button.title = row.display_name;
    button.onclick = () => choose(row);
    const avatar = document.createElement('span');
    avatar.className = 'map-group-popup-avatar';
    avatar.style.setProperty('--marker-color', color(row));
    addPortrait(avatar, row, true);
    const name = document.createElement('span');
    name.className = 'map-group-popup-name';
    name.textContent = row.display_name;
    button.append(avatar, name);
    item.append(button);
    list.append(item);
  });
  popup.append(list);
  const footer = document.createElement('footer');
  if (people.length > shown.length) {
    const more = document.createElement('span');
    more.className = 'map-group-popup-more';
    more.textContent = `+${people.length - shown.length} more`;
    more.setAttribute('aria-hidden', 'true');
    footer.append(more);
  }
  const showAll = document.createElement('button');
  showAll.type = 'button';
  showAll.className = 'map-group-popup-view-all';
  showAll.textContent = `View all ${people.length} contacts`;
  showAll.onclick = viewAll;
  footer.append(showAll);
  popup.append(footer);
  popup.onkeydown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  return popup;
}
