import { forwardRef, useState, type ImgHTMLAttributes } from 'react';
import { motion } from 'framer-motion';
import { responsiveImage } from '@/lib/responsive-image.shared.mjs';

type Props = ImgHTMLAttributes<HTMLImageElement> & { maxWidth?: number };
export const OptimizedImage = forwardRef<HTMLImageElement, Props>(function OptimizedImage(
  { src, sizes, maxWidth, loading = 'lazy', decoding = 'async', onError, ...props }, ref,
) {
  const [failedSource, setFailedSource] = useState<string>();
  const failed = failedSource === src;
  return <img {...props} {...(failed ? { src: '/playturf-logo.webp' } : responsiveImage(src, sizes, maxWidth))}
    ref={ref} loading={loading} decoding={decoding}
    onError={event => { if (!failed) setFailedSource(src); onError?.(event); }} />;
});
export const MotionImage = motion.create(OptimizedImage);
