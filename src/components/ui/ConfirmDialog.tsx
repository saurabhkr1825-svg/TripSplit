import React from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Button } from './Button';
import { Modal } from './Modal';

export const ConfirmDialog: React.FC = () => {
  const { confirmDialog, closeConfirm } = useApp();

  const isDanger = confirmDialog.variant === 'danger';

  return (
    <Modal
      open={confirmDialog.open}
      onClose={closeConfirm}
      title={confirmDialog.title}
      maxWidth="sm"
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3">
          <div
            className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
              isDanger
                ? 'bg-[#FFF1F2] text-[#E11D48]'
                : 'bg-[#EDF2FF] text-[#3B5BDB]'
            }`}
          >
            {isDanger ? (
              <AlertTriangle className="h-5 w-5" />
            ) : (
              <CheckCircle2 className="h-5 w-5" />
            )}
          </div>
          <p className="text-sm text-[#475569] leading-relaxed pt-0.5">
            {confirmDialog.description}
          </p>
        </div>
        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E2E8F0]">
          <Button variant="secondary" onClick={closeConfirm}>
            Cancel
          </Button>
          <Button
            variant={isDanger ? 'danger' : 'primary'}
            onClick={() => {
              confirmDialog.onConfirm();
              closeConfirm();
            }}
          >
            {confirmDialog.confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
