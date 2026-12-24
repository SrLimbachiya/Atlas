/** Atlas Brand Icon — unified across PWA app icon, sidebar, login screen & chat */

import { cn } from '@/lib/utils';

interface AtlasLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AtlasLogoProps['size']>, string> = {
  xs: 'h-6 w-6 rounded-md',
  sm: 'h-8 w-8 rounded-lg',
  md: 'h-10 w-10 rounded-xl',
  lg: 'h-12 w-12 rounded-2xl',
  xl: 'h-16 w-16 rounded-2xl',
};

export function AtlasLogo({ size = 'sm', className }: AtlasLogoProps) {
  return (
    <img
      src="/icons/icon-192.png"
      alt="Atlas"
      width={64}
      height={64}
      className={cn(
        'shrink-0 object-cover select-none shadow-sm ring-1 ring-black/10 dark:ring-white/15',
        SIZE_CLASSES[size],
        className
      )}
    />
  );
}
