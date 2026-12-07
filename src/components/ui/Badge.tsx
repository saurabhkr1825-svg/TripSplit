import React from 'react';

type BadgeVariant =
  | 'neutral'
  | 'indigo'
  | 'emerald'
  | 'rose'
  | 'amber'
  | 'sky';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]',
  indigo: 'bg-[#EDF2FF] text-[#3B5BDB] border-[#DBE4FF]',
  emerald: 'bg-[#ECFDF5] text-[#059669] border-[#D1FAE5]',
  rose: 'bg-[#FFF1F2] text-[#E11D48] border-[#FFE4E6]',
  amber: 'bg-[#FFFBEB] text-[#D97706] border-[#FEF3C7]',
  sky: 'bg-[#F0F9FF] text-[#0284C7] border-[#E0F2FE]',
};

export const Badge: React.FC<{
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}> = ({ children, variant = 'neutral', className = '' }) => {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {children}
    </span>
  );
};
