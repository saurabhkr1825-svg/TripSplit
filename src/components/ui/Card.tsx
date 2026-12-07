import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  interactive?: boolean;
}

export const Card: React.FC<CardProps> = ({
  children,
  className = '',
  onClick,
  interactive = false,
}) => {
  const base =
    'bg-white rounded-2xl border border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
  const hover =
    interactive || onClick
      ? 'transition-all duration-150 hover:border-[#CBD5E1] hover:shadow-[0_4px_12px_rgba(15,23,42,0.06)] cursor-pointer'
      : '';

  if (onClick) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
        className={`${base} ${hover} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B5BDB] ${className}`}
      >
        {children}
      </div>
    );
  }

  return <div className={`${base} ${hover} ${className}`}>{children}</div>;
};
