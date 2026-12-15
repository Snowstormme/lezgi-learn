import { cn } from '@/lib/utils';

interface LezgiBrandIconProps {
  /**
   * 'sm' (38x38) for top navbar header
   * 'md' (52x52) for auth/cards
   * 'lg' (60x60) for lesson exercise dialogue bubbles
   */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<LezgiBrandIconProps['size']>, string> = {
  sm: 'h-9 w-9',
  md: 'h-12 w-12',
  lg: 'h-14 w-14',
};

/**
 * Lezgica — 3D Sumakh & Mount Shalbuzdag brand emblem.
 */
export function LezgiBrandIcon({
  size = 'md',
  className,
}: LezgiBrandIconProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'relative flex shrink-0 items-center justify-center select-none',
        SIZE_CLASSES[size],
        className
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/brand/lezgica-icon.webp"
        alt=""
        className="h-full w-full rounded-[22%] object-contain drop-shadow-[0_2px_5px_rgba(0,0,0,0.4)]"
      />
    </div>
  );
}
