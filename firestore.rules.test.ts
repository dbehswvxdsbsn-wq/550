import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

/**
 * Security Specification & Dirty Dozen Verification Suite for vega-49493
 * Verifies static schema constraints, rule gates, and payload boundary invariants
 * against firebase-blueprint.json and firestore.rules.
 */

const rootDir = process.cwd();
const rulesPath = path.join(rootDir, 'firestore.rules');
const blueprintPath = path.join(rootDir, 'firebase-blueprint.json');

const rulesContent = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  entities: Record<string, { properties: Record<string, { maxLength?: number; pattern?: string }> }>;
  firestore: Record<string, { schema: string | { $ref: string }; description: string }>;
};

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  verifyRuleInvariant: () => void;
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Signup (/users/{userId})',
    collection: '/users/{userId}',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /isOwner\(userId\)/);
      assert.match(rulesContent, /data\.id == request\.auth\.uid/);
    },
  },
  {
    id: 2,
    name: 'Self-Assigned Admin / Unlimited Coins Prevention',
    collection: '/users/{userId}',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /incoming\(\)\.role == 'user'/);
      assert.match(rulesContent, /incoming\(\)\.vipLevel == 0/);
      assert.match(rulesContent, /incoming\(\)\.coins <= 5000/);
      assert.match(rulesContent, /incoming\(\)\.isBanned == false/);
    },
  },
  {
    id: 3,
    name: 'Shadow / Ghost Field Injection (hasAll + hasOnly + affectedKeys)',
    collection: 'all',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /keys\(\)\.hasAll\(/);
      assert.match(rulesContent, /keys\(\)\.hasOnly\(/);
      assert.match(rulesContent, /affectedKeys\(\)\.hasOnly\(/);
    },
  },
  {
    id: 4,
    name: 'Email Spoofing (email_verified == true mandatory)',
    collection: '/admins/{adminId}',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /request\.auth\.token\.email_verified == true/);
      assert.match(rulesContent, /dbehswvxdsbsn@gmail\.com/);
    },
  },
  {
    id: 5,
    name: 'PII Blanket Read Prevention (/users/{userId})',
    collection: '/users/{userId}',
    verifyRuleInvariant: () => {
      assert.doesNotMatch(rulesContent, /allow read:\s*if\s*isSignedIn\(\)\s*;/);
      assert.match(rulesContent, /match \/users\/\{userId\}[\s\S]*?allow get:\s*if isValidId\(userId\) && \(isOwner\(userId\) \|\| isAdmin\(\)\)/);
      assert.match(rulesContent, /match \/users\/\{userId\}[\s\S]*?allow list:\s*if isSignedIn\(\) && \(resource\.data\.id == request\.auth\.uid \|\| isBootstrappedAdmin\(\)\)/);
    },
  },
  {
    id: 6,
    name: 'ID Poisoning Guard (isValidId on single-doc rules)',
    collection: 'all',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /function isValidId\(id\)\s*\{\s*return id is string && id\.size\(\) >= 1 && id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
    },
  },
  {
    id: 7,
    name: 'Orphaned Subcollection Write Prevention (Master Gate)',
    collection: '/rooms/{roomId}/messages/{messageId}',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /exists\(\/databases\/\$\(database\)\/documents\/rooms\/\$\(roomId\)\)/);
    },
  },
  {
    id: 8,
    name: 'Banned User Bypass Blocked in Room',
    collection: '/rooms/{roomId}/messages/{messageId}',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /!\(request\.auth\.uid in get\(\/databases\/\$\(database\)\/documents\/rooms\/\$\(roomId\)\)\.data\.bannedUserIds\)/);
      assert.match(rulesContent, /!\(request\.auth\.uid in existing\(\)\.bannedUserIds\)/);
    },
  },
  {
    id: 9,
    name: 'Room Ownership Hijack Blocked',
    collection: '/rooms/{roomId}',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /incoming\(\)\.ownerId == existing\(\)\.ownerId/);
    },
  },
  {
    id: 10,
    name: 'Value Poisoning on Whitelisted Key Blocked via isValidRoom',
    collection: '/rooms/{roomId}',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /allow update:[\s\S]*?isValidRoom\(incoming\(\)\)/);
      assert.match(rulesContent, /data\.seats is list && data\.seats\.size\(\) >= 1 && data\.seats\.size\(\) <= 24/);
    },
  },
  {
    id: 11,
    name: 'Transaction Terminal State Locking',
    collection: '/transactions/{txId}',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /existing\(\)\.status == 'pending'/);
      assert.match(rulesContent, /match \/transactions\/\{txId\}[\s\S]*?allow delete:\s*if false;/);
    },
  },
  {
    id: 12,
    name: 'Catalog Poisoning by Regular User Blocked',
    collection: '/gifts/{giftId}',
    verifyRuleInvariant: () => {
      assert.match(rulesContent, /match \/gifts\/\{giftId\}[\s\S]*?allow create:\s*if isValidId\(giftId\) && isAdmin\(\)/);
      assert.match(rulesContent, /match \/store_items\/\{itemId\}[\s\S]*?allow create:\s*if isValidId\(itemId\) && isAdmin\(\)/);
    },
  },
];

// Verify all blueprint entities and firestore paths have matching rule blocks
for (const pathKey of Object.keys(blueprint.firestore)) {
  const collectionRoot = pathKey.split('/')[1];
  assert.ok(
    rulesContent.includes(`/${collectionRoot}/`),
    `Missing match block in firestore.rules for collection ${pathKey}`
  );
}

for (const testCase of DIRTY_DOZEN_TESTS) {
  testCase.verifyRuleInvariant();
}

console.log(`All ${DIRTY_DOZEN_TESTS.length} Dirty Dozen invariants & blueprint checks passed.`);
