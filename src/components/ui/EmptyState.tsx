import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  children?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  children,
}) => {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-6 rounded-2xl border border-dashed border-[#CBD5E1] bg-white">
      <div className="h-12 w-12 rounded-xl bg-[#F1F5F9] text-[#475569] flex items-center justify-center mb-3">
        {icon}
      </div>
      <h3 className="text-base font-semibold text-[#0F172A]">{title}</h3>
      <p className="text-sm text-[#475569] max-w-md mt-1 mb-5 leading-relaxed">
        {description}
      </p>
      {((actionLabel && onAction) ||
        (secondaryActionLabel && onSecondaryAction)) && (
        <div className="flex items-center justify-center gap-2.5 flex-wrap">
          {actionLabel && onAction && (
            <Button variant="primary" size="sm" onClick={onAction}>
              {actionLabel}
            </Button>
          )}
          {secondaryActionLabel && onSecondaryAction && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onSecondaryAction}
            >
              {secondaryActionLabel}
            </Button>
          )}
        </div>
      )}
      {children && <div className="w-full mt-6">{children}</div>}
    </div>
  );
};

interface WorkspaceErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

export const WorkspaceErrorState: React.FC<WorkspaceErrorStateProps> = ({
  title = 'Unable to load workspace data',
  message,
  onRetry,
  retrying = false,
  secondaryLabel,
  onSecondary,
}) => {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center text-center py-10 px-6 rounded-2xl border border-[#FFE4E6] bg-white space-y-3"
    >
      <div className="h-11 w-11 rounded-xl bg-[#FFF1F2] text-[#E11D48] flex items-center justify-center">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className="text-base font-bold text-[#0F172A]">{title}</h3>
        <p className="text-xs text-[#64748B] leading-relaxed">{message}</p>
      </div>
      <div className="flex items-center gap-2.5 flex-wrap pt-1">
        {onRetry && (
          <Button
            variant="primary"
            size="sm"
            onClick={onRetry}
            disabled={retrying}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
            {retrying ? 'Retrying…' : 'Retry'}
          </Button>
        )}
        {secondaryLabel && onSecondary && (
          <Button variant="secondary" size="sm" onClick={onSecondary}>
            {secondaryLabel}
          </Button>
        )}
      </div>
    </div>
  );
};
