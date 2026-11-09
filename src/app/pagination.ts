export const CHANGE_PAGE_SIZE = 50;

export function pageRange(total: number, requestedPage: number, size = CHANGE_PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.max(0, Math.min(pages - 1, requestedPage));
  return { page, pages, start: page * size, end: Math.min(total, (page + 1) * size) };
}
