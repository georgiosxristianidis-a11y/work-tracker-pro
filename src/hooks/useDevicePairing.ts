/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseConfigured, getSupabase, ensureAuth } from '../lib/supabase';
import { db, Entry, RawCloudEntryRow, fromWorkEntryRow, parseEntryTimestamp, toWorkEntryRow } from '../lib/db';
import {
  buildPairingUrl,
  decodePairingPayloadAsync,
  encodePairingPayloadAsync,
  generatePairingCode,
  isPairingPayloadExpired,
  mergeEntries,
  PairingPayload,
  reconcileCloudEntries
} from '../lib/device-pairing';
import { readPendingDeletesMap } from './useSupabaseSync';

export interface PreparedPairingSession {
  url: string;
  code: string;
  createdAt: number;
  payload: PairingPayload;
}

interface UseDevicePairingProps {
  getDeviceId: () => string;
  loadEntries: () => Promise<void>;
  addToast: (msg: string, type?: 'info' | 'success' | 'error' | 'warning') => void;
  haptic: (pattern?: number | number[], enabled?: boolean) => void;
  strictOfflineMode?: boolean;
  t?: (key: string) => string;
}

// Raised by claim_pairing_code (supabase/schema.sql).
const linkedAccountError = 'linked account cannot join another owner';
const linkedAccountMessage = 'This device is tied to a Google account and cannot join another device. Show the code here and enter it on the other device.';

export const useDevicePairing = ({
  getDeviceId,
  loadEntries,
  addToast,
  haptic,
  strictOfflineMode = false,
  t
}: UseDevicePairingProps) => {
  const tr = useMemo(() => t || ((k: string) => k), [t]);
  const [isPairModalOpen, setIsPairModalOpen] = useState(false);
  const [incomingPayload, setIncomingPayload] = useState<PairingPayload | null>(null);

  const [pairSuccess, setPairSuccess] = useState(false);
  const [connectedDeviceName, setConnectedDeviceName] = useState<string | null>(null);
  const claimedCodesRef = useRef<Map<string, string>>(new Map());

  const broadcastPairSuccess = useCallback(async (code: string, deviceName = 'Windows 11') => {
    // 1. BroadcastChannel (Local browser tabs on same machine)
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        const bc = new BroadcastChannel(`pairing_${code}`);
        bc.postMessage({ type: 'device_paired', deviceName, timestamp: Date.now() });
        setTimeout(() => bc.close(), 1000);
      } catch {
        // Ignored
      }
    }

    // 2. Supabase Realtime (Cross-device, e.g. Phone <-> Windows 11)
    if (isSupabaseConfigured && !strictOfflineMode && navigator.onLine) {
      void getSupabase().then((client) => {
        if (!client) return;
        try {
          const channel = client.channel(`pairing:${code}`);
          channel.subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              channel.send({
                type: 'broadcast',
                event: 'device_paired',
                payload: { deviceName, timestamp: Date.now() }
              });
              // Repeat after 350ms to defeat WebSocket subscription race conditions (#devil)
              setTimeout(() => {
                channel.send({
                  type: 'broadcast',
                  event: 'device_paired',
                  payload: { deviceName, timestamp: Date.now() }
                });
                setTimeout(() => {
                  client.removeChannel(channel);
                }, 2000);
              }, 350);
            }
          });
        } catch (err) {
          console.warn('Realtime broadcast error:', err);
        }
      }).catch((err) => {
        console.warn('Realtime broadcast init error:', err);
      });
    }
  }, [strictOfflineMode]);

  const preparePairingSession = useCallback(async (): Promise<PreparedPairingSession> => {
    const now = Date.now();
    let code = generatePairingCode();
    const deviceId = getDeviceId();
    const localEntries = await db.getAllEntries();
    const recentEntries = localEntries.slice(0, 60).map(e => ({
      date: e.date,
      hours: e.hours,
      updated_at: e.updated_at
    }));

    let ownerUid = deviceId;
    if (isSupabaseConfigured && !strictOfflineMode && navigator.onLine) {
      try {
        const authPromise = (async () => {
          try {
            const client = await getSupabase();
            if (!client) return null;
            const uid = await ensureAuth();
            if (!uid) return null;
            const storedOwner = await db.getSetting<string>('syncOwnerId', '');
            let { data: rpcOwner, error: rpcErr } = await client.rpc('create_pairing_code', { p_code: code });
            if (rpcErr?.message?.includes('already in use')) {
              code = generatePairingCode();
              ({ data: rpcOwner, error: rpcErr } = await client.rpc('create_pairing_code', { p_code: code }));
            }
            if (!rpcErr && typeof rpcOwner === 'string' && rpcOwner) {
              return rpcOwner;
            }
            return storedOwner || uid;
          } catch (err) {
            console.warn('Cloud pairing code registration failed, falling back to P2P:', err);
            return null;
          }
        })();
        const timeoutPromise = new Promise<null>(res => setTimeout(() => res(null), 6000));
        const resolvedOwner = await Promise.race([authPromise, timeoutPromise]);
        if (resolvedOwner) ownerUid = resolvedOwner;
      } catch (err) {
        console.warn('Cloud pairing code registration skipped, using P2P payload:', err);
      }
    }

    const payload: PairingPayload = {
      v: 1,
      t: now,
      uid: ownerUid,
      dev: deviceId,
      code,
      ...(recentEntries.length > 0 ? { entries: recentEntries } : {})
    };
    const encoded = await encodePairingPayloadAsync(payload);
    return {
      url: buildPairingUrl(encoded, code),
      code,
      createdAt: now,
      payload
    };
  }, [getDeviceId, strictOfflineMode]);

  const subscribeHostPairing = useCallback((
    code: string,
    getPayload: () => PairingPayload | null,
    onPeerPaired: (deviceName: string) => void
  ) => {
    let cancelled = false;
    let activeClient: SupabaseClient | null = null;
    let channel: ReturnType<SupabaseClient['channel']> | null = null;
    let bc: BroadcastChannel | null = null;

    if (isSupabaseConfigured && !strictOfflineMode) {
      void getSupabase().then((client) => {
        if (cancelled || !client) return;
        activeClient = client;
        channel = client.channel(`pairing:${code}`);
        channel
          .on('broadcast', { event: 'request_pairing' }, () => {
            const active = getPayload();
            if (active && channel && !isPairingPayloadExpired(active)) {
              channel.send({
                type: 'broadcast',
                event: 'provide_payload',
                payload: { payload: active }
              });
            }
          })
          .on('broadcast', { event: 'device_paired' }, (msg: { payload?: { deviceName?: string } }) => {
            onPeerPaired(msg.payload?.deviceName || 'Mobile Device');
          })
          .subscribe();
      }).catch(() => {});
    }

    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        bc = new BroadcastChannel(`pairing_${code}`);
        bc.onmessage = (ev) => {
          if (ev.data?.type === 'device_paired') {
            onPeerPaired(ev.data?.deviceName || 'Mobile Device');
          } else if (ev.data?.type === 'request_pairing') {
            const active = getPayload();
            if (active) bc?.postMessage({ type: 'provide_payload', payload: active });
          }
        };
      } catch {
        // Ignored
      }
    }

    return () => {
      cancelled = true;
      if (channel && activeClient) activeClient.removeChannel(channel);
      if (bc) bc.close();
    };
  }, [strictOfflineMode]);

  const exportPairingBackup = useCallback(async () => {
    try {
      const allEntries = await db.getAllEntries();
      const data = { version: 1 as const, exportedAt: Date.now(), entries: allEntries };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const file = new File([blob], 'work-tracker-backup.json', { type: 'application/json' });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: tr('Work Tracker Pro — Database Backup'),
          text: `${tr('Shift database')} (${allEntries.length} ${tr('entries')})`
        });
        addToast(tr('Backup file sent'), 'success');
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'work-tracker-backup.json';
        a.click();
        URL.revokeObjectURL(url);
        addToast(tr('Backup file downloaded (.json)'), 'success');
      }
    } catch (err) {
      console.warn('Share backup cancelled or failed:', err);
    }
  }, [addToast, tr]);

  const applyPairing = useCallback(
    async (payload: PairingPayload, mode: 'merge' | 'overwrite') => {
      if (isPairingPayloadExpired(payload)) {
        addToast(tr('QR code expired. Refresh code on the other device.'), 'error');
        setIncomingPayload(null);
        return;
      }

      const p2pEntries: Entry[] = (payload.entries || []).map((e) => ({
        date: e.date,
        hours: Number(e.hours),
        month: e.date.substring(0, 7),
        updated_at: parseEntryTimestamp(e.updated_at)
      }));

      // Offline P2P direct sync (Strict Offline Mode or without Supabase)
      if (!isSupabaseConfigured || strictOfflineMode || !navigator.onLine) {
        if (p2pEntries.length === 0) {
          addToast(tr('Cloud sync unavailable and no local entries in QR'), 'error');
          return;
        }
        try {
          const localEntries = await db.getAllEntries();
          if (mode === 'overwrite') {
            await db.clearAll();
            await db.saveMany(p2pEntries);
            addToast(`${tr('P2P: Data replaced')} (${p2pEntries.length} ${tr('entries')})`, 'success');
          } else {
            const mergeResult = mergeEntries(localEntries, p2pEntries);
            if (mergeResult.merged.length > 0) await db.saveMany(mergeResult.merged);
            addToast(`${tr('P2P: Synchronized')} +${mergeResult.newFromCloud} ${tr('entries')}`, 'success');
          }
          if (payload.code) broadcastPairSuccess(payload.code, 'Mobile Device');
          setConnectedDeviceName('Windows 11');
          setPairSuccess(true);
          await loadEntries();
          haptic(25, true);
          setIncomingPayload(null);
          return;
        } catch (p2pErr) {
          console.error('P2P merge failed:', p2pErr);
          addToast(tr('P2P sync error'), 'error');
          return;
        }
      }

      try {
        const client = await getSupabase();
        if (!client) throw new Error(tr('Cloud sync unavailable'));
        // 1. Establish independent anonymous session on this device (no shared refresh_token!)
        const localAuthUid = await ensureAuth();
        let targetOwnerUid = payload.uid;

        const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const preClaimed = payload.code ? claimedCodesRef.current.get(payload.code) : undefined;
        if (preClaimed && (!uuidRe.test(payload.uid) || preClaimed === payload.uid)) {
          claimedCodesRef.current.delete(payload.code!);
          targetOwnerUid = preClaimed;
          await db.setSetting('syncOwnerId', preClaimed);
        } else if (localAuthUid && payload.code && uuidRe.test(payload.uid)
          // Skip the claim when already under this owner: opening the modal here has replaced the host's code.
          && payload.uid !== ((await client.from('device_links').select('owner_uid').eq('member_uid', localAuthUid).maybeSingle()).data?.owner_uid ?? localAuthUid)) {
          const { data: claimedOwner, error: claimErr } = await client.rpc('claim_pairing_code', {
            p_code: payload.code
          });
          if (claimErr || typeof claimedOwner !== 'string' || !claimedOwner) {
            throw new Error(claimErr?.message?.includes(linkedAccountError)
              ? tr(linkedAccountMessage)
              : claimErr?.message || tr('Pairing code expired or invalid.'));
          }
          if (claimedOwner !== payload.uid) {
            throw new Error('Pairing code owner mismatch');
          }
          targetOwnerUid = claimedOwner;
          await db.setSetting('syncOwnerId', claimedOwner);
        }

        // 2. Query cloud entries when targetOwnerUid is a valid Supabase UUID;
        //    non-UUID P2P payloads or sleeping/unreachable cloud fall back to inline QR shifts.
        const isUuid = uuidRe.test(targetOwnerUid);
        let activeCloudEntries: Entry[] = [];
        let fetchedCloudRows: RawCloudEntryRow[] | null = null;
        if (isUuid) {
          const { data: cloudRows, error: fetchError } = await client
            .from('work_entries')
            .select('*')
            .eq('user_id', targetOwnerUid);
          if (fetchError) {
            if (p2pEntries.length === 0) throw fetchError;
            console.warn('Cloud fetch skipped during pairing, using inline QR entries:', fetchError.message);
          } else {
            fetchedCloudRows = (cloudRows as RawCloudEntryRow[] | null) || [];
            activeCloudEntries = fetchedCloudRows
              .filter(r => (r.deleted_at === null || r.deleted_at === undefined) && Number(r.hours) > 0)
              .map(fromWorkEntryRow);
          }
        }

        const combinedRemote = mergeEntries(p2pEntries, activeCloudEntries).merged;
        const localEntries = await db.getAllEntries();

        // Overwriting with an empty remote set would wipe this device (e.g. a full phone
        // joining a fresh laptop). The code is already claimed and the link exists on the
        // server at this point, so finish pairing as a merge instead of failing half-way.
        const effectiveMode = mode === 'overwrite' && combinedRemote.length === 0 ? 'merge' : mode;
        if (effectiveMode !== mode) {
          addToast(tr('The other device has no shifts. Local data kept and merged.'), 'warning');
        }

        if (effectiveMode === 'overwrite') {
          await db.clearAll();
          if (combinedRemote.length > 0) {
            await db.saveMany(combinedRemote);
          }
          addToast(`${tr('Data replaced')}: ${combinedRemote.length} ${tr('entries')}`, 'success');
        } else {
          const mergeResult = mergeEntries(localEntries, combinedRemote);
          if (mergeResult.merged.length > 0) {
            await db.saveMany(mergeResult.merged);
          }

          let fromCloudCount = mergeResult.newFromCloud;
          let fromDeviceCount = mergeResult.newFromLocal;

          // Reconcile against raw cloud rows (tombstones included) so a shift deleted on the
          // owner side is not resurrected by this device's stale local copy.
          if (localAuthUid && isUuid && fetchedCloudRows) {
            const plan = reconcileCloudEntries(mergeResult.merged, await readPendingDeletesMap(), fetchedCloudRows);
            if (plan.datesToDeleteLocally.length > 0) {
              await db.deleteMany(plan.datesToDeleteLocally);
            }
            if (plan.entriesToSaveLocally.length > 0) {
              await db.saveMany(plan.entriesToSaveLocally);
            }
            // Count from the reconciled result: entries added or changed locally, and entries sent up.
            const hoursBefore = new Map(localEntries.map((e) => [e.date, e.hours] as const));
            fromCloudCount = (await db.getAllEntries()).filter((e) => hoursBefore.get(e.date) !== e.hours).length;
            fromDeviceCount = plan.entriesToUpload.length;
            const deviceId = getDeviceId();
            const uploadPayload = plan.entriesToUpload.map((e) =>
              toWorkEntryRow(e, targetOwnerUid, deviceId, Date.now(), plan.clearDeletedAtDates.has(e.date))
            );
            if (uploadPayload.length > 0) {
              const { error: upsertError } = await client
                .from('work_entries')
                .upsert(uploadPayload, { onConflict: 'user_id,date' });
              if (upsertError) {
                console.warn('Pairing cloud upsert skipped (P2P local merge preserved):', upsertError.message);
              }
            }
          }

          addToast(
            `${tr('Synchronized')}: +${fromCloudCount} ${tr('from cloud')}, +${fromDeviceCount} ${tr('from device')}`,
            'success'
          );
        }

        if (payload.code) {
          broadcastPairSuccess(payload.code, 'Mobile Device');
        }
        setConnectedDeviceName('Windows 11');
        setPairSuccess(true);
        haptic([40, 60, 40]);
        await loadEntries();
        setIncomingPayload(null);
      } catch (err: unknown) {
        console.error('Pairing application error:', err);
        const msg = err instanceof Error ? err.message : tr('Sync error');
        addToast(msg, 'error');
        throw err;
      }
    },
    [addToast, broadcastPairSuccess, getDeviceId, haptic, loadEntries, strictOfflineMode, tr]
  );

  const resolvePairingCode = useCallback(async (code: string): Promise<PairingPayload> => {
    if (!isSupabaseConfigured || strictOfflineMode) {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        return new Promise((resolve, reject) => {
          let settled = false;
          const bc = new BroadcastChannel(`pairing_${code}`);
          const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            bc.close();
            reject(new Error(tr('Manual code entry requires cloud connection. Please scan QR with camera.')));
          }, 1200);
          bc.onmessage = (ev) => {
            if (settled || ev.data?.type !== 'provide_payload') return;
            settled = true;
            clearTimeout(timer);
            bc.close();
            if (ev.data?.payload) resolve(ev.data.payload as PairingPayload);
            else reject(new Error(tr('Invalid response from device')));
          };
          bc.postMessage({ type: 'request_pairing', clientDeviceId: getDeviceId() });
        });
      }
      throw new Error(tr('Manual code entry requires cloud connection. Please scan QR with camera.'));
    }

    const client = await getSupabase();
    if (!client) {
      throw new Error(tr('Manual code entry requires cloud connection. Please scan QR with camera.'));
    }
    const rtPayload = await new Promise<PairingPayload | null>((resolve) => {
      let settled = false;
      const done = (val: PairingPayload | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        client.removeChannel(channel);
        resolve(val);
      };
      const channel = client.channel(`pairing:${code}`);
      const timeout = setTimeout(() => done(null), 2500);
      channel
        .on('broadcast', { event: 'provide_payload' }, (msg: { payload?: { payload?: PairingPayload } }) => {
          done(msg.payload?.payload ?? null);
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            channel.send({
              type: 'broadcast',
              event: 'request_pairing',
              payload: { clientDeviceId: getDeviceId() }
            });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            done(null);
          }
        });
    });
    if (rtPayload) return rtPayload;

    const uid = await ensureAuth();
    if (!uid) throw new Error(tr('Pairing code not found or timed out.'));
    const { data: claimedOwner, error: claimErr } = await client.rpc('claim_pairing_code', { p_code: code });
    if (claimErr || typeof claimedOwner !== 'string' || !claimedOwner) {
      throw new Error(tr(claimErr?.message?.includes(linkedAccountError) ? linkedAccountMessage : 'Pairing code not found or timed out.'));
    }
    claimedCodesRef.current.set(code, claimedOwner);
    return { v: 1, t: Date.now(), uid: claimedOwner, code };
  }, [getDeviceId, strictOfflineMode, tr]);

  // Check URL fragment (#pair=...) and legacy query (?pair=...) upon initial boot
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawHref = window.location.href;
    const hasHashPair = window.location.hash.includes('pair=');
    const hasSearchPair = window.location.search.includes('pair=');
    if (!hasHashPair && !hasSearchPair) return;

    const url = new URL(rawHref);
    url.searchParams.delete('pair');
    url.searchParams.delete('code');
    if (hasHashPair) url.hash = '';
    window.history.replaceState({}, document.title, url.toString());

    decodePairingPayloadAsync(rawHref).then((payload) => {
      if (payload && !isPairingPayloadExpired(payload)) {
        setIncomingPayload(payload);
      }
    }).catch(() => {});
  }, []);

  return {
    isPairModalOpen,
    setIsPairModalOpen,
    incomingPayload,
    setIncomingPayload,
    applyPairing,
    pairSuccess,
    setPairSuccess,
    connectedDeviceName,
    setConnectedDeviceName,
    broadcastPairSuccess,
    preparePairingSession,
    subscribeHostPairing,
    resolvePairingCode,
    exportPairingBackup
  };
};
