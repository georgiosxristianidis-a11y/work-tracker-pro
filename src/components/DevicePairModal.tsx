/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { QrCode, Scan, X, Smartphone, CheckCircle, RefreshCw, Share2, Database, Keyboard, Check } from 'lucide-react';
import { BrandedQRCode } from './BrandedQRCode';
import {
  normalizePairingCode,
  isPairingPayloadExpired,
  PairingPayload
} from '../lib/device-pairing';
import type { PreparedPairingSession } from '../hooks/useDevicePairing';

const QRScannerModal = React.lazy(() =>
  import('./QRScannerModal').then((m) => ({ default: m.QRScannerModal }))
);

interface DevicePairModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme?: 'light' | 'dark' | 'indigo';
  deviceId: string;
  localEntriesCount: number;
  incomingPayload?: PairingPayload | null;
  onApplyPairing: (payload: PairingPayload, mode: 'merge' | 'overwrite') => Promise<void>;
  onPreparePairing: () => Promise<PreparedPairingSession>;
  onSubscribeHost: (
    code: string,
    getPayload: () => PairingPayload | null,
    onPeerPaired: (deviceName: string) => void
  ) => () => void;
  onResolveCode: (code: string) => Promise<PairingPayload>;
  onExportBackup: () => Promise<void>;
  onBroadcastSuccess: (code: string) => Promise<void> | void;
  addToast: (msg: string, type?: 'info' | 'success' | 'error' | 'warning') => void;
  t?: (key: string) => string;
}

export const DevicePairModal: React.FC<DevicePairModalProps> = ({
  isOpen,
  onClose,
  theme = 'dark',
  deviceId,
  localEntriesCount,
  incomingPayload,
  onApplyPairing,
  onPreparePairing,
  onSubscribeHost,
  onResolveCode,
  onExportBackup,
  onBroadcastSuccess,
  addToast,
  t
}) => {
  const tr = t || ((k: string) => k);
  const [activeTab, setActiveTab] = useState<'show' | 'code'>('show');
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [pairingUrl, setPairingUrl] = useState<string>('');
  const [pairingCode, setPairingCode] = useState<string>('');
  const [pairingCreatedAt, setPairingCreatedAt] = useState<number>(Date.now());
  const [isGenerating, setIsGenerating] = useState(false);
  const [pendingPayload, setPendingPayload] = useState<PairingPayload | null>(
    incomingPayload && !isPairingPayloadExpired(incomingPayload) ? incomingPayload : null
  );
  useEffect(() => {
    if (incomingPayload && !isPairingPayloadExpired(incomingPayload)) setPendingPayload(incomingPayload);
  }, [incomingPayload]);
  const [isApplying, setIsApplying] = useState(false);
  const [isOverwriteArmed, setIsOverwriteArmed] = useState(false);
  useEffect(() => {
    setIsOverwriteArmed(false);
  }, [pendingPayload]);
  const [manualCodeInput, setManualCodeInput] = useState<string>('');
  const [isResolvingCode, setIsResolvingCode] = useState(false);
  const [isPairedSuccess, setIsPairedSuccess] = useState(false);
  const [connectedDeviceName, setConnectedDeviceName] = useState<string | null>(null);
  const activePayloadRef = useRef<PairingPayload | null>(null);

  const isDark = theme !== 'light';

  const generateUrl = React.useCallback(async () => {
    setIsGenerating(true);
    try {
      const session = await onPreparePairing();
      activePayloadRef.current = session.payload;
      setPairingCode(session.code);
      setPairingCreatedAt(session.createdAt);
      setPairingUrl(session.url);
    } catch (err) {
      console.error('Failed to generate pairing payload:', err);
    } finally {
      setIsGenerating(false);
    }
  }, [onPreparePairing]);

  // Realtime + BroadcastChannel listener for Host (delegated to hook)
  useEffect(() => {
    if (!isOpen || !pairingCode) return;
    return onSubscribeHost(
      pairingCode,
      () => activePayloadRef.current,
      (peerName) => {
        setConnectedDeviceName(peerName);
        setIsPairedSuccess(true);
      }
    );
  }, [isOpen, pairingCode, onSubscribeHost]);

  // Generate pairing URL whenever the modal opens
  useEffect(() => {
    if (!isOpen) return;
    generateUrl();
  }, [isOpen, generateUrl]);

  const handleShareBackup = async () => {
    await onExportBackup();
  };

  const handleScanSuccess = (payload: PairingPayload) => {
    setIsScannerOpen(false);
    if ((payload.dev ?? payload.uid) === deviceId) {
      addToast(tr('You scanned the code of this same device'), 'info');
      return;
    }

    if (isPairingPayloadExpired(payload)) {
      addToast(tr('QR code expired. Refresh code on the other device.'), 'error');
      return;
    }

    if (localEntriesCount > 0) {
      setPendingPayload(payload);
    } else {
      executePairing(payload, 'merge');
    }
  };

  const executePairing = async (payload: PairingPayload, mode: 'merge' | 'overwrite') => {
    setIsApplying(true);
    try {
      await onApplyPairing(payload, mode);
      setPendingPayload(null);
      setConnectedDeviceName('Windows 11');
      setIsPairedSuccess(true);
      if (payload.code) {
        await onBroadcastSuccess(payload.code);
      }
    } catch {
      addToast(tr('Failed to apply pairing'), 'error');
    } finally {
      setIsApplying(false);
    }
  };

  const handleManualCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = manualCodeInput.trim().toUpperCase();
    if (cleanCode.replace(/-/g, '').length < 8) return;

    setIsResolvingCode(true);
    try {
      const resolvedPayload = await onResolveCode(cleanCode);
      handleScanSuccess(resolvedPayload);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : tr('Pairing code not found or timed out.');
      addToast(msg, 'error');
    } finally {
      setIsResolvingCode(false);
    }
  };

  const handleClose = () => {
    setIsPairedSuccess(false);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed sm:absolute inset-0 z-[130] flex items-center justify-center px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] bg-black/70 backdrop-blur-sm animate-in fade-in">
      <div className={`relative w-full max-w-md max-h-full rounded-3xl border shadow-2xl overflow-hidden flex flex-col ${
        'apple-glass-panel border-[var(--b)] text-[var(--t1)]'
      }`}>
        {/* Header */}
        <div className={`shrink-0 flex items-center justify-between p-4 border-b ${
          'border-[var(--b)]'
        }`}>
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-[var(--a)]" />
            <h3 className={`font-bold text-base ${'text-[var(--t1)]'}`}>
              {tr('Device Pairing')}
            </h3>
          </div>
          <button
            onClick={handleClose}
            className={`p-1.5 rounded-full transition-colors ${
              'text-[var(--t3)] hover:text-[var(--t1)] hover:bg-[var(--b)]'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isPairedSuccess ? (
          /* Synchronous Realtime Success State (Elara pattern: You're linked / Device connected) */
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-8 flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-300">
            <div className="w-20 h-20 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mb-4 relative">
              <div className="absolute inset-0 rounded-full bg-emerald-400/10 animate-ping" />
              <Check className="w-10 h-10 relative z-10 stroke-[2.5]" />
            </div>
            <h4 className={`text-xl font-black tracking-tight mb-2 ${isDark ? 'text-[var(--t1)]' : 'text-[var(--t1)]'}`}>
              {tr('Device Connected')}
            </h4>
            <p className="text-xs text-[var(--t3)] max-w-xs mb-6 leading-relaxed">
              {tr('Connected to')} <span className="font-bold text-emerald-400">{connectedDeviceName || tr('other device')}</span>. {tr('Your work shifts and database are now synchronized.')}
            </p>
            <button
              onClick={handleClose}
              className="py-2.5 px-8 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-600 text-black shadow-lg shadow-emerald-500/20 transition-all active:scale-95"
            >
              {tr('Done')}
            </button>
          </div>
        ) : (
          <>
            {/* Tab switch */}
            <div className={`shrink-0 flex p-1.5 mx-4 mt-4 rounded-xl border ${
              'bg-[var(--bg)] border-[var(--b)]'
            }`}>
              <button
                onClick={() => setActiveTab('show')}
                className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === 'show'
                    ? isDark
                      ? 'bg-[var(--bg-1)] text-[var(--a)] shadow'
                      : 'bg-white text-[var(--t1)] shadow'
                    : isDark
                      ? 'text-[var(--t3)] hover:text-[var(--t1)]'
                      : 'text-zinc-600 hover:text-[var(--t1)]'
                }`}
              >
                <QrCode className="w-4 h-4" />
                <span>{tr('Show QR')}</span>
              </button>
              <button
                onClick={() => setActiveTab('code')}
                className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === 'code'
                    ? isDark
                      ? 'bg-[var(--bg-1)] text-[var(--a)] shadow'
                      : 'bg-white text-[var(--t1)] shadow'
                    : isDark
                      ? 'text-[var(--t3)] hover:text-[var(--t1)]'
                      : 'text-zinc-600 hover:text-[var(--t1)]'
                }`}
              >
                <Keyboard className="w-4 h-4" />
                <span>{tr('Have a code?')}</span>
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 flex flex-col items-center">
              {pendingPayload ? (
                /* Confirmation Dialog for existing local entries */
                <div className="w-full flex flex-col items-center py-4 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-[var(--a-bg)] border border-[var(--a-b)] flex items-center justify-center text-[var(--a)] mb-3">
                    <CheckCircle className="w-6 h-6" />
                  </div>
                  <h4 className={`text-sm font-bold mb-1 ${isDark ? 'text-[var(--t1)]' : 'text-[var(--t1)]'}`}>
                    {tr('Device Detected')}
                  </h4>
                  <p className="text-xs text-[var(--t3)] mb-4 max-w-xs">
                    {tr('Local entries detected on this device. Choose how to apply pairing:')}
                  </p>

                  <div className="flex flex-col gap-2.5 w-full">
                    <button
                      disabled={isApplying}
                      onClick={() => executePairing(pendingPayload, 'merge')}
                      className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-[var(--a)] text-zinc-950 hover:brightness-95 transition-all flex items-center justify-center gap-2 shadow"
                    >
                      {isApplying ? <RefreshCw className="w-4 h-4 animate-spin" /> : null}
                      <span>{tr('Merge entries (Smart Merge)')}</span>
                    </button>
                    <button
                      disabled={isApplying}
                      onClick={() => {
                        if (!isOverwriteArmed) {
                          setIsOverwriteArmed(true);
                          return;
                        }
                        executePairing(pendingPayload, 'overwrite');
                      }}
                      className={`w-full py-2 px-4 rounded-xl text-xs font-semibold border transition-all ${
                        isOverwriteArmed
                          ? 'border-[var(--danger)] text-[var(--danger)]'
                          : isDark
                            ? 'border-[var(--b)] text-[var(--t2)] hover:bg-zinc-900'
                            : 'border-[var(--b)] text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      <span>
                        {isOverwriteArmed
                          ? `${tr('Tap again to delete local entries')}: ${localEntriesCount}`
                          : tr('Overwrite local data with cloud')}
                      </span>
                    </button>
                    <button
                      disabled={isApplying}
                      onClick={() => setPendingPayload(null)}
                      className="w-full py-2 px-4 rounded-xl text-xs text-[var(--t3)] hover:text-[var(--t1)] transition-all"
                    >
                      {tr('Cancel')}
                    </button>
                  </div>
                </div>
              ) : activeTab === 'show' ? (
                /* Show QR Tab */
                isGenerating ? (
                  <div className="flex flex-col items-center justify-center h-64 gap-3">
                    <RefreshCw className="w-8 h-8 text-[var(--a)] animate-spin" />
                    <span className="text-xs text-[var(--t3)]">{tr('Generating secure code...')}</span>
                  </div>
                ) : pairingUrl ? (
                  <>
                    <BrandedQRCode
                      url={pairingUrl}
                      createdAt={pairingCreatedAt}
                      code={pairingCode}
                      isSuccess={isPairedSuccess}
                      statusText={isPairedSuccess ? tr('Linked with device') : tr('Ready for Windows 11')}
                      theme={theme}
                      t={tr}
                      onCopied={() => addToast(tr('Pairing link copied'), 'success')}
                      onRefresh={generateUrl}
                    />
                    {localEntriesCount > 8 && (
                      <div className={`mt-4 w-full p-3.5 rounded-2xl border text-center transition-all ${
                        isDark ? 'bg-zinc-900/60 border-[var(--b)]' : 'bg-zinc-50 border-[var(--b)]'
                      }`}>
                        <div className="flex items-center justify-center gap-2 mb-1">
                          <Database className="w-4 h-4 text-[var(--a)]" />
                          <span className={`text-xs font-bold ${isDark ? 'text-[var(--t1)]' : 'text-[var(--t1)]'}`}>
                            {tr('Full database')}: {localEntriesCount} {tr('days')}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--t3)] mb-2.5 leading-relaxed">
                          {tr('QR pairs devices. To quickly transfer complete history, share database file.')}
                        </p>
                        <button
                          onClick={handleShareBackup}
                          className={`w-full py-2 px-3 rounded-xl text-xs font-semibold border transition-all flex items-center justify-center gap-2 shadow-sm ${
                            isDark ? 'bg-[var(--bg-1)] hover:bg-zinc-700 text-[var(--t1)] border-[var(--b)]' : 'bg-white hover:bg-zinc-100 text-[var(--t1)] border-zinc-300'
                          }`}
                        >
                          <Share2 className="w-3.5 h-3.5 text-[var(--a)]" />
                          <span>{tr('Share database file (.json)')}</span>
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center h-64 text-center px-4">
                    <p className="text-xs text-[var(--t3)] mb-2">
                      {tr('Cloud connection required for pairing.')}
                    </p>
                  </div>
                )
              ) : (
                /* Have a Code Tab (Scan Camera or Manual Typing) */
                <div className="w-full flex flex-col items-center py-4 px-2 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-[var(--a-bg)] border border-[var(--a-b)] flex items-center justify-center text-[var(--a)] mb-3">
                    <Smartphone className="w-7 h-7" />
                  </div>
                  <h4 className={`text-sm font-bold mb-1 ${isDark ? 'text-[var(--t1)]' : 'text-[var(--t1)]'}`}>
                    {tr('Connect Device')}
                  </h4>
                  <p className="text-xs text-[var(--t3)] mb-4 max-w-xs leading-relaxed">
                    {tr('Scan the QR code from Windows 11 with your camera, or enter the 8-character code displayed under it.')}
                  </p>

                  <button
                    onClick={() => setIsScannerOpen(true)}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-[var(--a)] text-zinc-950 hover:brightness-95 transition-all flex items-center justify-center gap-2 shadow active:scale-98 mb-4"
                  >
                    <Scan className="w-4 h-4" />
                    <span>{tr('Open Scanner')}</span>
                  </button>

                  <div className="w-full flex items-center gap-3 my-1">
                    <div className={`flex-1 h-px ${isDark ? 'bg-[var(--bg-1)]' : 'bg-zinc-200'}`} />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                      {tr('Or enter code')}
                    </span>
                    <div className={`flex-1 h-px ${isDark ? 'bg-[var(--bg-1)]' : 'bg-zinc-200'}`} />
                  </div>

                  <form onSubmit={handleManualCodeSubmit} className="w-full flex flex-col gap-2 mt-2">
                    <input
                      type="text"
                      maxLength={9}
                      placeholder="6Q9E-VUBT"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      value={manualCodeInput}
                      onChange={(e) => {
                        // Rewriting the value mid-IME-composition (mobile keyboards) breaks the composition.
                        const isComposing = (e.nativeEvent as InputEvent).isComposing;
                        setManualCodeInput(isComposing ? e.target.value : normalizePairingCode(e.target.value));
                      }}
                      onCompositionEnd={(e) => setManualCodeInput(normalizePairingCode(e.currentTarget.value))}
                      className={`w-full py-2.5 px-3 rounded-xl text-center font-mono text-base font-bold tracking-widest border transition-all uppercase outline-none focus:ring-2 focus:border-[var(--a)] ${
                        isDark ? 'bg-zinc-900 border-[var(--b)] text-[var(--t1)]' : 'bg-zinc-100 border-[var(--b)] text-[var(--t1)]'
                      }`}
                    />
                    <button
                      type="submit"
                      disabled={manualCodeInput.replace(/-/g, '').length < 8 || isResolvingCode}
                      className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-[var(--bg-1)] hover:bg-zinc-700 text-[var(--t1)] border border-[var(--b)] transition-all flex items-center justify-center gap-2 disabled:opacity-40 disabled:pointer-events-none active:scale-98"
                    >
                      {isResolvingCode ? <RefreshCw className="w-4 h-4 animate-spin" /> : null}
                      <span>{isResolvingCode ? tr('Connecting...') : tr('Link with code')}</span>
                    </button>
                  </form>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Camera scanner sub-modal (lazy-loaded so jsQR only parses when scanning) */}
      {isScannerOpen && (
        <React.Suspense fallback={null}>
          <QRScannerModal
            isOpen={isScannerOpen}
            onClose={() => setIsScannerOpen(false)}
            onScanSuccess={handleScanSuccess}
            onSwitchToManualCode={() => {
              setIsScannerOpen(false);
              setActiveTab('code');
            }}
            t={tr}
          />
        </React.Suspense>
      )}
    </div>
  );
};
