import { describe, expect, it } from 'vitest';
import { responsiveImage, HERO_SIZES } from '@/lib/responsive-image.shared.mjs';

describe('responsive public images', () => {
  it('preserves signed, local and unsupported storage URLs verbatim', () => {
    for (const src of ['/assets/logo.webp', 'https://project.supabase.co/storage/v1/object/sign/photos/x?token=abc', 'https://example.com/image.jpg']) {
      expect(responsiveImage(src)).toEqual({ src });
    }
  });
  it('uses the same candidates for HTML preload and first slide', () => {
    const src = 'https://images.unsplash.com/photo-123?auto=format&w=1920&q=80';
    const image = responsiveImage(src, HERO_SIZES);
    expect(image.sizes).toBe(HERO_SIZES);
    expect(image.srcSet).toContain(`${image.src} 960w`);
    expect(image.srcSet).toContain('w=360');
    expect(image.srcSet).not.toContain('w=1920');
  });
  it('bounds thumbnails and retains existing cropping', () => {
    const image = responsiveImage('https://images.pexels.com/photos/1/a.jpeg?fit=crop', '160px', 480);
    expect(image.srcSet).not.toContain('960w');
    expect(image.src).toContain('fit=crop');
    expect(image.src).toContain('fm=webp');
  });
});
