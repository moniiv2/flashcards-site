import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useToast } from '../context/ToastContext.tsx';
import { Icon } from './Icon.tsx';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { showToast } = useToast();
  const [showIOSGuide, setShowIOSGuide] = useState<boolean>(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        className={compact ? 'nav-pill' : 'btn'}
        onClick={() => {
          void install().then((accepted) => {
            if (accepted) {
              showToast('FlashLearn! installed to your device.', 'success');
            }
          });
        }}
      >
        <Icon name="download" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          className={compact ? 'nav-pill' : 'btn btn-secondary'}
          onClick={() => setShowIOSGuide(true)}
        >
          <Icon name="download" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Install on iPhone or iPad">
            <div className="modal-card">
              <h3>Install FlashLearn! on iPhone / iPad</h3>
              <ol>
                <li>Tap the <strong>Share</strong> button in your Safari toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
              </ol>
              <div className="actions-row actions-row--end">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setShowIOSGuide(false)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
