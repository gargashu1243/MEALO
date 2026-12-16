#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

function loadFirebaseAdmin() {
  const candidates = [
    'firebase-admin/app',
    path.join(rootDir, 'functions/node_modules/firebase-admin/lib/app/index.js'),
  ];

  for (const candidate of candidates) {
    try {
      const appMod = require(candidate);
      const authPath =
        candidate === 'firebase-admin/app'
          ? 'firebase-admin/auth'
          : path.join(rootDir, 'functions/node_modules/firebase-admin/lib/auth/index.js');
      const firestorePath =
        candidate === 'firebase-admin/app'
          ? 'firebase-admin/firestore'
          : path.join(
              rootDir,
              'functions/node_modules/firebase-admin/lib/firestore/index.js'
            );

      return {
        ...appMod,
        ...require(authPath),
        ...require(firestorePath),
      };
    } catch {
      // Try next resolution candidate
    }
  }

  console.error(
    'Unable to locate firebase-admin. Run "cd functions && npm install" first.'
  );
  process.exit(1);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if ((arg === '--email' || arg === '-e') && argv[i + 1]) {
      out.email = argv[i + 1].trim().toLowerCase();
      i += 1;
    } else if ((arg === '--uid' || arg === '-u') && argv[i + 1]) {
      out.uid = argv[i + 1].trim();
      i += 1;
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const email = args.email || process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const uid = args.uid || process.env.ADMIN_UID?.trim();

  if (!email && !uid) {
    console.error(
      'Usage: node scripts/set-admin-claim.mjs --email <admin-email> | --uid <admin-uid>'
    );
    process.exit(1);
  }

  const configPath = path.join(rootDir, 'firebase-applet-config.json');
  const firebaseConfig = JSON.parse(readFileSync(configPath, 'utf8'));

  const {
    initializeApp,
    applicationDefault,
    getAuth,
    getFirestore,
    FieldValue,
  } = loadFirebaseAdmin();

  const app = initializeApp({
    credential: applicationDefault(),
    projectId: firebaseConfig.projectId,
  });

  const auth = getAuth(app);
  const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

  const userRecord = uid
    ? await auth.getUser(uid)
    : await auth.getUserByEmail(email);

  const existingClaims = userRecord.customClaims || {};
  await auth.setCustomUserClaims(userRecord.uid, {
    ...existingClaims,
    admin: true,
    role: 'admin',
  });

  const userRef = db.collection('users').doc(userRecord.uid);
  const existingUserDoc = await userRef.get();
  const displayName =
    userRecord.displayName ||
    (userRecord.email ? userRecord.email.split('@')[0] : 'Canteen Admin');

  const userPayload = {
    uid: userRecord.uid,
    role: 'admin',
    displayName,
    ...(userRecord.email ? { email: userRecord.email.toLowerCase() } : {}),
    status: 'approved',
    preferredLang: 'en',
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (!existingUserDoc.exists) {
    userPayload.createdAt = FieldValue.serverTimestamp();
  }

  await userRef.set(userPayload, { merge: true });

  await db.collection('admins').doc(userRecord.uid).set(
    {
      uid: userRecord.uid,
      email: userRecord.email ? userRecord.email.toLowerCase() : '',
      grantedBy: 'set-admin-claim-script',
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  console.log(
    `Admin claim { admin: true } and Firestore admin records updated for UID ${userRecord.uid}${userRecord.email ? ` (${userRecord.email})` : ''}.`
  );
  console.log(
    'Note: The admin user should sign out and sign back in so the client ID token refreshes.'
  );
}

main().catch((err) => {
  console.error('Failed to set admin custom claim:', err?.message || err);
  process.exit(1);
});
