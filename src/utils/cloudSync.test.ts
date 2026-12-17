import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeFirestoreId,
  sanitizeMessageForCloud,
  buildCloudConversationFields,
  cloudDocToConversation,
  mergeCloudAndLocalConversations,
} from './cloudSync.ts';
import { ACCENT_THEMES, resolveAccentColor, getAccentThemeMeta } from './accentThemes.ts';
import { Conversation } from '../types/chat.ts';

test('sanitizeFirestoreId guarantees safe Firestore document IDs', () => {
  assert.equal(sanitizeFirestoreId('conv_123-abc'), 'conv_123-abc');
  const cleaned = sanitizeFirestoreId('bad/id..with$chars');
  assert.match(cleaned, /^[a-zA-Z0-9_-]{1,128}$/);
});

test('sanitizeMessageForCloud strips raw base64 blobs while preserving file metadata', () => {
  const sanitized = sanitizeMessageForCloud({
    id: 'm1',
    role: 'user',
    content: 'Analyze this photo',
    timestamp: 1000,
    attachedFiles: [
      {
        id: 'f1',
        name: 'photo.jpg',
        type: 'image/jpeg',
        size: 120000,
        isImage: true,
        base64Data: 'data:image/jpeg;base64,' + 'A'.repeat(50000),
        text: '[Attached Image: photo.jpg]',
      },
    ],
  });

  assert.equal(sanitized.attachedFiles[0].name, 'photo.jpg');
  assert.equal('base64Data' in sanitized.attachedFiles[0], false);
});

test('buildCloudConversationFields enforces schema bounds and excludes streaming drafts', () => {
  const conv: Conversation = {
    id: 'conv_abc',
    title: 'T'.repeat(250),
    createdAt: 1000,
    updatedAt: 2000,
    locked: true,
    archived: false,
    messages: [
      { id: '1', role: 'user', content: 'Hi', timestamp: 1000 },
      { id: '2', role: 'assistant', content: 'Draft...', timestamp: 1500, isStreaming: true },
    ],
  };

  const payload = buildCloudConversationFields(conv, 'user_1');
  assert.equal(payload.title.length, 160);
  assert.equal(payload.messages.length, 1);
  assert.equal(payload.userId, 'user_1');
  assert.equal(payload.locked, true);
});

test('mergeCloudAndLocalConversations keeps newest version and preserves local-only chats', () => {
  const local: Conversation[] = [
    { id: 'c1', title: 'Old local', createdAt: 10, updatedAt: 100, messages: [] },
    { id: 'c2', title: 'Local only', createdAt: 20, updatedAt: 200, messages: [] },
  ];
  const cloud: Conversation[] = [
    { id: 'c1', title: 'Newer cloud', createdAt: 10, updatedAt: 300, messages: [] },
    { id: 'c3', title: 'From other phone', createdAt: 30, updatedAt: 400, messages: [] },
  ];

  const merged = mergeCloudAndLocalConversations(cloud, local);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, 'c3');
  assert.equal(merged.find((c) => c.id === 'c1')?.title, 'Newer cloud');
  assert.equal(merged.find((c) => c.id === 'c2')?.title, 'Local only');
});

test('accentThemes provides all 26 valid solid and mixed colors with fallback to teal', () => {
  assert.equal(ACCENT_THEMES.length, 26);
  assert.equal(resolveAccentColor('violet'), 'violet');
  assert.equal(resolveAccentColor('electric-blue'), 'electric-blue');
  assert.equal(resolveAccentColor('aurora-mix'), 'aurora-mix');
  assert.equal(resolveAccentColor('gemini-aura'), 'gemini-aura');
  assert.equal(resolveAccentColor('solar-flare'), 'solar-flare');
  assert.equal(resolveAccentColor('neon-mix'), 'neon-mix');
  assert.equal(resolveAccentColor('invalid-color'), 'teal');
  assert.equal(getAccentThemeMeta('rose').name, 'Rose');
  assert.equal(getAccentThemeMeta('cosmic-mix').isMixed, true);
  assert.equal(getAccentThemeMeta('gemini-aura').isMixed, true);
});

test('cloudDocToConversation and mergeCloudAndLocalConversations preserve product cards, followUps, and generatedImages', () => {
  const localConv: Conversation = {
    id: 'conv_shop_1',
    title: 'Running Shoes',
    createdAt: 100,
    updatedAt: 500,
    messages: [
      { id: 'u1', role: 'user', content: '1000 ke andar running shoes batao', timestamp: 100 },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Meri Salah: Sparx SM 678 best pick hai.',
        timestamp: 200,
        products: [
          {
            id: 'prod_1',
            name: 'SPARX Mens Sm 678 Running Shoe',
            price: '₹999',
            rating: '4.2',
            reviewCount: '3,972 ratings',
            badge: 'BEST PICK',
            variantInfo: 'Size 8 listing available',
            imageUrl: 'https://m.media-amazon.com/images/I/test.jpg',
            productUrl: 'https://www.amazon.in/dp/B08R4TKFG4',
            platform: 'Amazon',
          },
        ],
        followUps: ['₹800 ke andar dikhao', 'In products ka comparison karo'],
        generatedImages: [{ dataUrl: 'data:image/png;base64,AAAA', mimeType: 'image/png' }],
      },
    ],
  };

  // 1. Round-trip through Firestore serialization & deserialization
  const serialized = buildCloudConversationFields(localConv, 'user_1');
  const hydrated = cloudDocToConversation(serialized);
  assert.equal(hydrated.messages[1].products?.length, 1);
  assert.equal(hydrated.messages[1].products?.[0].imageUrl, 'https://m.media-amazon.com/images/I/test.jpg');
  assert.deepEqual(hydrated.messages[1].followUps, ['₹800 ke andar dikhao', 'In products ka comparison karo']);

  // 2. Even if an older cloud doc lacks products/followUps/generatedImages, merge keeps local rich fields
  const strippedCloud: Conversation = {
    ...localConv,
    updatedAt: 600,
    messages: localConv.messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      timestamp: m.timestamp,
    })),
  };
  const merged = mergeCloudAndLocalConversations([strippedCloud], [localConv]);
  assert.equal(merged[0].messages[1].products?.length, 1);
  assert.equal(merged[0].messages[1].products?.[0].price, '₹999');
  assert.equal(merged[0].messages[1].followUps?.length, 2);
  assert.equal(merged[0].messages[1].generatedImages?.length, 1);
});

test('mergeCloudAndLocalConversations and mergeCloudAndLocalMemories never resurrect deleted IDs', async () => {
  const {
    mergeCloudAndLocalMemories,
    buildCloudUserProfileFields,
  } = await import('./cloudSync.ts');
  const { normalizeSmartMemories } = await import('./smartMemory.ts');
  const { DEFAULT_SETTINGS } = await import('../types/chat.ts');

  const deletedConvIds = new Set(['c_deleted']);
  const localConvs: Conversation[] = [
    { id: 'c_keep', title: 'Keep', createdAt: 1, updatedAt: 100, messages: [] },
  ];
  const staleCloudConvs: Conversation[] = [
    { id: 'c_keep', title: 'Keep', createdAt: 1, updatedAt: 100, messages: [] },
    { id: 'c_deleted', title: 'Zombie Deleted Chat', createdAt: 2, updatedAt: 999, messages: [] },
  ];
  const mergedConvs = mergeCloudAndLocalConversations(staleCloudConvs, localConvs, deletedConvIds);
  assert.equal(mergedConvs.length, 1);
  assert.equal(mergedConvs[0].id, 'c_keep');

  const deletedMemIds = new Set(['m_deleted']);
  const staleCloudMems = [
    { id: 'm_keep', content: 'Keep memory', category: 'fact' as const, pinned: false, autoExtracted: false, createdAt: 1, updatedAt: 100 },
    { id: 'm_deleted', content: 'Zombie deleted memory', category: 'fact' as const, pinned: false, autoExtracted: false, createdAt: 2, updatedAt: 999 },
  ];
  const mergedMems = mergeCloudAndLocalMemories(staleCloudMems, [], deletedMemIds);
  assert.equal(mergedMems.length, 1);
  assert.equal(mergedMems[0].id, 'm_keep');

  // normalizeSmartMemories must NOT resurrect stale legacy strings when smartMemories is [] (after user clears all)
  const afterClear = normalizeSmartMemories([], ['Zombie legacy string']);
  assert.equal(afterClear.length, 0);

  // buildCloudUserProfileFields must serialize memories: [] and customInstructions: '' cleanly when cleared
  const clearedProfile = buildCloudUserProfileFields(
    { uid: 'u1', email: 'u1@example.com' },
    {
      ...DEFAULT_SETTINGS,
      customInstructions: '',
      smartMemories: [],
      memories: ['Stale legacy entry'],
    }
  );
  assert.equal(clearedProfile.customInstructions, '');
  assert.deepEqual(clearedProfile.memories, []);
});

