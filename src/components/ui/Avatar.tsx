import React from 'react';
import { Member } from '../../types';

interface AvatarProps {
  member: Pick<Member, 'name' | 'avatarColor' | 'avatarText'>;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  ring?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-9 w-9 text-xs',
  lg: 'h-11 w-11 text-sm',
};

export const Avatar: React.FC<AvatarProps> = ({
  member,
  size = 'md',
  ring = false,
  className = '',
}) => {
  return (
    <span
      title={member.name}
      aria-label={member.name}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none ${
        SIZE_CLASSES[size]
      } ${ring ? 'ring-2 ring-white' : ''} ${className}`}
      style={{ backgroundColor: member.avatarColor }}
    >
      {member.avatarText}
    </span>
  );
};

export const AvatarStack: React.FC<{
  members: Member[];
  max?: number;
  size?: 'xs' | 'sm' | 'md';
}> = ({ members, max = 4, size = 'sm' }) => {
  const visible = members.slice(0, max);
  const overflow = members.length - max;
  return (
    <div className="flex items-center -space-x-1">
      {visible.map((m) => (
        <Avatar key={m.id} member={m} size={size} ring />
      ))}
      {overflow > 0 && (
        <span
          className={`inline-flex items-center justify-center rounded-full bg-[#E2E8F0] text-[#475569] font-semibold ring-2 ring-white ${SIZE_CLASSES[size]}`}
        >
          +{overflow}
        </span>
      )}
    </div>
  );
};
