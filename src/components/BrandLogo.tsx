interface BrandLogoProps {
  size?: 'sm' | 'md';
  showWordmark?: boolean;
  variant?: 'default' | 'inverted';
}

/**
 * Logo original NokaPharma adapté pour fonds clairs et barre latérale vert sapin.
 */
export function BrandLogo({
  size = 'md',
  showWordmark = true,
  variant = 'default',
}: BrandLogoProps) {
  const iconDim = size === 'sm' ? 28 : 34;
  const isInverted = variant === 'inverted';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        width={iconDim}
        height={iconDim}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          width="40"
          height="40"
          rx="11"
          fill={isInverted ? '#D9F976' : '#052E2B'}
        />
        <path
          d="M17.5 8.5C17.5 7.94772 17.9477 7.5 18.5 7.5H21.5C22.0523 7.5 22.5 7.94772 22.5 8.5V17.5H31.5C32.0523 17.5 32.5 17.9477 32.5 18.5V21.5C32.5 22.0523 32.0523 22.5 31.5 22.5H22.5V31.5C22.5 32.0523 22.0523 32.5 21.5 32.5H18.5C17.9477 32.5 17.5 32.0523 17.5 31.5V22.5H8.5C7.94772 22.5 7.5 22.0523 7.5 21.5V18.5C7.5 17.9477 7.94772 17.5 8.5 17.5H17.5V8.5Z"
          fill={isInverted ? '#052E2B' : '#FFFFFF'}
        />
        <path
          d="M14.5 25.5C14.5 20.5 19 15 25.5 14.5C25 21 19.5 25.5 14.5 25.5Z"
          fill={isInverted ? '#D9F976' : '#052E2B'}
        />
        <circle cx="24.2" cy="15.8" r="2.2" fill={isInverted ? '#FFFFFF' : '#D9F976'} />
      </svg>
      {showWordmark && (
        <span
          className={`font-display font-bold tracking-tight ${
            size === 'sm' ? 'text-[17px]' : 'text-[19px]'
          } ${isInverted ? 'text-white' : 'text-[#052E2B] dark:text-white'}`}
        >
          Noka
          <span className={isInverted ? 'text-[#D9F976]' : 'text-[#0D5C46] dark:text-[#D9F976]'}>
            Pharma
          </span>
        </span>
      )}
    </span>
  );
}
