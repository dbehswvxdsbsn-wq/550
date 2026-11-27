import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  FirebaseUser,
  handleFirestoreError,
  isVerifiedFirebaseAdmin,
  OperationType,
} from './firebase';
import {
  Agency,
  AgoraVoiceConfig,
  GiftItem,
  GlobalJackpotBannerState,
  LuckyGiftConfig,
  RechargeAgent,
  RoomBackground,
  RoomChatMessage,
  RoomLiveEvent,
  StoreItem,
  Transaction,
  User,
  VoiceRoom,
} from '../types';

const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function safeId(raw: string, fallbackPrefix = 'doc'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  if (cleaned && ID_REGEX.test(cleaned)) return cleaned;
  return `${fallbackPrefix}_${Date.now()}`.slice(0, 128);
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeOptionalUrl(val: unknown, maxLen = 2048): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      result[k] = v;
    }
  }
  return result as T;
}

function buildPublicProfilePayload(user: User) {
  return stripUndefined({
    id: safeId(user.id, 'user'),
    userCode: clampStr(user.userCode, 32, '1000001') || '1000001',
    username: clampStr(user.username, 64, 'voice_user') || 'voice_user',
    displayName: clampStr(user.displayName, 60, 'مستخدم صوتي') || 'مستخدم صوتي',
    avatar: clampStr(user.avatar, 4096),
    country: clampStr(user.country, 64, 'السعودية'),
    countryFlag: clampStr(user.countryFlag, 16, '🇸🇦'),
    level: clampNum(user.level, 1, 200, 1),
    vipLevel: clampNum(user.vipLevel, 0, 15, 0),
    activeFrameId: clampStr(user.activeFrameId, 128),
    activeEntranceId: clampStr(user.activeEntranceId, 128),
    activeBadgeId: clampStr(user.activeBadgeId, 128),
    activeBubbleId: clampStr(user.activeBubbleId, 128),
    online: Boolean(user.online),
    updatedAt: new Date().toISOString().slice(0, 40),
  });
}

function buildUserAccountPayload(user: User, email?: string, isNewSignup = false) {
  return stripUndefined({
    id: safeId(user.id, 'user'),
    userCode: clampStr(user.userCode, 32, '1000001') || '1000001',
    username: clampStr(user.username, 64, 'voice_user') || 'voice_user',
    displayName: clampStr(user.displayName, 60, 'مستخدم صوتي') || 'مستخدم صوتي',
    ...(email ? { email: clampStr(email, 180) } : {}),
    avatar: clampStr(user.avatar, 4096),
    coverImage: clampStr(user.coverImage, 2048),
    bio: clampStr(user.bio, 300),
    age: clampNum(user.age ?? 22, 13, 120, 22),
    gender: user.gender === 'female' ? 'female' : 'male',
    level: isNewSignup ? 1 : clampNum(user.level, 1, 200, 1),
    vipLevel: isNewSignup ? 0 : clampNum(user.vipLevel, 0, 15, 0),
    coins: isNewSignup ? 5000 : clampNum(user.coins, 0, 1_000_000_000, 5000),
    diamonds: isNewSignup ? 0 : clampNum(user.diamonds, 0, 1_000_000_000, 0),
    country: clampStr(user.country, 64, 'السعودية'),
    countryFlag: clampStr(user.countryFlag, 16, '🇸🇦'),
    followersCount: clampNum(user.followersCount ?? 0, 0, 100_000_000, 0),
    followingCount: clampNum(user.followingCount ?? 0, 0, 100_000_000, 0),
    friendsCount: clampNum(user.friendsCount ?? 0, 0, 100_000_000, 0),
    likesCount: clampNum(user.likesCount ?? 0, 0, 100_000_000, 0),
    visitorsCount: clampNum(user.visitorsCount ?? 0, 0, 100_000_000, 0),
    activeFrameId: clampStr(user.activeFrameId, 128),
    activeEntranceId: clampStr(user.activeEntranceId, 128),
    activeBadgeId: clampStr(user.activeBadgeId, 128),
    activeBubbleId: clampStr(user.activeBubbleId, 128),
    role: 'user',
    isMuted: false,
    isBanned: false,
    online: true,
    createdAt: clampStr(user.createdAt, 40, new Date().toISOString().slice(0, 10)),
    updatedAt: new Date().toISOString().slice(0, 40),
  });
}

export async function ensureFirebaseUserDocs(
  firebaseUser: FirebaseUser,
  defaultProfile: User
): Promise<User> {
  const uid = safeId(firebaseUser.uid, 'user');
  const userPath = `users/${uid}`;
  const publicPath = `public_profiles/${uid}`;

  let existingData: Record<string, unknown> | null = null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      existingData = snap.data() as Record<string, unknown>;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (existingData) {
    const mergedUser: User = {
      ...defaultProfile,
      ...(existingData as Partial<User>),
      id: uid,
      online: true,
    };
    try {
      await setDoc(doc(db, 'public_profiles', uid), buildPublicProfilePayload(mergedUser), {
        merge: true,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, publicPath);
    }
    return mergedUser;
  }

  const freshUser: User = {
    ...defaultProfile,
    id: uid,
    level: 1,
    vipLevel: 0,
    coins: 5000,
    diamonds: 0,
    isMuted: false,
    isBanned: false,
    online: true,
  };

  try {
    await setDoc(
      doc(db, 'users', uid),
      buildUserAccountPayload(freshUser, firebaseUser.email || undefined, true)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userPath);
  }

  try {
    await setDoc(doc(db, 'public_profiles', uid), buildPublicProfilePayload(freshUser));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, publicPath);
  }

  return freshUser;
}

export async function syncOwnProfileToFirestore(
  uid: string,
  updates: Partial<User>
): Promise<void> {
  const cleanUid = safeId(uid, 'user');
  const nowIso = new Date().toISOString().slice(0, 40);
  const userPath = `users/${cleanUid}`;
  const publicPath = `public_profiles/${cleanUid}`;

  const profilePatch: Record<string, unknown> = { updatedAt: nowIso };
  if (typeof updates.displayName === 'string' && updates.displayName.trim()) {
    profilePatch.displayName = clampStr(updates.displayName, 60);
  }
  if (typeof updates.avatar === 'string') profilePatch.avatar = clampStr(updates.avatar, 4096);
  if (typeof updates.coverImage === 'string') {
    profilePatch.coverImage = clampStr(updates.coverImage, 2048);
  }
  if (typeof updates.bio === 'string') profilePatch.bio = clampStr(updates.bio, 300);
  if (typeof updates.country === 'string') profilePatch.country = clampStr(updates.country, 64);
  if (typeof updates.countryFlag === 'string') {
    profilePatch.countryFlag = clampStr(updates.countryFlag, 16);
  }
  if (typeof updates.age === 'number') profilePatch.age = clampNum(updates.age, 13, 120, 22);
  if (updates.gender === 'male' || updates.gender === 'female') {
    profilePatch.gender = updates.gender;
  }

  if (Object.keys(profilePatch).length > 1) {
    try {
      await updateDoc(doc(db, 'users', cleanUid), profilePatch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }

    const publicPatch = stripUndefined({
      ...(profilePatch.displayName ? { displayName: profilePatch.displayName } : {}),
      ...(profilePatch.avatar !== undefined ? { avatar: profilePatch.avatar } : {}),
      ...(profilePatch.country ? { country: profilePatch.country } : {}),
      ...(profilePatch.countryFlag ? { countryFlag: profilePatch.countryFlag } : {}),
      updatedAt: nowIso,
    });
    if (Object.keys(publicPatch).length > 1) {
      try {
        await updateDoc(doc(db, 'public_profiles', cleanUid), publicPatch);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, publicPath);
      }
    }
  }
}

export async function syncCosmeticsEquipToFirestore(
  uid: string,
  patch: {
    activeFrameId?: string;
    activeEntranceId?: string;
    activeBadgeId?: string;
    activeBubbleId?: string;
  }
): Promise<void> {
  const cleanUid = safeId(uid, 'user');
  const nowIso = new Date().toISOString().slice(0, 40);
  const payload = stripUndefined({
    ...(patch.activeFrameId !== undefined
      ? { activeFrameId: clampStr(patch.activeFrameId, 128) }
      : {}),
    ...(patch.activeEntranceId !== undefined
      ? { activeEntranceId: clampStr(patch.activeEntranceId, 128) }
      : {}),
    ...(patch.activeBadgeId !== undefined
      ? { activeBadgeId: clampStr(patch.activeBadgeId, 128) }
      : {}),
    ...(patch.activeBubbleId !== undefined
      ? { activeBubbleId: clampStr(patch.activeBubbleId, 128) }
      : {}),
    updatedAt: nowIso,
  });

  if (Object.keys(payload).length <= 1) return;

  try {
    await updateDoc(doc(db, 'users', cleanUid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${cleanUid}`);
  }
  try {
    await updateDoc(doc(db, 'public_profiles', cleanUid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `public_profiles/${cleanUid}`);
  }
}

export async function recordInventoryPurchaseToFirestore(
  uid: string,
  record: { itemId: string; purchasedAt: string; expiresAt: string }
): Promise<void> {
  const cleanUid = safeId(uid, 'user');
  const cleanItemId = safeId(record.itemId, 'item');
  const path = `users/${cleanUid}/inventory/${cleanItemId}`;
  const payload = {
    id: cleanItemId,
    userId: cleanUid,
    itemId: cleanItemId,
    purchasedAt: clampStr(record.purchasedAt, 40, new Date().toISOString()),
    expiresAt: clampStr(record.expiresAt, 40, new Date().toISOString()),
  };
  try {
    await setDoc(doc(db, 'users', cleanUid, 'inventory', cleanItemId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncWalletToFirestore(
  uid: string,
  wallet: { coins?: number; diamonds?: number; level?: number; vipLevel?: number }
): Promise<void> {
  const cleanUid = safeId(uid, 'user');
  const nowIso = new Date().toISOString().slice(0, 40);
  const payload = stripUndefined({
    ...(typeof wallet.coins === 'number'
      ? { coins: clampNum(wallet.coins, 0, 1_000_000_000, 0) }
      : {}),
    ...(typeof wallet.diamonds === 'number'
      ? { diamonds: clampNum(wallet.diamonds, 0, 1_000_000_000, 0) }
      : {}),
    ...(typeof wallet.level === 'number' ? { level: clampNum(wallet.level, 1, 200, 1) } : {}),
    ...(typeof wallet.vipLevel === 'number'
      ? { vipLevel: clampNum(wallet.vipLevel, 0, 15, 0) }
      : {}),
    updatedAt: nowIso,
  });

  if (Object.keys(payload).length <= 1) return;

  try {
    await updateDoc(doc(db, 'users', cleanUid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${cleanUid}`);
  }

  const publicWallet = stripUndefined({
    ...(payload.level !== undefined ? { level: payload.level } : {}),
    ...(payload.vipLevel !== undefined ? { vipLevel: payload.vipLevel } : {}),
    updatedAt: nowIso,
  });
  if (Object.keys(publicWallet).length > 1) {
    try {
      await updateDoc(doc(db, 'public_profiles', cleanUid), publicWallet);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `public_profiles/${cleanUid}`);
    }
  }
}

export async function syncAdminUserPatchToFirestore(
  targetUser: User,
  patch: Partial<User>
): Promise<void> {
  const cleanUid = safeId(targetUser.id, 'user');
  const nowIso = new Date().toISOString().slice(0, 40);
  const merged = { ...targetUser, ...patch };
  try {
    await setDoc(doc(db, 'users', cleanUid), buildUserAccountPayload(merged), { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${cleanUid}`);
  }
  try {
    await setDoc(
      doc(db, 'public_profiles', cleanUid),
      { ...buildPublicProfilePayload(merged), updatedAt: nowIso },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `public_profiles/${cleanUid}`);
  }
}

export async function publishGiftToFirestore(gift: GiftItem): Promise<void> {
  const id = safeId(gift.id, 'gift');
  const path = `gifts/${id}`;
  const payload = stripUndefined({
    id,
    name: clampStr(gift.name, 80, 'Gift') || 'Gift',
    nameAr: clampStr(gift.nameAr, 80, 'هدية') || 'هدية',
    category: gift.category || 'classic',
    coinPrice: clampNum(gift.coinPrice, 1, 1_000_000_000, 10),
    diamondReward: clampNum(gift.diamondReward, 0, 1_000_000_000, 5),
    icon: clampStr(gift.icon, 32, '🎁') || '🎁',
    imageUrl: sanitizeOptionalUrl(gift.imageUrl),
    videoUrl: sanitizeOptionalUrl(gift.videoUrl),
    soundUrl: sanitizeOptionalUrl(gift.soundUrl),
    effectDurationSec:
      typeof gift.effectDurationSec === 'number'
        ? clampNum(gift.effectDurationSec, 1, 120, 5)
        : undefined,
    accentColor: clampStr(gift.accentColor, 64, '#f59e0b'),
    animationType: gift.animationType || 'particle',
    soundEffect: gift.soundEffect || 'chime',
    vipMinLevel:
      typeof gift.vipMinLevel === 'number' ? clampNum(gift.vipMinLevel, 0, 15, 0) : undefined,
    isLucky: Boolean(gift.isLucky),
    isStarterDefault: Boolean(gift.isStarterDefault),
    descriptionAr: clampStr(gift.descriptionAr, 240),
    updatedAt: new Date().toISOString().slice(0, 40),
  });
  try {
    await setDoc(doc(db, 'gifts', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteGiftFromFirestore(giftId: string): Promise<void> {
  const id = safeId(giftId, 'gift');
  try {
    await deleteDoc(doc(db, 'gifts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `gifts/${id}`);
  }
}

export async function publishStoreItemToFirestore(item: StoreItem): Promise<void> {
  const id = safeId(item.id, 'store');
  const path = `store_items/${id}`;
  const payload = stripUndefined({
    id,
    type: item.type || 'frame',
    nameAr: clampStr(item.nameAr, 80, 'عنصر متجر') || 'عنصر متجر',
    nameEn: clampStr(item.nameEn, 80, 'Store Item'),
    priceCoins: clampNum(item.priceCoins, 0, 1_000_000_000, 1000),
    durationDays: clampNum(item.durationDays, 1, 3650, 30),
    previewUrl: clampStr(item.previewUrl, 2048),
    videoUrl: sanitizeOptionalUrl(item.videoUrl),
    effectDurationSec:
      typeof item.effectDurationSec === 'number'
        ? clampNum(item.effectDurationSec, 1, 120, 5)
        : undefined,
    previewGradient: clampStr(item.previewGradient, 120, 'from-amber-400 to-orange-500'),
    icon: clampStr(item.icon, 32, '👑') || '👑',
    vipLevelReq:
      typeof item.vipLevelReq === 'number' ? clampNum(item.vipLevelReq, 0, 15, 0) : undefined,
    descriptionAr: clampStr(item.descriptionAr, 240),
    updatedAt: new Date().toISOString().slice(0, 40),
  });
  try {
    await setDoc(doc(db, 'store_items', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStoreItemFromFirestore(itemId: string): Promise<void> {
  const id = safeId(itemId, 'store');
  try {
    await deleteDoc(doc(db, 'store_items', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `store_items/${id}`);
  }
}

export async function publishRoomBackgroundToFirestore(bg: RoomBackground): Promise<void> {
  const id = safeId(bg.id, 'roombg');
  const payload = stripUndefined({
    id,
    nameAr: clampStr(bg.nameAr, 80, 'خلفية غرفة') || 'خلفية غرفة',
    imageUrl: clampStr(bg.imageUrl, 2048, 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4'),
    createdAt: clampStr(bg.createdAt, 40, new Date().toISOString().slice(0, 10)),
    updatedAt: new Date().toISOString().slice(0, 40),
  });
  try {
    await setDoc(doc(db, 'room_backgrounds', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `room_backgrounds/${id}`);
  }
}

export async function deleteRoomBackgroundFromFirestore(bgId: string): Promise<void> {
  const id = safeId(bgId, 'roombg');
  try {
    await deleteDoc(doc(db, 'room_backgrounds', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `room_backgrounds/${id}`);
  }
}

export async function upsertRoomToFirestore(room: VoiceRoom): Promise<void> {
  const id = safeId(room.id, 'room');
  const sanitizedSeats = (room.seats || []).slice(0, 24).map((s, idx) =>
    stripUndefined({
      index: typeof s.index === 'number' ? s.index : idx,
      userId: s.userId ? safeId(s.userId, 'u') : null,
      userName: s.userName ? clampStr(s.userName, 60) : undefined,
      userAvatar: s.userAvatar ? clampStr(s.userAvatar, 4096) : undefined,
      vipLevel: typeof s.vipLevel === 'number' ? clampNum(s.vipLevel, 0, 15, 0) : undefined,
      level: typeof s.level === 'number' ? clampNum(s.level, 0, 200, 1) : undefined,
      activeFrameId: s.activeFrameId ? clampStr(s.activeFrameId, 128) : undefined,
      heartPoints: typeof s.heartPoints === 'number' ? clampNum(s.heartPoints, 0, 1_000_000_000, 0) : 0,
      isMuted: Boolean(s.isMuted),
      isLocked: Boolean(s.isLocked),
      isReserved: Boolean(s.isReserved),
      reservedForName: s.reservedForName ? clampStr(s.reservedForName, 60) : undefined,
      isSpeaking: Boolean(s.isSpeaking),
      audioLevel: clampNum(s.audioLevel ?? 0, 0, 100, 0),
    })
  );

  const payload = stripUndefined({
    id,
    roomNo: clampStr(room.roomNo, 24, '1001') || '1001',
    title: clampStr(room.title, 80, 'غرفة صوتية') || 'غرفة صوتية',
    description: clampStr(room.description, 240),
    coverImage: clampStr(room.coverImage, 2048),
    backgroundId: sanitizeOptionalUrl(room.backgroundId, 128),
    backgroundUrl: sanitizeOptionalUrl(room.backgroundUrl, 2048),
    category: room.category || 'chat',
    type: room.type || 'public',
    password: room.password !== undefined ? clampStr(room.password, 32) : undefined,
    ownerId: safeId(room.ownerId, 'owner'),
    ownerName: clampStr(room.ownerName, 60, 'مالك الغرفة') || 'مالك الغرفة',
    ownerAvatar: clampStr(room.ownerAvatar, 4096),
    seatCount: clampNum(room.seatCount, 4, 24, 8),
    seats: sanitizedSeats,
    moderators: (room.moderators || []).slice(0, 20).map((m) => clampStr(m, 128)),
    bannedUserIds: (room.bannedUserIds || []).slice(0, 200).map((b) => clampStr(b, 128)),
    onlineViewersCount: clampNum(room.onlineViewersCount, 0, 1_000_000, 1),
    totalDiamondsEarned: clampNum(room.totalDiamondsEarned, 0, 1_000_000_000, 0),
    tags: (room.tags || []).slice(0, 10).map((tag) => clampStr(tag, 40)),
    currentMusicTrack: room.currentMusicTrack ? clampStr(room.currentMusicTrack, 120) : undefined,
    isLocked: Boolean(room.isLocked),
    announcement: room.announcement ? clampStr(room.announcement, 300) : undefined,
    updatedAt: new Date().toISOString().slice(0, 40),
  });

  try {
    await setDoc(doc(db, 'rooms', id), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${id}`);
  }
}

export async function deleteRoomFromFirestore(roomId: string): Promise<void> {
  const id = safeId(roomId, 'room');
  try {
    await deleteDoc(doc(db, 'rooms', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${id}`);
  }
}

export async function sendRoomMessageToFirestore(
  roomId: string,
  msg: RoomChatMessage
): Promise<void> {
  const cleanRoomId = safeId(roomId, 'room');
  const cleanMsgId = safeId(msg.id, 'msg');
  const path = `rooms/${cleanRoomId}/messages/${cleanMsgId}`;

  const payload = stripUndefined({
    id: cleanMsgId,
    roomId: cleanRoomId,
    senderId: safeId(msg.senderId, 'user'),
    senderName: clampStr(msg.senderName, 60, 'عضو') || 'عضو',
    senderAvatar: clampStr(msg.senderAvatar, 4096),
    vipLevel: clampNum(msg.vipLevel, 0, 15, 0),
    level: clampNum(msg.level, 0, 200, 1),
    text: msg.text ? clampStr(msg.text, 500) : undefined,
    isSystem: Boolean(msg.isSystem),
    giftData: msg.giftData
      ? {
          giftId: safeId(msg.giftData.giftId, 'gift'),
          giftName: clampStr(msg.giftData.giftName, 80),
          giftIcon: clampStr(msg.giftData.giftIcon, 32),
          giftCount: clampNum(msg.giftData.giftCount, 1, 999999, 1),
          targetUserName: clampStr(msg.giftData.targetUserName, 120),
          totalCoins: clampNum(msg.giftData.totalCoins, 0, 1_000_000_000, 0),
        }
      : undefined,
    timestamp: clampStr(msg.timestamp, 40, new Date().toLocaleTimeString()),
    createdAt: Date.now(),
  });

  try {
    await setDoc(doc(db, 'rooms', cleanRoomId, 'messages', cleanMsgId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function sendRoomLiveEventToFirestore(
  roomId: string,
  event: RoomLiveEvent
): Promise<void> {
  const cleanRoomId = safeId(roomId, 'room');
  const cleanEventId = safeId(event.id, 'ev');
  const path = `rooms/${cleanRoomId}/live_events/${cleanEventId}`;

  const payload = stripUndefined({
    id: cleanEventId,
    kind: event.kind,
    roomId: cleanRoomId,
    senderId: safeId(event.senderId, 'user'),
    senderName: clampStr(event.senderName, 60, 'عضو') || 'عضو',
    senderAvatar: event.senderAvatar ? clampStr(event.senderAvatar, 4096) : undefined,
    senderVipLevel:
      typeof event.senderVipLevel === 'number'
        ? clampNum(event.senderVipLevel, 0, 15, 0)
        : undefined,
    senderLevel:
      typeof event.senderLevel === 'number' ? clampNum(event.senderLevel, 0, 200, 1) : undefined,
    createdAt: typeof event.createdAt === 'number' ? event.createdAt : Date.now(),
    gift: event.gift
      ? stripUndefined({
          id: safeId(event.gift.id, 'gift'),
          name: clampStr(event.gift.name, 80, 'Gift'),
          nameAr: clampStr(event.gift.nameAr, 80, 'هدية'),
          category: event.gift.category,
          coinPrice: clampNum(event.gift.coinPrice, 1, 1_000_000_000, 1),
          diamondReward: clampNum(event.gift.diamondReward, 0, 1_000_000_000, 0),
          icon: clampStr(event.gift.icon, 32, '🎁'),
          imageUrl: sanitizeOptionalUrl(event.gift.imageUrl),
          videoUrl: sanitizeOptionalUrl(event.gift.videoUrl),
          soundUrl: sanitizeOptionalUrl(event.gift.soundUrl),
          effectDurationSec:
            typeof event.gift.effectDurationSec === 'number'
              ? clampNum(event.gift.effectDurationSec, 1, 120, 5)
              : undefined,
          accentColor: clampStr(event.gift.accentColor, 64, '#f59e0b'),
          animationType: event.gift.animationType,
          soundEffect: event.gift.soundEffect,
          isLucky: Boolean(event.gift.isLucky),
        })
      : undefined,
    targetSeats: Array.isArray(event.targetSeats) ? event.targetSeats.slice(0, 24) : undefined,
    targetNames: event.targetNames ? clampStr(event.targetNames, 300) : undefined,
    count: typeof event.count === 'number' ? clampNum(event.count, 1, 999999, 1) : undefined,
    comboHits:
      typeof event.comboHits === 'number' ? clampNum(event.comboHits, 1, 999999, 1) : undefined,
    isLucky: event.isLucky,
    luckyMultiplier: event.luckyMultiplier,
    luckyWinCoins: event.luckyWinCoins,
    tierName: event.tierName ? clampStr(event.tierName, 80) : undefined,
    totalCoinsPool: event.totalCoinsPool,
    rewardGifts: Array.isArray(event.rewardGifts) ? event.rewardGifts.slice(0, 10) : undefined,
    rocketLevel: event.rocketLevel,
    rocketNameAr: event.rocketNameAr ? clampStr(event.rocketNameAr, 80) : undefined,
    rocketIcon: event.rocketIcon ? clampStr(event.rocketIcon, 32) : undefined,
    rewardCoins: event.rewardCoins,
    seatIndex: event.seatIndex,
    emoji: event.emoji ? clampStr(event.emoji, 32) : undefined,
    text: event.text ? clampStr(event.text, 500) : undefined,
    isSystem: event.isSystem,
    timestamp: event.timestamp ? clampStr(event.timestamp, 40) : undefined,
  });

  try {
    await setDoc(doc(db, 'rooms', cleanRoomId, 'live_events', cleanEventId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function recordTransactionToFirestore(tx: Transaction): Promise<void> {
  const id = safeId(tx.id, 'tx');
  const payload = stripUndefined({
    id,
    userId: safeId(tx.userId, 'user'),
    userName: clampStr(tx.userName, 60, 'مستخدم') || 'مستخدم',
    type: tx.type,
    coinsDelta: clampNum(tx.coinsDelta, -1_000_000_000, 1_000_000_000, 0),
    diamondsDelta: clampNum(tx.diamondsDelta, -1_000_000_000, 1_000_000_000, 0),
    details: clampStr(tx.details, 300),
    timestamp: clampStr(tx.timestamp, 40, new Date().toISOString().slice(0, 16)),
    status: tx.status || 'completed',
    referenceId: tx.referenceId ? safeId(tx.referenceId, 'ref') : undefined,
  });
  try {
    await setDoc(doc(db, 'transactions', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `transactions/${id}`);
  }
}

export async function upsertAgencyToFirestore(agency: Agency): Promise<void> {
  const id = safeId(agency.id, 'agency');
  const payload = stripUndefined({
    id,
    agencyNo: clampStr(agency.agencyNo, 32, 'AG-100') || 'AG-100',
    name: clampStr(agency.name, 80, 'وكالة') || 'وكالة',
    logo: clampStr(agency.logo, 2048),
    ownerId: safeId(agency.ownerId, 'user'),
    ownerName: clampStr(agency.ownerName, 60, 'مالك') || 'مالك',
    hostCount: clampNum(agency.hostCount, 0, 100000, 0),
    activeHostsCount: clampNum(agency.activeHostsCount, 0, 100000, 0),
    totalDiamondsEarned: clampNum(agency.totalDiamondsEarned, 0, 1_000_000_000, 0),
    netProfitsUSD: clampNum(agency.netProfitsUSD, 0, 1_000_000_000, 0),
    commissionRate: clampNum(agency.commissionRate, 0, 100, 20),
    status: agency.status || 'pending',
    targetDiamondsMonthly: clampNum(agency.targetDiamondsMonthly, 0, 1_000_000_000, 100000),
    createdAt: clampStr(agency.createdAt, 40, new Date().toISOString().slice(0, 10)),
    updatedAt: new Date().toISOString().slice(0, 40),
  });
  try {
    await setDoc(doc(db, 'agencies', id), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `agencies/${id}`);
  }
}

export async function upsertAgentToFirestore(agent: RechargeAgent): Promise<void> {
  const id = safeId(agent.id, 'agent');
  const payload = stripUndefined({
    id,
    agentCode: clampStr(agent.agentCode, 32, 'AGENT-100') || 'AGENT-100',
    name: clampStr(agent.name, 60, 'وكيل') || 'وكيل',
    avatar: clampStr(agent.avatar, 2048),
    balanceCoins: clampNum(agent.balanceCoins, 0, 1_000_000_000, 0),
    totalRechargedCoins: clampNum(agent.totalRechargedCoins, 0, 1_000_000_000, 0),
    totalOperations: clampNum(agent.totalOperations, 0, 10_000_000, 0),
    commissionEarnedCoins: clampNum(agent.commissionEarnedCoins, 0, 1_000_000_000, 0),
    commissionRate: clampNum(agent.commissionRate, 0, 100, 5),
    status: agent.status || 'active',
    updatedAt: new Date().toISOString().slice(0, 40),
  });
  try {
    await setDoc(doc(db, 'agents', id), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `agents/${id}`);
  }
}

export async function syncAppConfigToFirestore(
  configId: 'lucky_config' | 'agora_config' | 'global_jackpot',
  data: LuckyGiftConfig | AgoraVoiceConfig | GlobalJackpotBannerState
): Promise<void> {
  const path = `config/${configId}`;
  const rawRecord = data as unknown as Record<string, unknown>;
  const payload = stripUndefined({
    ...rawRecord,
    id: configId,
    updatedAt: new Date().toISOString().slice(0, 40),
  });
  try {
    await setDoc(doc(db, 'config', configId), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToFirestoreCatalogs(
  callbacks: {
    onGifts: (gifts: GiftItem[], meta?: { serverSynced: boolean; isEmpty: boolean }) => void;
    onStoreItems: (items: StoreItem[], meta?: { serverSynced: boolean; isEmpty: boolean }) => void;
    onBackgrounds: (bgs: RoomBackground[], meta?: { serverSynced: boolean; isEmpty: boolean }) => void;
    onRooms: (rooms: VoiceRoom[], meta?: { serverSynced: boolean; isEmpty: boolean }) => void;
    onPublicProfiles: (profiles: User[]) => void;
    onAgencies?: (agencies: Agency[]) => void;
    onAgents?: (agents: RechargeAgent[]) => void;
    onLuckyConfig: (cfg: LuckyGiftConfig) => void;
    onAgoraConfig: (cfg: AgoraVoiceConfig) => void;
    onGlobalJackpot: (banner: GlobalJackpotBannerState) => void;
  }
): () => void {
  const unsubs: Unsubscribe[] = [];
  let seenGifts = false;
  let seenStore = false;
  let seenBackgrounds = false;
  let seenRooms = false;

  unsubs.push(
    onSnapshot(
      query(collection(db, 'gifts'), where('id', '>', ''), limit(200)),
      (snap) => {
        if (!snap.empty) {
          seenGifts = true;
          callbacks.onGifts(snap.docs.map((d) => d.data() as GiftItem), {
            serverSynced: !snap.metadata.fromCache,
            isEmpty: false,
          });
        } else if (seenGifts || !snap.metadata.fromCache) {
          callbacks.onGifts([], { serverSynced: !snap.metadata.fromCache, isEmpty: true });
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'gifts')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'store_items'), where('id', '>', ''), limit(200)),
      (snap) => {
        if (!snap.empty) {
          seenStore = true;
          callbacks.onStoreItems(snap.docs.map((d) => d.data() as StoreItem), {
            serverSynced: !snap.metadata.fromCache,
            isEmpty: false,
          });
        } else if (seenStore || !snap.metadata.fromCache) {
          callbacks.onStoreItems([], { serverSynced: !snap.metadata.fromCache, isEmpty: true });
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'store_items')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'room_backgrounds'), where('id', '>', ''), limit(100)),
      (snap) => {
        if (!snap.empty) {
          seenBackgrounds = true;
          callbacks.onBackgrounds(snap.docs.map((d) => d.data() as RoomBackground), {
            serverSynced: !snap.metadata.fromCache,
            isEmpty: false,
          });
        } else if (seenBackgrounds || !snap.metadata.fromCache) {
          callbacks.onBackgrounds([], { serverSynced: !snap.metadata.fromCache, isEmpty: true });
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'room_backgrounds')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'rooms'), where('ownerId', '>', ''), limit(100)),
      (snap) => {
        if (!snap.empty) {
          seenRooms = true;
          callbacks.onRooms(snap.docs.map((d) => d.data() as VoiceRoom), {
            serverSynced: !snap.metadata.fromCache,
            isEmpty: false,
          });
        } else if (seenRooms || !snap.metadata.fromCache) {
          callbacks.onRooms([], { serverSynced: !snap.metadata.fromCache, isEmpty: true });
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'rooms')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'public_profiles'), where('id', '>', ''), limit(100)),
      (snap) => {
        if (!snap.empty) {
          const profiles = snap.docs.map((d) => {
            const p = d.data() as Partial<User>;
            return {
              id: p.id || d.id,
              userCode: p.userCode || '1000001',
              username: p.username || 'user',
              displayName: p.displayName || 'مستخدم',
              avatar: p.avatar || '',
              coverImage: '',
              bio: '',
              level: p.level ?? 1,
              vipLevel: p.vipLevel ?? 0,
              coins: 0,
              diamonds: 0,
              country: p.country || 'السعودية',
              countryFlag: p.countryFlag || '🇸🇦',
              followersCount: 0,
              followingCount: 0,
              friendsCount: 0,
              activeFrameId: p.activeFrameId || '',
              activeEntranceId: p.activeEntranceId || '',
              activeBadgeId: p.activeBadgeId || '',
              activeBubbleId: p.activeBubbleId || '',
              isMuted: false,
              isBanned: false,
              online: Boolean(p.online),
              createdAt: new Date().toISOString().slice(0, 10),
            } satisfies User;
          });
          callbacks.onPublicProfiles(profiles);
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'public_profiles')
    )
  );

  if (callbacks.onAgencies) {
    const emitAgencies = callbacks.onAgencies;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'agencies'), where('id', '>', ''), limit(100)),
        (snap) => {
          if (!snap.empty) {
            emitAgencies(snap.docs.map((d) => d.data() as Agency));
          }
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'agencies')
      )
    );
  }

  if (callbacks.onAgents) {
    const emitAgents = callbacks.onAgents;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'agents'), where('id', '>', ''), limit(100)),
        (snap) => {
          if (!snap.empty) {
            emitAgents(snap.docs.map((d) => d.data() as RechargeAgent));
          }
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'agents')
      )
    );
  }

  unsubs.push(
    onSnapshot(
      doc(db, 'config', 'lucky_config'),
      (snap) => {
        if (snap.exists()) {
          callbacks.onLuckyConfig(snap.data() as LuckyGiftConfig);
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'config/lucky_config')
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'config', 'agora_config'),
      (snap) => {
        if (snap.exists()) {
          callbacks.onAgoraConfig(snap.data() as AgoraVoiceConfig);
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'config/agora_config')
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'config', 'global_jackpot'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as GlobalJackpotBannerState;
          if (data?.winnerName && typeof data.createdAt === 'number') {
            callbacks.onGlobalJackpot(data);
          }
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'config/global_jackpot')
    )
  );

  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore unsubscribe errors
      }
    });
  };
}

export function subscribeToOwnUserAndTransactions(
  firebaseUser: FirebaseUser,
  onUserDoc: (user: Partial<User>) => void,
  onTransactions: (txs: Transaction[]) => void,
  onInventory?: (records: { itemId: string; purchasedAt: string; expiresAt: string }[]) => void
): () => void {
  const uid = safeId(firebaseUser.uid, 'user');
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          onUserDoc(snap.data() as Partial<User>);
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, `users/${uid}`)
    )
  );

  const txQuery = isVerifiedFirebaseAdmin(firebaseUser)
    ? query(collection(db, 'transactions'), where('userId', '>', ''), limit(100))
    : query(collection(db, 'transactions'), where('userId', '==', uid), limit(100));

  unsubs.push(
    onSnapshot(
      txQuery,
      (snap) => {
        if (!snap.empty) {
          onTransactions(snap.docs.map((d) => d.data() as Transaction));
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'transactions')
    )
  );

  if (onInventory) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'inventory'), where('userId', '==', uid), limit(100)),
        (snap) => {
          if (!snap.empty) {
            onInventory(
              snap.docs.map((d) => {
                const data = d.data() as {
                  itemId?: string;
                  purchasedAt?: string;
                  expiresAt?: string;
                };
                return {
                  itemId: data.itemId || d.id,
                  purchasedAt: data.purchasedAt || new Date().toISOString(),
                  expiresAt: data.expiresAt || new Date().toISOString(),
                };
              })
            );
          }
        },
        (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/inventory`)
      )
    );
  }

  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore
      }
    });
  };
}

export function subscribeToRoomSubcollections(
  roomId: string,
  callbacks: {
    onMessages: (msgs: RoomChatMessage[]) => void;
    onLiveEvent: (ev: RoomLiveEvent) => void;
  }
): () => void {
  const cleanRoomId = safeId(roomId, 'room');
  const seenEventIds = new Set<string>();
  const mountedAt = Date.now();
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      query(collection(db, 'rooms', cleanRoomId, 'messages'), where('roomId', '==', cleanRoomId), limit(100)),
      (snap) => {
        if (!snap.empty) {
          const msgs = snap.docs
            .map((d) => d.data() as RoomChatMessage & { createdAt?: number })
            .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
          callbacks.onMessages(msgs);
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${cleanRoomId}/messages`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'rooms', cleanRoomId, 'live_events'),
        where('roomId', '==', cleanRoomId),
        limit(50)
      ),
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const ev = change.doc.data() as RoomLiveEvent;
            if (
              ev?.id &&
              !seenEventIds.has(ev.id) &&
              typeof ev.createdAt === 'number' &&
              ev.createdAt >= mountedAt - 15_000
            ) {
              seenEventIds.add(ev.id);
              callbacks.onLiveEvent(ev);
            }
          }
        });
      },
      (error) =>
        handleFirestoreError(error, OperationType.LIST, `rooms/${cleanRoomId}/live_events`)
    )
  );

  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore
      }
    });
  };
}
