import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodePairingPayload,
  decodePairingPayload,
  encodePairingPayloadAsync,
  decodePairingPayloadAsync,
  buildPairingUrl,
  isPairingPayloadExpired,
  generatePairingCode,
  normalizePairingCode,
  mergeEntries,
  reconcileCloudEntries
} from '../../src/lib/device-pairing.ts';
import type { PairingPayload } from '../../src/lib/device-pairing.ts';
import {
  parseEntryTimestamp,
  formatSupabaseTimestamp,
  toWorkEntryRow,
  toTombstoneRow,
  fromWorkEntryRow,
  type Entry,
  type RawCloudEntryRow
} from '../../src/lib/db.ts';

test('device-pairing - payload encoding and decoding round-trip', () => {
  const payload: PairingPayload = {
    v: 1,
    t: 1700000000000,
    uid: 'user-xyz-123',
    code: 'TEST-CODE',
    dev: 'device-abc'
  };

  const encoded = encodePairingPayload(payload);
  assert.ok(typeof encoded === 'string');
  assert.ok(encoded.length > 0);

  const decoded = decodePairingPayload(encoded);
  assert.deepEqual(decoded, payload);
});

test('device-pairing - decode accepts raw URL with query param', () => {
  const payload: PairingPayload = {
    v: 1,
    t: 1700000000000,
    uid: 'user-456',
    code: 'ABCD-EFGH'
  };
  const encoded = encodePairingPayload(payload);
  const fullUrl = `https://worktracker.app/?pair=${encoded}&code=ABCD-EFGH`;

  const decoded = decodePairingPayload(fullUrl);
  assert.ok(decoded !== null);
  assert.equal(decoded?.uid, 'user-456');
  assert.equal(decoded?.code, 'ABCD-EFGH');
});

test('device-pairing - decode rejects invalid schema, version, and poisoned entries', () => {
  assert.equal(decodePairingPayload('invalid-base64-???'), null);
  assert.equal(decodePairingPayload(''), null);
  assert.equal(decodePairingPayload(encodePairingPayload({ v: 2, t: Date.now(), uid: 'u1' })), null);
  assert.equal(decodePairingPayload(encodePairingPayload({ v: 1, t: Date.now(), uid: '   ' })), null);
  assert.equal(
    decodePairingPayload(encodePairingPayload({ v: 1, t: Date.now(), uid: 'u1', entries: [{ date: 'bad', hours: -5 }] })),
    null
  );
  const mixed = decodePairingPayload(
    encodePairingPayload({
      v: 1,
      t: Date.now(),
      uid: 'u1',
      entries: [
        { date: '2026-11-01', hours: 8 },
        { date: 'bad-date', hours: 8 },
        { date: '2026-11-02', hours: 99 }
      ]
    })
  );
  assert.equal(mixed?.entries?.length, 1);
  assert.equal(mixed?.entries?.[0]?.date, '2026-11-01');
});

test('device-pairing - expiration check rejects stale, future, and NaN timestamps', () => {
  const recent: PairingPayload = { v: 1, t: Date.now() - 1000, uid: 'u1' };
  assert.equal(isPairingPayloadExpired(recent), false);

  const expired: PairingPayload = { v: 1, t: Date.now() - (11 * 60 * 1000), uid: 'u1' };
  assert.equal(isPairingPayloadExpired(expired), true);
  assert.equal(isPairingPayloadExpired({ v: 1, t: Date.now() + 120_000, uid: 'u1' }), true);
  assert.equal(isPairingPayloadExpired({ v: 1, t: Number.NaN, uid: 'u1' }), true);
});

test('device-pairing - pairing code normalization', () => {
  assert.equal(normalizePairingCode('abcd efgh'), 'ABCD-EFGH');
  assert.equal(normalizePairingCode('abcd-efgh'), 'ABCD-EFGH');
  assert.equal(normalizePairingCode('1234'), '1234');
});

test('device-pairing - pairing code generation format', () => {
  const code = generatePairingCode();
  assert.match(code, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
});

test('device-pairing - mergeEntries safe union without deleting local records', () => {
  const local: Entry[] = [
    { date: '2026-11-01', hours: 8, month: '2026-11', updated_at: 1000 },
    { date: '2026-11-02', hours: 6, month: '2026-11', updated_at: 1000 }
  ];

  const cloud: Entry[] = [
    // Older entry for 2026-11-01 (should NOT overwrite newer local)
    { date: '2026-11-01', hours: 4, month: '2026-11', updated_at: 500 },
    // Newer entry for 2026-11-02 (SHOULD overwrite older local)
    { date: '2026-11-02', hours: 7.5, month: '2026-11', updated_at: 2000 },
    // Completely new entry from remote
    { date: '2026-11-03', hours: 8, month: '2026-11', updated_at: 1500 }
  ];

  const result = mergeEntries(local, cloud);

  assert.equal(result.merged.length, 3);
  assert.equal(result.newFromCloud, 2); // 2026-11-02 updated, 2026-11-03 added
  assert.equal(result.newFromLocal, 1); // 2026-11-01 kept local

  const day1 = result.merged.find(e => e.date === '2026-11-01');
  const day2 = result.merged.find(e => e.date === '2026-11-02');
  const day3 = result.merged.find(e => e.date === '2026-11-03');

  assert.equal(day1?.hours, 8);
  assert.equal(day2?.hours, 7.5);
  assert.equal(day3?.hours, 8);
});

test('db timestamps - formats epoch ms to ISO timestamptz and parses Supabase rows without NaN', () => {
  const sampleMs = 1794850145045;
  const iso = '2026-11-16T17:29:05.045Z';

  assert.equal(parseEntryTimestamp(sampleMs), sampleMs);
  assert.equal(parseEntryTimestamp(String(sampleMs)), sampleMs);
  assert.equal(parseEntryTimestamp(iso), sampleMs);
  assert.equal(parseEntryTimestamp('2026-11-16T17:29:05.045+00:00'), sampleMs);
  assert.equal(parseEntryTimestamp(Number.NaN), undefined);
  assert.equal(parseEntryTimestamp('not-a-timestamp'), undefined);
  assert.equal(parseEntryTimestamp(''), undefined);

  assert.equal(formatSupabaseTimestamp(sampleMs), iso);
  assert.equal(formatSupabaseTimestamp(Number.NaN, sampleMs), iso);

  const localWithExtra = {
    date: '2026-11-16',
    hours: 8,
    month: '2026-11',
    updated_at: sampleMs,
    extraField: 'should-not-leak'
  } as Entry;
  const row = toWorkEntryRow(localWithExtra, 'user-1', 'dev-1');
  assert.deepEqual(row, {
    user_id: 'user-1',
    date: '2026-11-16',
    hours: 8,
    month: '2026-11',
    device_id: 'dev-1',
    updated_at: iso
  });

  const restored = fromWorkEntryRow({
    date: '2026-11-16',
    hours: '8.5',
    month: '2026-11',
    updated_at: '2026-11-16T17:29:05.045+00:00'
  });
  assert.deepEqual(restored, {
    date: '2026-11-16',
    hours: 8.5,
    month: '2026-11',
    updated_at: sampleMs
  });
});

test('device-pairing - mergeEntries recovers cleanly when local updated_at is NaN', () => {
  const local: Entry[] = [
    { date: '2026-11-16', hours: 4, month: '2026-11', updated_at: Number.NaN }
  ];
  const cloud: Entry[] = [
    { date: '2026-11-16', hours: 9, month: '2026-11', updated_at: 1794850145045 }
  ];

  const result = mergeEntries(local, cloud);
  assert.equal(result.merged.length, 1);
  assert.equal(result.merged[0]?.hours, 9);
  assert.equal(result.newFromCloud, 1);
});

test('reconcileCloudEntries - server deleted_at tombstone prevents Device B resurrection and respects newer re-adds', () => {
  const iso1000 = new Date(1000).toISOString();
  const iso2000 = new Date(2000).toISOString();
  const iso3000 = new Date(3000).toISOString();

  const tb = toTombstoneRow('2026-11-10', 'user-1', 'dev-a', 2000);
  assert.equal(tb.hours, 0);
  assert.equal(tb.deleted_at, iso2000);
  assert.equal(tb.updated_at, iso2000);

  const cleared = toWorkEntryRow({ date: '2026-11-10', hours: 8, month: '2026-11', updated_at: 3000 }, 'user-1', 'dev-b', 3000, true);
  assert.equal(cleared.deleted_at, null);

  const localOnDeviceB: Entry[] = [
    // Deleted on Device A at t=2000 -> Device B must delete locally, NOT resurrect
    { date: '2026-11-01', hours: 8, month: '2026-11', updated_at: 1000 },
    // Deleted on Device A at t=2000, then re-logged on Device B at t=3000 -> re-add wins
    { date: '2026-11-02', hours: 9, month: '2026-11', updated_at: 3000 },
    // Older local 4h at t=1000 vs newer cloud 10h at t=3000 -> cloud 10h wins
    { date: '2026-11-03', hours: 4, month: '2026-11', updated_at: 1000 },
  ];

  const localPendingDeletes: Record<string, number> = {
    // Deleted offline locally at t=2000 vs older cloud row at t=1000 -> push tombstone
    '2026-11-04': 2000,
    // Deleted offline locally at t=1500 vs newer cloud edit at t=3000 -> cloud edit wins
    '2026-11-05': 1500,
  };

  const cloudRows = [
    { date: '2026-11-01', hours: 0, month: '2026-11', updated_at: iso2000, deleted_at: iso2000 },
    { date: '2026-11-02', hours: 0, month: '2026-11', updated_at: iso2000, deleted_at: iso2000 },
    { date: '2026-11-03', hours: 10, month: '2026-11', updated_at: iso3000, deleted_at: null },
    { date: '2026-11-04', hours: 8, month: '2026-11', updated_at: iso1000, deleted_at: null },
    { date: '2026-11-05', hours: 7, month: '2026-11', updated_at: iso3000, deleted_at: null },
  ];

  const plan = reconcileCloudEntries(localOnDeviceB, localPendingDeletes, cloudRows);

  assert.deepEqual(plan.datesToDeleteLocally, ['2026-11-01']);
  assert.deepEqual(plan.entriesToUpload.map(e => e.date), ['2026-11-02']);
  assert.equal(plan.clearDeletedAtDates.has('2026-11-02'), true);
  assert.deepEqual(
    plan.entriesToSaveLocally.map(e => ({ date: e.date, hours: e.hours })).sort((a, b) => a.date.localeCompare(b.date)),
    [
      { date: '2026-11-03', hours: 10 },
      { date: '2026-11-05', hours: 7 },
    ]
  );
  assert.deepEqual(plan.tombstonesToUpload, [{ date: '2026-11-04', deletedAtMs: 2000 }]);
});

test('reconcileCloudEntries - phone edits reach an idle laptop, equal hours cause no upload', () => {
  const iso = (ms: number) => new Date(ms).toISOString();
  const laptop: Entry[] = [
    // Phone changed 8h -> 10h later: laptop takes the cloud value, uploads nothing
    { date: '2026-11-20', hours: 8, month: '2026-11', updated_at: 1000 },
    // Same hours on both sides with different timestamps: nothing to sync
    { date: '2026-11-24', hours: 8, month: '2026-11', updated_at: 7000 },
    // Phone deleted this shift: laptop deletes it too
    { date: '2026-11-22', hours: 8, month: '2026-11', updated_at: 1000 },
    // Laptop edited later than the phone: laptop value goes up
    { date: '2026-11-23', hours: 4, month: '2026-11', updated_at: 7000 },
  ];
  const cloudRows = [
    { date: '2026-11-20', hours: 10, month: '2026-11', updated_at: iso(5000), deleted_at: null },
    { date: '2026-11-24', hours: 8, month: '2026-11', updated_at: iso(6000), deleted_at: null },
    { date: '2026-11-22', hours: 0, month: '2026-11', updated_at: iso(5000), deleted_at: iso(5000) },
    { date: '2026-11-23', hours: 9, month: '2026-11', updated_at: iso(6000), deleted_at: null },
    // New shift added on the phone
    { date: '2026-11-21', hours: 6, month: '2026-11', updated_at: iso(5000), deleted_at: null },
  ];

  const plan = reconcileCloudEntries(laptop, {}, cloudRows);

  assert.deepEqual(
    plan.entriesToSaveLocally.map(e => ({ date: e.date, hours: e.hours })).sort((a, b) => a.date.localeCompare(b.date)),
    [
      { date: '2026-11-20', hours: 10 },
      { date: '2026-11-21', hours: 6 },
    ]
  );
  assert.deepEqual(plan.datesToDeleteLocally, ['2026-11-22']);
  assert.deepEqual(plan.entriesToUpload.map(e => ({ date: e.date, hours: e.hours })), [{ date: '2026-11-23', hours: 4 }]);
  assert.equal(plan.tombstonesToUpload.length, 0);
});

test('device-pairing - deflate-raw async QR compresses 60 shifts under 900 chars in #pair= URL fragment', async () => {
  const entries = Array.from({ length: 60 }, (_, i) => ({
    date: `2026-${String(Math.floor(i / 28) + 9).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
    hours: 8 + (i % 3),
    updated_at: 1764000000000 + i * 86400000,
  }));
  const payload: PairingPayload = {
    v: 1,
    t: Date.now(),
    uid: 'd4e5f6a7-b8c9-4d0e-a1b2-c3d4e5f6a7b8',
    code: generatePairingCode(),
    dev: 'host-win11',
    entries,
  };

  const compressed = await encodePairingPayloadAsync(payload);
  assert.ok(compressed.startsWith('z.'), 'expected deflate-raw z. prefix');
  const url = buildPairingUrl(compressed, payload.code);
  assert.ok(url.includes('#pair='), 'expected URL hash fragment instead of query string');
  assert.ok(!url.includes('?pair='), 'must not put pairing payload in HTTP query string');
  assert.ok(url.length < 950, `expected compact QR URL < 950 chars, got ${url.length}`);

  const decoded = await decodePairingPayloadAsync(url);
  assert.ok(decoded !== null);
  assert.equal(decoded.uid, payload.uid);
  assert.equal(decoded.code, payload.code);
  assert.equal(decoded.entries?.length, 60);
  assert.equal(decoded.entries?.[59]?.hours, entries[59].hours);
});

test('reconcileCloudEntries - property fuzz (250 seeded cases): order-independent replica convergence and zero ping-pong', () => {
  let seed = 0x5eed1234;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rnd() * arr.length)]!;
  const stamps = [undefined, 1700000000000, 1700000001000, 1700000002000] as const;
  const hrs = [4, 7.5, 8, 10, 12] as const;
  const dates = ['2026-05-01', '2026-05-02', '2026-05-03'];
  type SimDev = { entries: Entry[]; pending: Record<string, number> };
  const stepSync = (dev: SimDev, cloud: RawCloudEntryRow[]) => {
    const plan = reconcileCloudEntries(dev.entries, dev.pending, cloud);
    const delSet = new Set(plan.datesToDeleteLocally);
    const map = new Map(dev.entries.filter(e => !delSet.has(e.date)).map(e => [e.date, { ...e }] as const));
    for (const e of plan.entriesToSaveLocally) map.set(e.date, { ...e });
    const nextPending = { ...dev.pending };
    for (const d of [...plan.tombstonesToUpload.map(x => x.date), ...plan.entriesToSaveLocally.map(x => x.date)]) delete nextPending[d];
    const cloudMap = new Map(cloud.map(r => [r.date, { ...r }] as const));
    for (const e of plan.entriesToUpload) {
      cloudMap.set(e.date, { date: e.date, hours: e.hours, month: e.month, updated_at: new Date(e.updated_at ?? 0).toISOString(), deleted_at: plan.clearDeletedAtDates.has(e.date) ? null : (cloudMap.get(e.date)?.deleted_at ?? null) });
    }
    for (const tb of plan.tombstonesToUpload) {
      const iso = new Date(tb.deletedAtMs).toISOString();
      cloudMap.set(tb.date, { date: tb.date, hours: 0, month: tb.date.slice(0, 7), updated_at: iso, deleted_at: iso });
    }
    return { dev: { entries: [...map.values()].sort((a, b) => a.date.localeCompare(b.date)), pending: nextPending }, cloud: [...cloudMap.values()], plan };
  };
  for (let i = 0; i < 250; i++) {
    const makeDev = (): SimDev => {
      const entries: Entry[] = [], pending: Record<string, number> = {};
      for (const d of dates) {
        const m = rnd();
        if (m < 0.45) entries.push({ date: d, hours: pick(hrs), month: '2026-05', updated_at: pick(stamps) });
        else if (m < 0.75) pending[d] = pick([1700000000000, 1700000001000, 1700000002000]);
      }
      return { entries, pending };
    };
    const initCloud = dates.flatMap((d): RawCloudEntryRow[] => {
      const m = rnd();
      if (m < 0.35) return [{ date: d, hours: pick(hrs), month: '2026-05', updated_at: new Date(pick([0, 1700000000000, 1700000001000])).toISOString(), deleted_at: null }];
      if (m < 0.6) { const iso = new Date(pick([1700000000000, 1700000001000])).toISOString(); return [{ date: d, hours: 0, month: '2026-05', updated_at: iso, deleted_at: iso }]; }
      return [];
    });
    const a0 = makeDev(), b0 = makeDev();
    let s1a = stepSync(a0, initCloud), s1b = stepSync(b0, s1a.cloud); s1a = stepSync(s1a.dev, s1b.cloud); s1b = stepSync(s1b.dev, s1a.cloud);
    let s2b = stepSync(b0, initCloud), s2a = stepSync(a0, s2b.cloud); s2b = stepSync(s2b.dev, s2a.cloud); s2a = stepSync(s2a.dev, s2b.cloud);
    const norm = (es: Entry[]) => es.map(e => ({ date: e.date, hours: e.hours }));
    assert.deepEqual(norm(s1a.dev.entries), norm(s1b.dev.entries));
    assert.deepEqual(norm(s1a.dev.entries), norm(s2a.dev.entries));
    const st = stepSync(s1a.dev, s1b.cloud).plan;
    assert.equal(st.entriesToUpload.length + st.entriesToSaveLocally.length + st.datesToDeleteLocally.length + st.tombstonesToUpload.length, 0);
  }
});
