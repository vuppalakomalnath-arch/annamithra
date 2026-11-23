import test from 'node:test';
import assert from 'node:assert/strict';

// Test validation logic for Supabase configuration
function validateSupabaseConfig(rawUrl, rawKey) {
  if (!rawUrl || !rawKey) {
    return {
      isConfigured: false,
      error: 'Supabase credentials are missing.',
    };
  }

  const isPlaceholderUrl =
    rawUrl.includes('placeholder') ||
    rawUrl.includes('your-project-id') ||
    rawUrl === 'https://.supabase.co';

  const isPlaceholderKey =
    rawKey.includes('placeholder') ||
    rawKey.includes('your-anon-public-key');

  if (isPlaceholderUrl || isPlaceholderKey) {
    return {
      isConfigured: false,
      error: 'Placeholder credentials detected.',
    };
  }

  const isLocal =
    rawUrl.startsWith('http://localhost') ||
    rawUrl.startsWith('http://10.0.2.2') ||
    rawUrl.startsWith('http://127.0.0.1');

  if (!rawUrl.startsWith('https://') && !isLocal) {
    return {
      isConfigured: false,
      error: 'Invalid protocol.',
    };
  }

  return {
    isConfigured: true,
    error: null,
  };
}

test('Supabase Config: rejects placeholder or empty credentials', () => {
  // Empty
  assert.equal(validateSupabaseConfig('', '').isConfigured, false);
  assert.equal(validateSupabaseConfig('https://myproject.supabase.co', '').isConfigured, false);

  // Placeholder URL
  assert.equal(
    validateSupabaseConfig('https://placeholder-project.supabase.co', 'valid-key').isConfigured,
    false
  );
  assert.equal(
    validateSupabaseConfig('https://your-project-id.supabase.co', 'valid-key').isConfigured,
    false
  );

  // Placeholder Key
  assert.equal(
    validateSupabaseConfig('https://xyz.supabase.co', 'placeholder-anon-key').isConfigured,
    false
  );
  assert.equal(
    validateSupabaseConfig('https://xyz.supabase.co', 'your-anon-public-key-here').isConfigured,
    false
  );
});

test('Supabase Config: accepts valid HTTPS Supabase URL or local emulator URL', () => {
  // Valid Cloud Supabase project
  const cloud = validateSupabaseConfig('https://abcdefghijklmnop.supabase.co', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.validkey');
  assert.equal(cloud.isConfigured, true);
  assert.equal(cloud.error, null);

  // Valid local emulator
  const local = validateSupabaseConfig('http://10.0.2.2:54321', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.localkey');
  assert.equal(local.isConfigured, true);
  assert.equal(local.error, null);
});
