import { getSupabase, ensureAuth } from './supabase';
import { db, Entry, RawCloudEntryRow, parseEntryTimestamp, toTombstoneRow, toWorkEntryRow } from './db';
import { reconcileCloudEntries } from './device-pairing';

const PENDING_DELETES_KEY = 'pendingDeletes';
const UPSERT_CHUNK_SIZE = 100;

const isMissingDeletedAtCol = (err: { code?: string; message?: string } | null | undefined): boolean =>
  Boolean(err && (err.code === 'PGRST204' || err.code === '42703' || err.message?.includes('deleted_at')));

async function resolveSyncOwnerId(userId: string): Promise<string> {
  const cachedFor = await db.getSetting<string>('syncOwnerAuthUid', '');
  if (cachedFor !== userId) {
    if (cachedFor) await db.setSetting('syncOwnerId', '');
    await db.setSetting('syncOwnerAuthUid', userId);
  }
  const cached = await db.getSetting<string>('syncOwnerId', '');
  const client = await getSupabase();
  if (!client) return cached || userId;
  const { data, error } = await client
    .from('device_links')
    .select('owner_uid')
    .eq('member_uid', userId)
    .maybeSingle();
  const linkedOwner = !error && data && typeof data.owner_uid === 'string' ? data.owner_uid : '';
  if (linkedOwner && linkedOwner !== cached) {
    await db.setSetting('syncOwnerId', linkedOwner);
    return linkedOwner;
  }
  return cached || userId;
}

async function pushCloudMutations(
  userId: string,
  deviceId: string,
  entriesToUpload: Entry[],
  clearDeletedAtDates: Set<string>,
  tombstonesToUpload: Array<{ date: string; deletedAtMs: number }>
): Promise<void> {
  const client = await getSupabase();
  if (!client) return;

  if (entriesToUpload.length > 0) {
    for (let i = 0; i < entriesToUpload.length; i += UPSERT_CHUNK_SIZE) {
      const batch = entriesToUpload.slice(i, i + UPSERT_CHUNK_SIZE);
      const rows = batch.map(e => toWorkEntryRow(e, userId, deviceId, Date.now(), clearDeletedAtDates.has(e.date)));
      const { error } = await client.from('work_entries').upsert(rows, { onConflict: 'user_id,date' });
      if (error) {
        if (isMissingDeletedAtCol(error)) {
          const legacyRows = batch.map(e => toWorkEntryRow(e, userId, deviceId));
          const { error: retryErr } = await client.from('work_entries').upsert(legacyRows, { onConflict: 'user_id,date' });
          if (retryErr) throw retryErr;
        } else {
          throw error;
        }
      }
    }
  }

  if (tombstonesToUpload.length > 0) {
    for (let i = 0; i < tombstonesToUpload.length; i += UPSERT_CHUNK_SIZE) {
      const batch = tombstonesToUpload.slice(i, i + UPSERT_CHUNK_SIZE);
      const rows = batch.map(t => toTombstoneRow(t.date, userId, deviceId, t.deletedAtMs));
      const { error } = await client.from('work_entries').upsert(rows, { onConflict: 'user_id,date' });
      if (error) {
        if (isMissingDeletedAtCol(error)) {
          const { error: delErr } = await client
            .from('work_entries')
            .delete()
            .eq('user_id', userId)
            .in('date', batch.map(t => t.date));
          if (delErr) throw delErr;
        } else {
          throw error;
        }
      }
    }
  }
}

export interface CloudSyncRunnerDeps {
  allEntries: Entry[];
  pendingBefore: Record<string, number>;
  deviceId: string;
  readPendingDeletesMap: () => Promise<Record<string, number>>;
  withPendingLock: <T>(fn: () => Promise<T>) => Promise<T>;
}

export async function executeCloudSync({
  allEntries,
  pendingBefore,
  deviceId,
  readPendingDeletesMap,
  withPendingLock,
}: CloudSyncRunnerDeps): Promise<{ pulledChanges: boolean } | null> {
  const client = await getSupabase();
  if (!client) return null;
  const userId = await ensureAuth();
  if (!userId) throw new Error('Could not establish a Supabase session.');
  const syncOwnerId = await resolveSyncOwnerId(userId);

  const { data: cloudData, error: fetchErr } = await client
    .from('work_entries')
    .select('*')
    .eq('user_id', syncOwnerId);
  if (fetchErr) throw fetchErr;

  const cloudRows = (cloudData as RawCloudEntryRow[] | null) ?? [];
  const plan = reconcileCloudEntries(allEntries, pendingBefore, cloudRows);

  if (plan.datesToDeleteLocally.length > 0) {
    await db.deleteMany(plan.datesToDeleteLocally);
  }
  if (plan.entriesToSaveLocally.length > 0) {
    await db.saveMany(plan.entriesToSaveLocally);
  }

  await pushCloudMutations(
    syncOwnerId,
    deviceId,
    plan.entriesToUpload,
    plan.clearDeletedAtDates,
    plan.tombstonesToUpload
  );

  await withPendingLock(async () => {
    const latestPending = await readPendingDeletesMap();
    const latestLocal = await db.getAllEntries();
    const latestMap = new Map(latestLocal.map(e => [e.date, e] as const));
    const keptPending: Record<string, number> = {};

    for (const [d, ts] of Object.entries(latestPending)) {
      const wasHandled = pendingBefore[d] !== undefined && pendingBefore[d] === ts;
      const loc = latestMap.get(d);
      if (!wasHandled && (!loc || (parseEntryTimestamp(loc.updated_at) ?? 0) < ts)) {
        keptPending[d] = ts;
      }
    }

    const finalSnapshot: Record<string, number> = {};
    for (const e of latestLocal) finalSnapshot[e.date] = e.hours;
    await db.setSetting(PENDING_DELETES_KEY, keptPending);
    await db.setSetting('syncSnapshot', finalSnapshot);
  });

  return {
    pulledChanges: plan.datesToDeleteLocally.length > 0 || plan.entriesToSaveLocally.length > 0,
  };
}

export async function executeCloudRestore(
  deviceId: string,
  readPendingDeletesMap: () => Promise<Record<string, number>>,
  withPendingLock: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<number | null> {
  const client = await getSupabase();
  if (!client) return null;
  const userId = await ensureAuth();
  if (!userId) throw new Error('Could not establish a Supabase session.');
  const syncOwnerId = await resolveSyncOwnerId(userId);

  const { data, error } = await client
    .from('work_entries')
    .select('*')
    .eq('user_id', syncOwnerId);
  if (error) throw error;

  const localEntries = await db.getAllEntries();
  const pendingBefore = await readPendingDeletesMap();
  const rows = (data as RawCloudEntryRow[] | null) ?? [];
  const plan = reconcileCloudEntries(localEntries, pendingBefore, rows);

  if (plan.datesToDeleteLocally.length > 0) {
    await db.deleteMany(plan.datesToDeleteLocally);
  }
  if (plan.entriesToSaveLocally.length > 0) {
    await db.saveMany(plan.entriesToSaveLocally);
  }

  if (plan.tombstonesToUpload.length > 0) {
    await pushCloudMutations(syncOwnerId, deviceId, [], new Set(), plan.tombstonesToUpload);
  }
  if (plan.tombstonesToUpload.length > 0 || plan.entriesToSaveLocally.length > 0) {
    await withPendingLock(async () => {
      const latestPending = await readPendingDeletesMap();
      let changed = false;
      for (const d of [...plan.tombstonesToUpload.map(t => t.date), ...plan.entriesToSaveLocally.map(e => e.date)]) {
        if (latestPending[d] !== undefined && latestPending[d] === pendingBefore[d]) {
          delete latestPending[d];
          changed = true;
        }
      }
      if (changed) await db.setSetting(PENDING_DELETES_KEY, latestPending);
    });
  }

  const prevSnapshot = await db.getSetting<Record<string, number>>('syncSnapshot', {});
  const notUploaded = new Set(plan.entriesToUpload.map(e => e.date));
  const restoredSnapshot: Record<string, number> = {};
  for (const e of await db.getAllEntries()) {
    if (!notUploaded.has(e.date)) restoredSnapshot[e.date] = e.hours;
    else if (prevSnapshot[e.date] !== undefined) restoredSnapshot[e.date] = prevSnapshot[e.date];
  }
  await db.setSetting('syncSnapshot', restoredSnapshot);

  return plan.entriesToSaveLocally.length + plan.datesToDeleteLocally.length;
}

export async function executeCloudClear(
  deviceId: string,
  datesToTombstone: string[]
): Promise<void> {
  const userId = await ensureAuth();
  if (!userId) return;
  const syncOwnerId = await resolveSyncOwnerId(userId);
  if (datesToTombstone.length > 0) {
    const nowMs = Date.now();
    await pushCloudMutations(
      syncOwnerId,
      deviceId,
      [],
      new Set(),
      datesToTombstone.map(date => ({ date, deletedAtMs: nowMs }))
    );
  }
}
