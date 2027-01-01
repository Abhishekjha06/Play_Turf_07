// Shared by the HTML renderer and React: preload and img must select identical URLs.
export const HERO_SIZES = '(min-width: 1703px) 1568px, (min-width: 1024px) calc(94vw - 32px), (min-width: 768px) 608px, (min-width: 480px) 448px, calc(100vw - 32px)';
export const CARD_SIZES = '(min-width: 1024px) 360px, (min-width: 768px) 296px, (min-width: 480px) 216px, (min-width: 360px) calc(50vw - 24px), calc(100vw - 32px)';

export function responsiveImage(src, sizes = CARD_SIZES, maxWidth = 1600) {
  if (!src) return { src: '/playturf-logo.webp' };
  let url;
  try { url = new URL(src); } catch { return { src }; }
  // Never modify signed URLs or assume paid Supabase transformations are enabled.
  if (url.protocol !== 'https:' || !['images.unsplash.com', 'images.pexels.com'].includes(url.hostname)) return { src };
  const widthUrl = width => {
    const next = new URL(url);
    next.searchParams.set('w', String(width));
    next.searchParams.set('q', width <= 768 ? '68' : '75');
    if (url.hostname === 'images.unsplash.com') next.searchParams.set('auto', 'format');
    else { next.searchParams.set('auto', 'compress'); next.searchParams.set('fm', 'webp'); }
    return next.href;
  };
  const widths = [...new Set([160, 240, 360, 480, 640, 672, 768, 960, 1280, maxWidth].filter(w => w <= maxWidth))].sort((a,b) => a-b);
  return { src: widthUrl(Math.min(960, maxWidth)), srcSet: widths.map(w => `${widthUrl(w)} ${w}w`).join(', '), sizes, crossOrigin: 'anonymous' };
}
