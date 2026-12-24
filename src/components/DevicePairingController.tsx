import { DevicePairModal } from './DevicePairModal';
import { useDevicePairing } from '../hooks/useDevicePairing';
import type { AppSettings } from '../constants';

interface DevicePairingControllerProps {
  isOpen: boolean;
  onRequestOpen: () => void;
  onClose: () => void;
  theme: AppSettings['theme'];
  deviceId: string;
  getDeviceId: () => string;
  localEntriesCount: number;
  loadEntries: () => Promise<void>;
  addToast: (msg: string, type?: 'info' | 'success' | 'error' | 'warning') => void;
  haptic: (pattern?: number | number[], enabled?: boolean) => void;
  strictOfflineMode: boolean;
  t: (key: string) => string;
}

export function DevicePairingController({
  isOpen,
  onRequestOpen,
  onClose,
  theme,
  deviceId,
  getDeviceId,
  localEntriesCount,
  loadEntries,
  addToast,
  haptic,
  strictOfflineMode,
  t,
}: DevicePairingControllerProps) {
  const {
    incomingPayload,
    setIncomingPayload,
    applyPairing,
    preparePairingSession,
    subscribeHostPairing,
    resolvePairingCode,
    exportPairingBackup,
    broadcastPairSuccess,
  } = useDevicePairing({
    getDeviceId,
    loadEntries,
    addToast,
    haptic,
    strictOfflineMode,
    t,
  });

  const isPairActive = isOpen || incomingPayload !== null;

  return (
    <DevicePairModal
      isOpen={isPairActive}
      onClose={() => {
        onClose();
        setIncomingPayload(null);
      }}
      theme={theme}
      incomingPayload={incomingPayload}
      deviceId={deviceId}
      localEntriesCount={localEntriesCount}
      onApplyPairing={async (p, m) => {
        onRequestOpen();
        await applyPairing(p, m);
      }}
      onPreparePairing={preparePairingSession}
      onSubscribeHost={subscribeHostPairing}
      onResolveCode={resolvePairingCode}
      onExportBackup={exportPairingBackup}
      onBroadcastSuccess={broadcastPairSuccess}
      addToast={addToast}
      t={t}
    />
  );
}
