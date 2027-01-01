import { useState } from 'react';
import { Package } from 'lucide-react';

interface ResilientImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function ResilientImage({
  src,
  alt,
  className = '',
  fallbackLabel,
}: ResilientImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#E6F2EE] text-[#0D5C46] dark:bg-[#132926] dark:text-[#D9F976] ${className}`}
        role="img"
        aria-label={alt}
      >
        <Package className="mb-2 h-8 w-8 opacity-70" />
        <span className="px-4 text-center text-xs font-medium text-[#0F1F1A]/80 dark:text-[#B8CFCA]">
          {fallbackLabel || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
