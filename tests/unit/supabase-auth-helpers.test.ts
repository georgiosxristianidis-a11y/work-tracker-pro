import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSupabaseStorageKey,
  hasAuthRedirectParams,
  hasStoredSupabaseSession,
} from '../../src/lib/supabase.ts';

test('hasAuthRedirectParams - detects PKCE code and implicit hash tokens', () => {
  assert.equal(hasAuthRedirectParams('?code=pkce-123', ''), true);
  assert.equal(hasAuthRedirectParams('?tab=settings&code=abc', ''), true);
  assert.equal(hasAuthRedirectParams('', '#access_token=jwt-token&token_type=bearer'), true);
  assert.equal(hasAuthRedirectParams('', '#refresh_token=ref-token'), true);
  assert.equal(hasAuthRedirectParams('', 'access_token=no-leading-hash'), true);
});

test('hasAuthRedirectParams - ignores empty or unrelated URL parameters', () => {
  assert.equal(hasAuthRedirectParams('', ''), false);
  assert.equal(hasAuthRedirectParams('?tab=calendar&view=month', '#section=top'), false);
  assert.equal(hasAuthRedirectParams('?code=', '#access_token=&refresh_token='), false);
});

test('getSupabaseStorageKey - derives sb-<ref>-auth-token from valid URL and rejects invalid input', () => {
  assert.equal(getSupabaseStorageKey('https://abcdefghijklmnop.supabase.co'), 'sb-abcdefghijklmnop-auth-token');
  assert.equal(getSupabaseStorageKey(''), null);
  assert.equal(getSupabaseStorageKey('not-a-valid-url'), null);
});

test('hasStoredSupabaseSession - checks storage key safely without throwing', () => {
  const makeStorage = (entries: Record<string, string>) => ({
    getItem: (key: string) => (key in entries ? entries[key] : null),
  });
  const key = 'sb-demo123-auth-token';

  assert.equal(hasStoredSupabaseSession(makeStorage({ [key]: '{"access_token":"x"}' }), key), true);
  assert.equal(hasStoredSupabaseSession(makeStorage({ [key]: '' }), key), false);
  assert.equal(hasStoredSupabaseSession(makeStorage({ other: '1' }), key), false);
  assert.equal(hasStoredSupabaseSession(makeStorage({ [key]: '1' }), null), false);
  assert.equal(hasStoredSupabaseSession(null, key), false);
  assert.equal(hasStoredSupabaseSession(undefined, key), false);

  const throwingStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
  };
  assert.equal(hasStoredSupabaseSession(throwingStorage, key), false);
});
