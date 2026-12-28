import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  X,
  Trash2,
  Check,
  Volume2,
  VolumeX,
  Wifi,
  Gamepad2,
  AlertTriangle,
} from 'lucide-react';
import {
  APP_BUILD,
  APP_VERSION,
  triggerHapticImpact,
  triggerHapticNotification,
} from '../native/mobileBridge';
import {
  deleteOnlineAccount,
  formatFirebaseAuthError,
  isRequiresRecentLoginError,
  reauthenticateOnlineEmail,
} from '../lib/firebase';

export interface AboutPrivacyModalProps {
  onClose: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  onResetLocalData: () => void;
  onlineUser: {
    uid: string;
    email: string | null;
    isAnonymous: boolean;
  } | null;
  onOnlineAccountDeleted?: () => void;
}

export const AboutPrivacyModal: React.FC<AboutPrivacyModalProps> = ({
  onClose,
  isMuted,
  onToggleMute,
  onResetLocalData,
  onlineUser,
  onOnlineAccountDeleted,
}) => {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetComplete, setResetComplete] = useState(false);

  const [confirmingDeleteAccount, setConfirmingDeleteAccount] = useState(false);
  const [needsReauthPassword, setNeedsReauthPassword] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [accountMessage, setAccountMessage] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleResetLocal = () => {
    if (resetComplete) return;
    if (!confirmingReset) {
      triggerHapticImpact('light');
      setConfirmingReset(true);
      return;
    }
    onResetLocalData();
    triggerHapticNotification('warning');
    setConfirmingReset(false);
    setResetComplete(true);
  };

  const handleDeleteAccount = async () => {
    if (!onlineUser) return;
    if (!confirmingDeleteAccount) {
      triggerHapticImpact('light');
      setConfirmingDeleteAccount(true);
      setAccountError(null);
      return;
    }

    setDeletingAccount(true);
    setAccountError(null);
    try {
      if (needsReauthPassword && onlineUser.email) {
        await reauthenticateOnlineEmail(reauthPassword);
      }
      await deleteOnlineAccount();
      triggerHapticNotification('warning');
      setConfirmingDeleteAccount(false);
      setNeedsReauthPassword(false);
      setReauthPassword('');
      setAccountMessage('Your online account and profile have been permanently deleted.');
      onOnlineAccountDeleted?.();
    } catch (err) {
      if (isRequiresRecentLoginError(err) && onlineUser.email) {
        setNeedsReauthPassword(true);
        setAccountError('Enter your password below to confirm permanent account deletion.');
      } else {
        setAccountError(formatFirebaseAuthError(err));
      }
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="safe-area-modal fixed inset-0 z-[200] flex items-center justify-center bg-[#1A252F]/80 backdrop-blur-md">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-privacy-title"
        className="safe-area-dialog bg-[#FFF9F2] border-4 border-[#2C3E50] rounded-3xl w-full max-w-none sm:max-w-xl shadow-[8px_8px_0px_#2C3E50] text-[#2C3E50] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between border-b-2 border-[#2C3E50]/15 bg-white px-4 py-3.5 sm:px-5 sm:py-4 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#4ECDC4] border-2 border-[#2C3E50] shadow-[2px_2px_0px_#2C3E50] flex items-center justify-center text-white shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="about-privacy-title"
                className="font-display text-base sm:text-lg font-bold tracking-tight truncate"
              >
                About &amp; Privacy
              </h2>
              <p className="text-[11px] font-semibold text-slate-500 truncate">
                Tiered Tactics · Version {APP_VERSION} (Build {APP_BUILD})
              </p>
            </div>
          </div>
          <button
            id="btn-close-about-privacy"
            type="button"
            onClick={onClose}
            aria-label="Close about and privacy"
            className="shrink-0 p-2 rounded-xl border-2 border-[#2C3E50]/20 hover:bg-slate-100 text-[#2C3E50]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto touch-pan-y overscroll-contain p-4 sm:p-5 flex flex-col gap-3 text-xs leading-relaxed">
          <div className="rounded-2xl bg-[#E6FAF8] border-2 border-[#4ECDC4] p-3.5">
            <div className="flex items-center gap-2 font-black text-[#1A535C] text-xs uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Offline-First &amp; Zero Cross-App Tracking</span>
            </div>
            <p className="mt-1.5 text-slate-700 font-medium">
              Tiered Tactics plays completely offline in Solo vs Bot and 2-Player Pass &amp; Play
              modes with no account required. The app includes zero ads, zero third-party analytics,
              and zero cross-app tracking (<code>NSPrivacyTracking = false</code>).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-2xl bg-white border-2 border-[#2C3E50]/15 p-3.5">
              <div className="flex items-center gap-1.5 font-black text-[#2C3E50]">
                <Gamepad2 className="w-4 h-4 text-[#FF6B6B] shrink-0" />
                <span>How to Play</span>
              </div>
              <p className="mt-1.5 text-slate-600 font-medium">
                Answer science trivia cards to climb the 3D stepped podium. Reach the top tier first
                to win! Answer bonus challenges on your opponent&apos;s turn to earn Slide, Freeze,
                and +2 Level power-ups.
              </p>
            </div>

            <div className="rounded-2xl bg-white border-2 border-[#2C3E50]/15 p-3.5">
              <div className="flex items-center gap-1.5 font-black text-[#2C3E50]">
                <Wifi className="w-4 h-4 text-[#4ECDC4] shrink-0" />
                <span>Optional Online Rooms</span>
              </div>
              <p className="mt-1.5 text-slate-600 font-medium">
                If you opt into Online Rooms, your chosen display name, anonymous or email user ID,
                and active room state sync through Firebase Firestore solely to power real-time
                matches.
              </p>
            </div>
          </div>

          {/* Sound Control */}
          <div className="rounded-2xl bg-white border-2 border-[#2C3E50]/15 p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-black text-[#2C3E50]">Sound Effects</div>
              <div className="text-[11px] text-slate-500 font-medium">
                Audio respects your device&apos;s hardware Silent switch and pauses in the background.
              </div>
            </div>
            <button
              id="btn-about-toggle-sound"
              type="button"
              onClick={onToggleMute}
              className={`shrink-0 px-3.5 py-2 rounded-xl border-2 border-[#2C3E50] font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-[2px_2px_0px_#2C3E50] active:translate-y-0.5 active:shadow-none transition-all ${
                isMuted ? 'bg-slate-200 text-slate-700' : 'bg-[#FFE66D] text-[#2C3E50]'
              }`}
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span>{isMuted ? 'Muted' : 'Sound On'}</span>
            </button>
          </div>

          {/* Local Data Reset */}
          <div className="rounded-2xl bg-white border-2 border-[#2C3E50]/15 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="font-black text-[#2C3E50]">Reset Local Profile &amp; Preferences</div>
              <div className="text-[11px] text-slate-500 font-medium">
                {resetComplete
                  ? 'Local player names, subject selection, and audio preferences were reset.'
                  : confirmingReset
                    ? 'Tap Confirm Reset to clear saved names and local preferences on this device.'
                    : 'Clear locally stored player names and preferences saved on this device.'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {confirmingReset && (
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs"
                >
                  Cancel
                </button>
              )}
              <button
                id="btn-reset-local-data"
                type="button"
                disabled={resetComplete}
                onClick={handleResetLocal}
                className={`px-3 py-1.5 rounded-xl font-black text-xs uppercase tracking-wider flex items-center gap-1.5 border-2 border-[#2C3E50] transition-colors ${
                  confirmingReset
                    ? 'bg-[#FF6B6B] text-white'
                    : resetComplete
                      ? 'bg-[#4ECDC4] text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-[#2C3E50]'
                }`}
              >
                {resetComplete ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Reset Done</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{confirmingReset ? 'Confirm Reset' : 'Reset Data'}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Online Account Deletion (Guideline 5.1.1(v) & Play Data Deletion) */}
          {onlineUser && (
            <div className="rounded-2xl bg-red-50 border-2 border-[#FF6B6B] p-3.5 flex flex-col gap-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-black text-[#B91C1C]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Delete Online Account</span>
                  </div>
                  <div className="text-[11px] text-red-900/80 font-medium">
                    Signed in as{' '}
                    <strong>{onlineUser.email || (onlineUser.isAnonymous ? 'Online Guest' : 'Player')}</strong>.
                    Permanently removes your online profile and account credentials.
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {confirmingDeleteAccount && (
                    <button
                      type="button"
                      disabled={deletingAccount}
                      onClick={() => {
                        setConfirmingDeleteAccount(false);
                        setNeedsReauthPassword(false);
                        setAccountError(null);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    id="btn-delete-online-account"
                    type="button"
                    disabled={deletingAccount}
                    onClick={() => void handleDeleteAccount()}
                    className="px-3 py-1.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider border-2 border-[#2C3E50] flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {deletingAccount
                        ? 'Deleting...'
                        : confirmingDeleteAccount
                          ? 'Confirm Delete'
                          : 'Delete Account'}
                    </span>
                  </button>
                </div>
              </div>

              {needsReauthPassword && (
                <input
                  type="password"
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  placeholder="Enter your account password"
                  className="w-full rounded-xl border-2 border-red-300 bg-white px-3 py-2 text-xs font-bold text-[#2C3E50] focus:outline-none focus:border-[#2C3E50]"
                />
              )}
              {accountError && (
                <p className="text-[11px] font-bold text-[#B91C1C]">{accountError}</p>
              )}
            </div>
          )}

          {accountMessage && (
            <div className="rounded-xl bg-emerald-50 border-2 border-emerald-400 px-3 py-2 text-xs font-bold text-emerald-800">
              {accountMessage}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-between border-t-2 border-[#2C3E50]/15 bg-white px-4 py-3 sm:px-5 gap-3">
          <span className="text-[11px] font-bold text-slate-400">
            Tiered Tactics · 3D Science Trivia
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-[#4ECDC4] hover:bg-[#3BA9A2] text-white border-2 border-[#2C3E50] shadow-[2px_2px_0px_#2C3E50] active:translate-y-0.5 active:shadow-none font-black text-xs uppercase tracking-wider"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
