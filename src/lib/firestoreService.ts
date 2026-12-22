import { signInAnonymously, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  createGoogleProvider,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  compressImageFile,
  makeId,
  sanitizeString,
  toMonthKey,
} from './format';
import {
  FIELD_LIMITS,
  ID_PATTERN,
  normalizeUserIdKey,
  USER_ID_PATTERN,
  type AccountMedia,
  type AccountStatus,
  type Branch,
  type DietEntry,
  type DietPriceHistory,
  type DietType,
  type EmailInvite,
  type LedgerTransaction,
  type MealType,
  type MessAccount,
  type TransactionCategory,
  type TransferRequest,
  type UserIdDirectory,
  type UserMapping,
  type UserRole,
} from '../types/mess';

// ==================== AUTH & USER ID DIRECTORY ====================

let pendingMemberUserIdAuth = false;

export function isPendingMemberUserIdAuth(): boolean {
  return pendingMemberUserIdAuth;
}

export async function signInWithGoogle(loginHint?: string): Promise<User> {
  const provider = createGoogleProvider(loginHint);
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

/**
 * Authenticates a Food Consumer or Food Seller using ONLY the unique User ID
 * created by their Food Manager. Never permits self-registration or Manager escalation.
 */
export async function signInWithMemberUserId(
  entry: UserIdDirectory,
): Promise<
  | { status: 'ok'; mapping: UserMapping }
  | { status: 'needs_linked_gmail' }
  | { status: 'unavailable'; reason: string }
> {
  if (entry.role !== 'consumer' && entry.role !== 'seller') {
    return { status: 'unavailable', reason: 'Only Food Consumer and Food Seller accounts use member User ID sign-in.' };
  }
  if (entry.status !== 'active') {
    return { status: 'unavailable', reason: 'This account is currently inactive. Please contact your Food Manager.' };
  }
  if (!entry.branchId || !entry.accountId) {
    return { status: 'unavailable', reason: 'This User ID is not linked to an active mess branch yet.' };
  }

  pendingMemberUserIdAuth = true;
  try {
    const cred = await signInAnonymously(auth);
    const mapping: UserMapping = {
      uid: cred.user.uid,
      role: entry.role,
      name: sanitizeString(entry.name, FIELD_LIMITS.NAME),
      userId: entry.userId,
      branchId: entry.branchId,
      accountId: entry.accountId,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'users', cred.user.uid), mapping);
    return { status: 'ok', mapping };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (
      code === 'auth/operation-not-allowed' ||
      code === 'auth/admin-restricted-operation'
    ) {
      if (entry.linkedEmail) {
        return { status: 'needs_linked_gmail' };
      }
      return {
        status: 'unavailable',
        reason:
          'User ID-only sign-in requires Anonymous Auth to be enabled in Firebase Authentication, or ask your Food Manager to link a Gmail address to this User ID.',
      };
    }
    throw err;
  } finally {
    pendingMemberUserIdAuth = false;
  }
}

export async function lookupUserIdDirectory(userId: string): Promise<UserIdDirectory | null> {
  const key = normalizeUserIdKey(userId);
  if (!USER_ID_PATTERN.test(key)) return null;
  const path = `userIdDirectory/${key}`;
  try {
    const snap = await getDoc(doc(db, 'userIdDirectory', key));
    if (!snap.exists()) return null;
    return snap.data() as UserIdDirectory;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchUserMapping(uid: string): Promise<UserMapping | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserMapping;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

async function ensureUserIdDirectoryEntry(entry: {
  userId: string;
  role: UserRole;
  name: string;
  branchId?: string;
  accountId?: string;
  authUid?: string;
  linkedEmail?: string;
  ownerManagerUid: string;
  status: AccountStatus;
}): Promise<void> {
  const key = normalizeUserIdKey(entry.userId);
  if (!USER_ID_PATTERN.test(key)) return;
  try {
    const ref = doc(db, 'userIdDirectory', key);
    const snap = await getDoc(ref);
    if (!snap.exists() || snap.data()?.ownerManagerUid === entry.ownerManagerUid) {
      await setDoc(ref, {
        userId: entry.userId.trim(),
        role: entry.role,
        name: sanitizeString(entry.name, FIELD_LIMITS.NAME),
        ...(entry.branchId ? { branchId: entry.branchId } : {}),
        ...(entry.accountId ? { accountId: entry.accountId } : {}),
        ...(entry.authUid ? { authUid: entry.authUid } : {}),
        ...(entry.linkedEmail ? { linkedEmail: sanitizeString(entry.linkedEmail.toLowerCase(), FIELD_LIMITS.EMAIL) } : {}),
        ownerManagerUid: entry.ownerManagerUid,
        status: entry.status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Directory sync warning:', err);
  }
}

export async function resolveOrCreateUserMapping(
  user: User,
): Promise<UserMapping | null> {
  const existing = await fetchUserMapping(user.uid);
  const emailLower = (user.email || '').trim().toLowerCase();

  if (existing) {
    // Keep manager's User ID registered in userIdDirectory without altering existing data
    if (existing.role === 'manager' && user.emailVerified) {
      await ensureUserIdDirectoryEntry({
        userId: existing.userId,
        role: 'manager',
        name: existing.name,
        branchId: existing.branchId,
        accountId: existing.accountId,
        authUid: user.uid,
        linkedEmail: existing.email || emailLower,
        ownerManagerUid: user.uid,
        status: existing.status,
      });
    }
    return existing;
  }

  // Anonymous sessions are strictly reserved for Manager-created Consumer/Seller User ID logins.
  // Never auto-register an anonymous session as a Manager.
  if (user.isAnonymous) {
    return null;
  }

  // Check if a Manager invited this Gmail address as a Consumer or Seller
  if (emailLower && user.emailVerified) {
    try {
      const inviteSnap = await getDoc(doc(db, 'emailInvites', emailLower));
      if (inviteSnap.exists()) {
        const invite = inviteSnap.data() as EmailInvite;
        const mapping: UserMapping = {
          uid: user.uid,
          role: invite.role,
          name: sanitizeString(invite.name, FIELD_LIMITS.NAME),
          userId: invite.userId,
          email: emailLower,
          branchId: invite.branchId,
          accountId: invite.accountId,
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'users', user.uid), mapping);
        return mapping;
      }
    } catch {
      // No invite or permission denied; continue to manager registration check
    }
  }

  // First-time Manager registration requires verified Gmail
  if (!user.emailVerified) {
    throw new Error(
      'This account is not linked to any mess branch yet. Please ask your Food Manager to create your User ID.',
    );
  }

  const baseId = (emailLower.split('@')[0] || 'MGR')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 8);
  const userId = `MGR_${baseId || 'USER'}`;
  const mapping: UserMapping = {
    uid: user.uid,
    role: 'manager',
    name: sanitizeString(user.displayName || 'Mess Manager', FIELD_LIMITS.NAME),
    userId,
    email: emailLower,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', user.uid), mapping);
    await ensureUserIdDirectoryEntry({
      userId,
      role: 'manager',
      name: mapping.name,
      authUid: user.uid,
      linkedEmail: emailLower,
      ownerManagerUid: user.uid,
      status: 'active',
    });
    return mapping;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
  }
}

/**
 * Syncs all accounts in a branch into userIdDirectory so previously created accounts
 * work seamlessly with the updated User ID login screen.
 */
export async function syncBranchUserIdsToDirectory(
  branch: Branch,
  accounts: MessAccount[],
  managerUid: string,
): Promise<void> {
  for (const acc of accounts) {
    await ensureUserIdDirectoryEntry({
      userId: acc.userId,
      role: acc.accountType,
      name: acc.name,
      branchId: branch.id,
      accountId: acc.id,
      authUid: acc.authUid,
      linkedEmail: acc.linkedEmail || (acc.accountType === 'manager' ? branch.managerEmail : undefined),
      ownerManagerUid: managerUid,
      status: acc.status,
    });
  }
}

/**
 * Atomically changes the unique User ID of a Manager, Consumer, or Seller account
 * without deleting or disconnecting any existing branch data, transactions, or Gmail links.
 */
export async function changeAccountUserId(params: {
  branchId: string;
  account: MessAccount;
  newUserId: string;
  managerUid: string;
  userMapping?: UserMapping;
}): Promise<string> {
  const trimmed = params.newUserId.trim();
  if (!USER_ID_PATTERN.test(trimmed)) {
    throw new Error('User ID must be 3-40 characters using only letters, numbers, _ or -.');
  }
  const oldKey = normalizeUserIdKey(params.account.userId);
  const newKey = normalizeUserIdKey(trimmed);

  if (oldKey !== newKey) {
    const existingDirSnap = await getDoc(doc(db, 'userIdDirectory', newKey));
    if (existingDirSnap.exists()) {
      const existingData = existingDirSnap.data() as UserIdDirectory;
      if (existingData.accountId !== params.account.id) {
        throw new Error(`User ID "${trimmed}" is already taken. Please choose a unique User ID.`);
      }
    }
  }

  try {
    const batch = writeBatch(db);

    // 1. Update account doc (never deletes or disconnects history)
    batch.update(doc(db, 'branches', params.branchId, 'accounts', params.account.id), {
      userId: trimmed,
      updatedAt: serverTimestamp(),
    });

    // 2. Replace userIdDirectory entry atomically
    if (oldKey && oldKey !== newKey) {
      const oldDirRef = doc(db, 'userIdDirectory', oldKey);
      const oldDirSnap = await getDoc(oldDirRef);
      if (oldDirSnap.exists() && oldDirSnap.data()?.ownerManagerUid === params.managerUid) {
        batch.delete(oldDirRef);
      }
    }

    batch.set(doc(db, 'userIdDirectory', newKey), {
      userId: trimmed,
      role: params.account.accountType,
      name: params.account.name,
      branchId: params.branchId,
      accountId: params.account.id,
      ...(params.account.authUid ? { authUid: params.account.authUid } : {}),
      ...(params.account.linkedEmail ? { linkedEmail: params.account.linkedEmail.toLowerCase() } : {}),
      ownerManagerUid: params.managerUid,
      status: params.account.status,
      updatedAt: serverTimestamp(),
    });

    // 3. Keep manager branch metadata & user mapping synced
    if (params.account.accountType === 'manager') {
      batch.update(doc(db, 'branches', params.branchId), {
        managerUserId: trimmed,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', params.managerUid), {
        userId: trimmed,
        updatedAt: serverTimestamp(),
      });
    } else if (params.account.authUid) {
      batch.update(doc(db, 'users', params.account.authUid), {
        userId: trimmed,
        updatedAt: serverTimestamp(),
      });
    }

    // 4. Keep emailInvites synced if linked Gmail exists
    if (params.account.linkedEmail && params.account.accountType !== 'manager') {
      const invRef = doc(db, 'emailInvites', params.account.linkedEmail.toLowerCase());
      const invSnap = await getDoc(invRef);
      if (invSnap.exists() && invSnap.data()?.managerUid === params.managerUid) {
        batch.update(invRef, {
          userId: trimmed,
        });
      }
    }

    await batch.commit();
    return trimmed;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userIdDirectory/${newKey}`);
  }
}

// ==================== BRANCHES ====================

export async function fetchManagerBranches(managerUid: string): Promise<Branch[]> {
  const path = 'branches';
  try {
    const q = query(
      collection(db, 'branches'),
      where('managerUid', '==', managerUid),
      limit(25),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Branch, 'id'>) }))
      .sort((a, b) => a.branchName.localeCompare(b.branchName));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchBranchById(branchId: string): Promise<Branch | null> {
  if (!ID_PATTERN.test(branchId)) return null;
  try {
    const snap = await getDoc(doc(db, 'branches', branchId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<Branch, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `branches/${branchId}`);
  }
}

export async function createBranch(params: {
  branchName: string;
  address: string;
  managerName: string;
  managerMobile: string;
  irregularPrice: number;
  userMapping: UserMapping;
  userEmail: string;
}): Promise<Branch> {
  const branchId = makeId('br');
  const mgrAccountId = makeId('mgr');
  const uid = params.userMapping.uid;

  const branchPayload = {
    branchName: sanitizeString(params.branchName, FIELD_LIMITS.NAME),
    address: sanitizeString(params.address, FIELD_LIMITS.ADDRESS),
    managerName: sanitizeString(params.managerName, FIELD_LIMITS.NAME),
    managerMobile: sanitizeString(params.managerMobile, FIELD_LIMITS.MOBILE),
    managerUid: uid,
    managerEmail: sanitizeString(params.userEmail.toLowerCase(), FIELD_LIMITS.EMAIL),
    managerUserId: sanitizeString(params.userMapping.userId, FIELD_LIMITS.USER_ID),
    currentIrregularPrice: Math.max(0, Math.min(FIELD_LIMITS.MAX_DIET_PRICE, params.irregularPrice)),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'branches', branchId), branchPayload);

    const batch = writeBatch(db);
    batch.set(doc(db, 'branches', branchId, 'accounts', mgrAccountId), {
      branchId,
      accountType: 'manager',
      userId: params.userMapping.userId,
      name: branchPayload.managerName,
      mobile: branchPayload.managerMobile,
      address: branchPayload.address,
      status: 'active',
      dietType: 'none',
      linkedEmail: branchPayload.managerEmail,
      authUid: uid,
      hasAvatar: false,
      hasQr: false,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const priceId = makeId('dp');
    const today = new Date().toISOString().slice(0, 10);
    batch.set(doc(db, 'branches', branchId, 'dietPrices', priceId), {
      branchId,
      price: branchPayload.currentIrregularPrice,
      effectiveDate: today,
      note: 'Initial irregular diet price',
      updatedByUid: uid,
      updatedByName: branchPayload.managerName,
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, 'users', uid), {
      name: branchPayload.managerName,
      branchId,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'userIdDirectory', normalizeUserIdKey(params.userMapping.userId)), {
      userId: params.userMapping.userId,
      role: 'manager',
      name: branchPayload.managerName,
      branchId,
      accountId: mgrAccountId,
      authUid: uid,
      linkedEmail: branchPayload.managerEmail,
      ownerManagerUid: uid,
      status: 'active',
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      id: branchId,
      ...branchPayload,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `branches/${branchId}`);
  }
}

export async function updateBranchSettings(
  branchId: string,
  updates: {
    branchName: string;
    address: string;
    managerName: string;
    managerMobile: string;
  },
): Promise<void> {
  try {
    await updateDoc(doc(db, 'branches', branchId), {
      branchName: sanitizeString(updates.branchName, FIELD_LIMITS.NAME),
      address: sanitizeString(updates.address, FIELD_LIMITS.ADDRESS),
      managerName: sanitizeString(updates.managerName, FIELD_LIMITS.NAME),
      managerMobile: sanitizeString(updates.managerMobile, FIELD_LIMITS.MOBILE),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `branches/${branchId}`);
  }
}

// ==================== ACCOUNTS ====================

export async function createMemberAccount(params: {
  branchId: string;
  accountType: 'consumer' | 'seller';
  userId: string;
  name: string;
  mobile: string;
  address: string;
  dietType: DietType;
  linkedEmail?: string;
  status: AccountStatus;
  managerUid: string;
}): Promise<{ account: MessAccount }> {
  const cleanUserId = params.userId.trim();
  const key = normalizeUserIdKey(cleanUserId);
  if (!USER_ID_PATTERN.test(key)) {
    throw new Error('User ID must be 3-40 characters using only letters, numbers, _ or -.');
  }

  const dirSnap = await getDoc(doc(db, 'userIdDirectory', key));
  if (dirSnap.exists()) {
    throw new Error(`User ID "${cleanUserId}" is already in use. Please choose a unique User ID.`);
  }

  const cleanEmail = (params.linkedEmail || '').trim().toLowerCase();
  const accountId = makeId(params.accountType === 'consumer' ? 'con' : 'sel');

  const accountPayload = {
    branchId: params.branchId,
    accountType: params.accountType,
    userId: cleanUserId,
    name: sanitizeString(params.name, FIELD_LIMITS.NAME),
    mobile: sanitizeString(params.mobile, FIELD_LIMITS.MOBILE),
    address: sanitizeString(params.address || '', FIELD_LIMITS.ADDRESS),
    status: params.status,
    dietType: params.accountType === 'consumer' ? params.dietType : ('none' as DietType),
    ...(cleanEmail ? { linkedEmail: sanitizeString(cleanEmail, FIELD_LIMITS.EMAIL) } : {}),
    hasAvatar: false,
    hasQr: false,
    createdByUid: params.managerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'branches', params.branchId, 'accounts', accountId), accountPayload);

    batch.set(doc(db, 'userIdDirectory', key), {
      userId: cleanUserId,
      role: params.accountType,
      name: accountPayload.name,
      branchId: params.branchId,
      accountId,
      ...(cleanEmail ? { linkedEmail: cleanEmail } : {}),
      ownerManagerUid: params.managerUid,
      status: params.status,
      updatedAt: serverTimestamp(),
    });

    if (cleanEmail) {
      batch.set(doc(db, 'emailInvites', cleanEmail), {
        email: cleanEmail,
        role: params.accountType,
        branchId: params.branchId,
        accountId,
        userId: cleanUserId,
        name: accountPayload.name,
        managerUid: params.managerUid,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();

    return {
      account: { id: accountId, ...accountPayload },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `branches/${params.branchId}/accounts/${accountId}`);
  }
}

export async function updateMemberAccount(
  branchId: string,
  account: MessAccount,
  updates: {
    name: string;
    mobile: string;
    address: string;
    status: AccountStatus;
    dietType: DietType;
    linkedEmail?: string;
    userId: string;
  },
  managerUid: string,
): Promise<void> {
  const newEmail = (updates.linkedEmail || '').trim().toLowerCase();
  const newUserId = updates.userId.trim();
  const oldKey = normalizeUserIdKey(account.userId);
  const newKey = normalizeUserIdKey(newUserId);

  if (!USER_ID_PATTERN.test(newKey)) {
    throw new Error('User ID must be 3-40 characters using only letters, numbers, _ or -.');
  }

  if (oldKey !== newKey) {
    const dirSnap = await getDoc(doc(db, 'userIdDirectory', newKey));
    if (dirSnap.exists() && dirSnap.data()?.accountId !== account.id) {
      throw new Error(`User ID "${newUserId}" is already in use. Please choose a unique User ID.`);
    }
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'branches', branchId, 'accounts', account.id), {
      userId: sanitizeString(newUserId, FIELD_LIMITS.USER_ID),
      name: sanitizeString(updates.name, FIELD_LIMITS.NAME),
      mobile: sanitizeString(updates.mobile, FIELD_LIMITS.MOBILE),
      address: sanitizeString(updates.address, FIELD_LIMITS.ADDRESS),
      status: updates.status,
      dietType: account.accountType === 'consumer' ? updates.dietType : 'none',
      linkedEmail: newEmail ? sanitizeString(newEmail, FIELD_LIMITS.EMAIL) : '',
      updatedAt: serverTimestamp(),
    });

    // Update User ID directory atomically
    if (oldKey && oldKey !== newKey) {
      const oldDirSnap = await getDoc(doc(db, 'userIdDirectory', oldKey));
      if (oldDirSnap.exists() && oldDirSnap.data()?.ownerManagerUid === managerUid) {
        batch.delete(doc(db, 'userIdDirectory', oldKey));
      }
    }
    batch.set(doc(db, 'userIdDirectory', newKey), {
      userId: newUserId,
      role: account.accountType,
      name: sanitizeString(updates.name, FIELD_LIMITS.NAME),
      branchId,
      accountId: account.id,
      ...(account.authUid ? { authUid: account.authUid } : {}),
      ...(newEmail ? { linkedEmail: newEmail } : {}),
      ownerManagerUid: managerUid,
      status: updates.status,
      updatedAt: serverTimestamp(),
    });

    if (account.accountType === 'manager') {
      batch.update(doc(db, 'branches', branchId), {
        managerUserId: sanitizeString(newUserId, FIELD_LIMITS.USER_ID),
        managerName: sanitizeString(updates.name, FIELD_LIMITS.NAME),
        managerMobile: sanitizeString(updates.mobile, FIELD_LIMITS.MOBILE),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', managerUid), {
        userId: sanitizeString(newUserId, FIELD_LIMITS.USER_ID),
        name: sanitizeString(updates.name, FIELD_LIMITS.NAME),
        updatedAt: serverTimestamp(),
      });
    } else if (account.authUid) {
      batch.update(doc(db, 'users', account.authUid), {
        name: sanitizeString(updates.name, FIELD_LIMITS.NAME),
        userId: sanitizeString(newUserId, FIELD_LIMITS.USER_ID),
        status: updates.status,
        updatedAt: serverTimestamp(),
      });
    }

    if (newEmail && account.accountType !== 'manager') {
      batch.set(doc(db, 'emailInvites', newEmail), {
        email: newEmail,
        role: account.accountType,
        branchId,
        accountId: account.id,
        userId: sanitizeString(newUserId, FIELD_LIMITS.USER_ID),
        name: sanitizeString(updates.name, FIELD_LIMITS.NAME),
        managerUid,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `branches/${branchId}/accounts/${account.id}`);
  }
}

export async function deleteMemberAccount(branchId: string, account: MessAccount, managerUid: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'branches', branchId, 'accounts', account.id));
    const key = normalizeUserIdKey(account.userId);
    if (key) {
      const dirRef = doc(db, 'userIdDirectory', key);
      const snap = await getDoc(dirRef);
      if (snap.exists() && snap.data()?.ownerManagerUid === managerUid) {
        batch.delete(dirRef);
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `branches/${branchId}/accounts/${account.id}`);
  }
}

// ==================== MEDIA (AVATAR, QR & PAYMENT SLIPS) ====================

export async function uploadAccountMedia(params: {
  branchId: string;
  accountId: string;
  kind: 'avatar' | 'qr';
  file: File;
  updatedByUid: string;
}): Promise<AccountMedia> {
  const maxDim = params.kind === 'avatar' ? 240 : 420;
  const dataUrl = await compressImageFile(params.file, maxDim, 0.72);
  const mediaId = `${params.accountId}_${params.kind}`;

  const payload = {
    branchId: params.branchId,
    accountId: params.accountId,
    kind: params.kind,
    dataUrl,
    updatedByUid: params.updatedByUid,
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'branches', params.branchId, 'media', mediaId), payload);
    batch.update(doc(db, 'branches', params.branchId, 'accounts', params.accountId), {
      ...(params.kind === 'avatar' ? { hasAvatar: true } : { hasQr: true }),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { id: mediaId, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `branches/${params.branchId}/media/${mediaId}`);
  }
}

// ==================== DIET ENTRIES & PRICING ====================

export async function addDietEntry(params: {
  branchId: string;
  account: MessAccount;
  date: string;
  mealType: MealType;
  price: number;
  entryByUid: string;
  entryByName: string;
  entryByRole: UserRole;
  allowOverride?: boolean;
  overrideReason?: string;
}): Promise<DietEntry> {
  if (params.account.dietType !== 'irregular') {
    throw new Error('Manual Diet Entry is only available for Irregular Food Consumer accounts.');
  }

  const baseDietId = `${params.account.id}_${params.date}_${params.mealType}`;
  const isOverride = Boolean(params.allowOverride);
  const dietId = isOverride ? `${baseDietId}_ov_${Date.now().toString(36)}` : baseDietId;
  const txId = `diet_${dietId}`;
  const monthKey = toMonthKey(params.date);

  if (!isOverride) {
    const existingSnap = await getDoc(doc(db, 'branches', params.branchId, 'dietEntries', baseDietId));
    if (existingSnap.exists()) {
      throw new Error(
        `Duplicate diet blocked: ${params.mealType.toUpperCase()} for ${params.account.name} on ${params.date} is already recorded.`,
      );
    }
  }

  const entryPayload = {
    branchId: params.branchId,
    accountId: params.account.id,
    accountName: params.account.name,
    date: params.date,
    monthKey,
    mealType: params.mealType,
    dietType: 'irregular' as const,
    price: Math.max(0, Math.min(FIELD_LIMITS.MAX_DIET_PRICE, params.price)),
    isOverride,
    ...(isOverride && params.overrideReason
      ? { overrideReason: sanitizeString(params.overrideReason, FIELD_LIMITS.OVERRIDE_REASON) }
      : {}),
    txId,
    entryByUid: params.entryByUid,
    entryByName: sanitizeString(params.entryByName, FIELD_LIMITS.NAME),
    entryByRole: params.entryByRole,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const mealLabel = params.mealType.charAt(0).toUpperCase() + params.mealType.slice(1);
  const txPayload = {
    txId,
    branchId: params.branchId,
    accountId: params.account.id,
    accountType: params.account.accountType,
    accountName: params.account.name,
    category: 'diet_charge' as TransactionCategory,
    amount: entryPayload.price,
    signedAmount: -entryPayload.price,
    date: params.date,
    monthKey,
    description: sanitizeString(
      `${mealLabel} Diet (irregular)${isOverride ? ' — Override' : ''}`,
      FIELD_LIMITS.DESCRIPTION,
    ),
    paymentMethod: 'Diet Ledger',
    refId: dietId,
    entryByUid: params.entryByUid,
    entryByName: entryPayload.entryByName,
    entryByRole: params.entryByRole,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'branches', params.branchId, 'dietEntries', dietId), entryPayload);
    batch.set(doc(db, 'branches', params.branchId, 'transactions', txId), txPayload);
    await batch.commit();
    return { id: dietId, ...entryPayload };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `branches/${params.branchId}/dietEntries/${dietId}`);
  }
}

export async function deleteDietEntry(branchId: string, entry: DietEntry): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'branches', branchId, 'dietEntries', entry.id));
    batch.delete(doc(db, 'branches', branchId, 'transactions', entry.txId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `branches/${branchId}/dietEntries/${entry.id}`);
  }
}

export async function updateIrregularDietPrice(params: {
  branchId: string;
  price: number;
  effectiveDate: string;
  note: string;
  updatedByUid: string;
  updatedByName: string;
}): Promise<DietPriceHistory> {
  const priceId = makeId('dp');
  const cleanPrice = Math.max(0, Math.min(FIELD_LIMITS.MAX_DIET_PRICE, params.price));
  const payload = {
    branchId: params.branchId,
    price: cleanPrice,
    effectiveDate: params.effectiveDate,
    note: sanitizeString(params.note || 'Updated irregular diet price', FIELD_LIMITS.NOTE),
    updatedByUid: params.updatedByUid,
    updatedByName: sanitizeString(params.updatedByName, FIELD_LIMITS.NAME),
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'branches', params.branchId, 'dietPrices', priceId), payload);
    batch.update(doc(db, 'branches', params.branchId), {
      currentIrregularPrice: cleanPrice,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { id: priceId, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `branches/${params.branchId}/dietPrices/${priceId}`);
  }
}

export async function applyRegularDietChargesForMonth(params: {
  branchId: string;
  monthKey: string;
  perConsumerCost: number;
  regularConsumers: MessAccount[];
  entryByUid: string;
  entryByName: string;
}): Promise<number> {
  const cleanCost = Math.round(Math.max(0, params.perConsumerCost) * 100) / 100;
  const dateStr = `${params.monthKey}-28`;
  try {
    const batch = writeBatch(db);
    for (const acc of params.regularConsumers) {
      const txId = `regdiet_${params.monthKey.replace('-', '')}_${acc.id}`;
      const txRef = doc(db, 'branches', params.branchId, 'transactions', txId);
      const existing = await getDoc(txRef);
      if (existing.exists()) {
        batch.update(txRef, {
          amount: cleanCost,
          signedAmount: -cleanCost,
          description: `Auto Regular Diet Charge (${params.monthKey})`,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(txRef, {
          txId,
          branchId: params.branchId,
          accountId: acc.id,
          accountType: 'consumer',
          accountName: acc.name,
          category: 'regular_diet_charge',
          amount: cleanCost,
          signedAmount: -cleanCost,
          date: dateStr,
          monthKey: params.monthKey,
          description: `Auto Regular Diet Charge (${params.monthKey})`,
          paymentMethod: 'Auto Calculation',
          refId: params.monthKey,
          entryByUid: params.entryByUid,
          entryByName: sanitizeString(params.entryByName, FIELD_LIMITS.NAME),
          entryByRole: 'manager',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
    return params.regularConsumers.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `branches/${params.branchId}/transactions`);
  }
}

// ==================== MANUAL LEDGER TRANSACTIONS ====================

export async function addManualTransaction(params: {
  branchId: string;
  account: MessAccount;
  category: 'manual_received' | 'manual_spent' | 'goods_supplied';
  amount: number;
  date: string;
  description: string;
  paymentMethod?: string;
  entryByUid: string;
  entryByName: string;
  entryByRole: UserRole;
}): Promise<LedgerTransaction> {
  const txId = makeId('tx');
  const cleanAmount = Math.round(Math.max(0.01, Math.min(FIELD_LIMITS.MAX_AMOUNT, params.amount)) * 100) / 100;
  const signedAmount = params.category === 'manual_received' ? -cleanAmount : cleanAmount;
  const monthKey = toMonthKey(params.date);

  const payload = {
    txId,
    branchId: params.branchId,
    accountId: params.account.id,
    accountType: params.account.accountType,
    accountName: params.account.name,
    category: params.category,
    amount: cleanAmount,
    signedAmount,
    date: params.date,
    monthKey,
    description: sanitizeString(params.description, FIELD_LIMITS.DESCRIPTION),
    paymentMethod: sanitizeString(params.paymentMethod || 'Cash', FIELD_LIMITS.PAYMENT_METHOD),
    entryByUid: params.entryByUid,
    entryByName: sanitizeString(params.entryByName, FIELD_LIMITS.NAME),
    entryByRole: params.entryByRole,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'branches', params.branchId, 'transactions', txId), payload);
    return { id: txId, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `branches/${params.branchId}/transactions/${txId}`);
  }
}

export async function updateLedgerTransaction(
  branchId: string,
  tx: LedgerTransaction,
  updates: {
    amount: number;
    date: string;
    description: string;
    paymentMethod: string;
    category: TransactionCategory;
  },
): Promise<void> {
  const cleanAmount = Math.round(Math.max(0, Math.min(FIELD_LIMITS.MAX_AMOUNT, updates.amount)) * 100) / 100;
  const isNegative =
    updates.category === 'manual_received' ||
    updates.category === 'diet_charge' ||
    updates.category === 'regular_diet_charge' ||
    updates.category === 'transfer_in';
  const signedAmount = isNegative ? -cleanAmount : cleanAmount;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'branches', branchId, 'transactions', tx.id), {
      category: updates.category,
      amount: cleanAmount,
      signedAmount,
      date: updates.date,
      monthKey: toMonthKey(updates.date),
      description: sanitizeString(updates.description, FIELD_LIMITS.DESCRIPTION),
      paymentMethod: sanitizeString(updates.paymentMethod || 'Cash', FIELD_LIMITS.PAYMENT_METHOD),
      updatedAt: serverTimestamp(),
    });
    if (tx.category === 'diet_charge' && tx.refId) {
      batch.update(doc(db, 'branches', branchId, 'dietEntries', tx.refId), {
        price: cleanAmount,
        date: updates.date,
        monthKey: toMonthKey(updates.date),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `branches/${branchId}/transactions/${tx.id}`);
  }
}

export async function deleteLedgerTransaction(branchId: string, tx: LedgerTransaction): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'branches', branchId, 'transactions', tx.id));
    if (tx.category === 'diet_charge' && tx.refId) {
      batch.delete(doc(db, 'branches', branchId, 'dietEntries', tx.refId));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `branches/${branchId}/transactions/${tx.id}`);
  }
}

// ==================== TRANSFERS & APPROVALS (WITH SLIP PHOTO) ====================

export async function createTransferRequest(params: {
  branchId: string;
  sender: MessAccount;
  receiver: MessAccount;
  amount: number;
  description: string;
  date: string;
  initiatedByUid: string;
  slipFile?: File | null;
}): Promise<TransferRequest> {
  if (params.sender.id === params.receiver.id) {
    throw new Error('Sender and receiver accounts must be different.');
  }
  const cleanAmount = Math.round(params.amount * 100) / 100;
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error('Transfer amount must be greater than ₹0.');
  }

  const transferId = makeId('trf');
  const monthKey = toMonthKey(params.date);
  let slipMediaId: string | undefined;
  let slipDataUrl: string | undefined;

  if (params.slipFile) {
    slipDataUrl = await compressImageFile(params.slipFile, 680, 0.72);
    slipMediaId = `slip_${transferId}`;
  }

  const payload = {
    transferId,
    branchId: params.branchId,
    senderAccountId: params.sender.id,
    senderName: params.sender.name,
    senderType: params.sender.accountType,
    receiverAccountId: params.receiver.id,
    receiverName: params.receiver.name,
    receiverType: params.receiver.accountType,
    amount: cleanAmount,
    description: sanitizeString(params.description, FIELD_LIMITS.DESCRIPTION),
    date: params.date,
    monthKey,
    status: 'pending' as const,
    hasSlip: Boolean(slipMediaId),
    ...(slipMediaId ? { slipMediaId } : {}),
    initiatedByUid: params.initiatedByUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'branches', params.branchId, 'transfers', transferId), payload);
    if (slipMediaId && slipDataUrl) {
      batch.set(doc(db, 'branches', params.branchId, 'media', slipMediaId), {
        branchId: params.branchId,
        accountId: params.sender.id,
        kind: 'slip',
        dataUrl: slipDataUrl,
        updatedByUid: params.initiatedByUid,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return { id: transferId, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `branches/${params.branchId}/transfers/${transferId}`);
  }
}

export async function approveTransferRequest(params: {
  branchId: string;
  transfer: TransferRequest;
  managerUid: string;
  managerName: string;
}): Promise<void> {
  const trfRef = doc(db, 'branches', params.branchId, 'transfers', params.transfer.id);
  const outTxId = `trfout_${params.transfer.id}`;
  const inTxId = `trfin_${params.transfer.id}`;
  const outTxRef = doc(db, 'branches', params.branchId, 'transactions', outTxId);
  const inTxRef = doc(db, 'branches', params.branchId, 'transactions', inTxId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(trfRef);
      if (!snap.exists()) throw new Error('Transfer request not found.');
      const current = snap.data() as TransferRequest;
      if (current.status !== 'pending') {
        throw new Error(`This transfer has already been ${current.status}. Duplicate approval prevented.`);
      }

      tx.update(trfRef, {
        status: 'approved',
        reviewedByUid: params.managerUid,
        reviewedByName: sanitizeString(params.managerName, FIELD_LIMITS.NAME),
        updatedAt: serverTimestamp(),
      });

      tx.set(outTxRef, {
        txId: outTxId,
        branchId: params.branchId,
        accountId: current.senderAccountId,
        accountType: current.senderType,
        accountName: current.senderName,
        category: 'transfer_out',
        amount: current.amount,
        signedAmount: current.amount,
        date: current.date,
        monthKey: current.monthKey,
        description: sanitizeString(
          `Transfer to ${current.receiverName}: ${current.description}`,
          FIELD_LIMITS.DESCRIPTION,
        ),
        paymentMethod: 'Account Transfer',
        counterparty: current.receiverName,
        refId: current.transferId,
        entryByUid: params.managerUid,
        entryByName: sanitizeString(params.managerName, FIELD_LIMITS.NAME),
        entryByRole: 'manager',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(inTxRef, {
        txId: inTxId,
        branchId: params.branchId,
        accountId: current.receiverAccountId,
        accountType: current.receiverType,
        accountName: current.receiverName,
        category: 'transfer_in',
        amount: current.amount,
        signedAmount: -current.amount,
        date: current.date,
        monthKey: current.monthKey,
        description: sanitizeString(
          `Transfer from ${current.senderName}: ${current.description}`,
          FIELD_LIMITS.DESCRIPTION,
        ),
        paymentMethod: 'Account Transfer',
        counterparty: current.senderName,
        refId: current.transferId,
        entryByUid: params.managerUid,
        entryByName: sanitizeString(params.managerName, FIELD_LIMITS.NAME),
        entryByRole: 'manager',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('Duplicate approval prevented')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `branches/${params.branchId}/transfers/${params.transfer.id}`);
  }
}

export async function rejectTransferRequest(params: {
  branchId: string;
  transfer: TransferRequest;
  reason: string;
  managerUid: string;
  managerName: string;
}): Promise<void> {
  const trfRef = doc(db, 'branches', params.branchId, 'transfers', params.transfer.id);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(trfRef);
      if (!snap.exists()) throw new Error('Transfer request not found.');
      const current = snap.data() as TransferRequest;
      if (current.status !== 'pending') {
        throw new Error(`This transfer is already ${current.status}.`);
      }
      tx.update(trfRef, {
        status: 'rejected',
        rejectionReason: sanitizeString(params.reason || 'Rejected by manager', FIELD_LIMITS.REJECTION_REASON),
        reviewedByUid: params.managerUid,
        reviewedByName: sanitizeString(params.managerName, FIELD_LIMITS.NAME),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('already')) throw err;
    handleFirestoreError(err, OperationType.UPDATE, `branches/${params.branchId}/transfers/${params.transfer.id}`);
  }
}
