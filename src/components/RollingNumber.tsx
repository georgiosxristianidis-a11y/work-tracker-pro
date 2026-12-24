import React from 'react';

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

const RollingDigit = React.memo(({ digit }: { digit: number }) => (
  <span className="inline-block relative overflow-hidden h-[1em] leading-[1em] align-baseline select-none">
    <span
      className="flex flex-col wt-rolling-digit"
      style={{ transform: `translate3d(0, -${digit * 10}%, 0)` }}
    >
      {DIGITS.map(n => <span key={n} className="h-[1em] flex items-center justify-center">{n}</span>)}
    </span>
  </span>
));
RollingDigit.displayName = 'RollingDigit';

export interface RollingNumberProps {
  value: string | number;
  className?: string;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
}

export const RollingNumber = React.memo(({ value, className = '', prefix, suffix }: RollingNumberProps) => {
  const str = String(value);
  const sepIndex = str.search(/[.,]/);
  const intLen = sepIndex === -1 ? str.length : sepIndex;
  return (
    <span className={`inline-flex items-baseline overflow-hidden ${className}`} aria-label={str}>
      {prefix}
      {str.split('').map((c, i) => {
        const key = i < intLen ? `int-${intLen - i}` : i === sepIndex ? 'sep' : `frac-${i - intLen}`;
        return (c >= '0' && c <= '9')
          ? <RollingDigit key={key} digit={parseInt(c, 10)} />
          : <span key={`${key}-${c}`} className="inline-block whitespace-pre">{c === ' ' ? '\u00A0' : c}</span>;
      })}
      {suffix}
    </span>
  );
});
RollingNumber.displayName = 'RollingNumber';
