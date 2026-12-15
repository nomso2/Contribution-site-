import { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';

interface ResilientImageProps {
  src: string;
  alt: string;
  title?: string;
  className?: string;
}

export function ResilientImage({
  src,
  alt,
  title,
  className = '',
}: ResilientImageProps) {
  const [hasError, setHasError] = useState(false);

  if (hasError || !src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F4F4F5] via-[#FAFAFA] to-[#E4E4E7] text-[#52525B] p-6 text-center ${className}`}
      >
        <UtensilsCrossed
          className="w-7 h-7 text-[#D97706] mb-2.5 stroke-[1.5]"
          aria-hidden="true"
        />
        <p className="font-display text-sm font-medium text-[#18181B]">
          {title || alt}
        </p>
        <p className="text-xs text-[#71717A] mt-1">Fresh from Nomso’s Menu</p>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setHasError(true)}
      className={className}
    />
  );
}
