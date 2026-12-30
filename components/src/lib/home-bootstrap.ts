import type { Banner } from '@/data/seed';

export function readHomeBanners(): Banner[] | undefined {
  const element = document.getElementById('home-banners');
  if (!element) return undefined;
  try {
    const rows: unknown = JSON.parse(element.textContent || 'null');
    if (Array.isArray(rows) && rows.every(row => typeof row?.id === 'string' && typeof row?.image === 'string' && typeof row?.title === 'string')) return rows;
  } catch { /* A missing bootstrap falls back to the live public query. */ }
  return undefined;
}
