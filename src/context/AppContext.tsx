import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  Language,
  User,
  VoiceRoom,
  GiftItem,
  VipTier,
  StoreItem,
  Transaction,
  Agency,
  RechargeAgent,
  StaffMember,
  RoomChatMessage,
  UserInventoryItem,
  ActiveScreenTab,
  RoomSeat,
  RoomBackground,
  LuckyGiftConfig,
  GlobalJackpotBannerState,
  AgoraVoiceConfig,
  RoomLiveEvent,
} from '../types';
import { translations, Translations } from '../utils/i18n';
import {
  INITIAL_USERS,
  INITIAL_ROOMS,
  VIP_TIERS,
  INITIAL_AGENCIES,
  INITIAL_AGENTS,
  INITIAL_STAFF,
  INITIAL_TRANSACTIONS,
  STARTER_DEFAULT_GIFT,
  STARTER_DEFAULT_GIFT_ID,
  LEGACY_MOCK_GIFT_IDS,
  LEGACY_MOCK_STORE_IDS,
  SNAPSHOT_GIFTS,
  SNAPSHOT_STORE_ITEMS,
  SNAPSHOT_ROOM_BACKGROUNDS,
} from '../data/appDefaults';
import { sound } from '../utils/audio';
import { buildVoiceAvatarSvg } from '../utils/voiceProfileOptions';
import { resolveEntranceStageMedia } from '../utils/mediaFormats';
import { agoraVoice, getAgoraConfig } from '../utils/agoraVoice';
import { selfHostedVoice } from '../utils/selfHostedVoice';
import {
  FirebaseStatusSnapshot,
  FirebaseUser,
  getFirebaseStatus,
  isVerifiedFirebaseAdmin,
  registerWithFirebaseEmail,
  signInWithFirebaseEmail,
  signInWithGoogle,
  signOutFirebase,
  subscribeToFirebaseAuth,
  subscribeToFirebaseStatus,
  testConnection,
} from '../utils/firebase';
import {
  deleteGiftFromFirestore,
  deleteRoomBackgroundFromFirestore,
  deleteRoomFromFirestore,
  deleteStoreItemFromFirestore,
  ensureFirebaseUserDocs,
  publishGiftToFirestore,
  publishRoomBackgroundToFirestore,
  publishStoreItemToFirestore,
  recordInventoryPurchaseToFirestore,
  recordTransactionToFirestore,
  sendRoomLiveEventToFirestore,
  sendRoomMessageToFirestore,
  subscribeToFirestoreCatalogs,
  subscribeToOwnUserAndTransactions,
  subscribeToRoomSubcollections,
  syncAdminUserPatchToFirestore,
  syncAppConfigToFirestore,
  syncCosmeticsEquipToFirestore,
  syncOwnProfileToFirestore,
  syncWalletToFirestore,
  upsertAgencyToFirestore,
  upsertAgentToFirestore,
  upsertRoomToFirestore,
} from '../utils/auravoiceFirestore';

interface FlyingGiftState {
  id: string;
  gift: GiftItem;
  count: number;
  senderName: string;
  senderVip: number;
  targetName: string;
}

interface EntranceBannerState {
  id: string;
  userName: string;
  userAvatar?: string;
  vipLevel: number;
  entranceName: string;
  entranceIcon: string;
  entrancePreviewUrl?: string;
  entranceVideoUrl?: string;
  entranceMediaUrl?: string;
  preferVideo?: boolean;
  isVideoEntrance?: boolean;
  durationMs?: number;
  hasExplicitDuration?: boolean;
}

export interface AdminEmailSession {
  token: string;
  email: string;
  displayName: string;
  expiresAt: number;
}

export interface LocalAuthUser {
  uid: string;
  email: string;
  displayName: string;
}

export interface OwnedStoreItemRecord {
  itemId: string;
  purchasedAt: string;
  expiresAt: string;
}

export interface AdminAuthStatus {
  configured: boolean;
  source: 'env' | 'claimed' | 'unclaimed' | 'unknown';
  emailHint: string;
}

interface AppContextType {
  lang: Language;
  setLang: (lang: Language) => void;
  t: Translations;
  currentView: 'user_app' | 'agent_portal' | 'admin_dashboard';
  setCurrentView: (view: 'user_app' | 'agent_portal' | 'admin_dashboard') => void;
  isAdminAccount: boolean;
  adminEmail: string;
  adminSession: AdminEmailSession | null;
  adminAuthStatus: AdminAuthStatus | null;
  refreshAdminAuthStatus: () => Promise<void>;
  claimAdminEmailAccount: (params: {
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<boolean>;
  loginAdminEmailAccount: (email: string, password: string) => Promise<boolean>;
  updateAdminEmailCredentials: (params: {
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  activeTab: ActiveScreenTab;
  setActiveTab: (tab: ActiveScreenTab) => void;
  currentUser: User;
  users: User[];
  rooms: VoiceRoom[];
  roomBackgrounds: RoomBackground[];
  activeRoom: VoiceRoom | null;
  activeRoomMessages: RoomChatMessage[];
  gifts: GiftItem[];
  vipTiers: VipTier[];
  storeItems: StoreItem[];
  agencies: Agency[];
  agents: RechargeAgent[];
  staff: StaffMember[];
  transactions: Transaction[];
  flyingGift: FlyingGiftState | null;
  entranceBanner: EntranceBannerState | null;
  luckyConfig: LuckyGiftConfig;
  updateLuckyConfig: (updates: Partial<LuckyGiftConfig>) => void;
  agoraConfig: AgoraVoiceConfig;
  updateAgoraConfig: (updates: Partial<AgoraVoiceConfig>, resetToDefault?: boolean) => AgoraVoiceConfig;
  bagGifts: Record<string, number>;
  addBagGifts: (items: { giftId: string; count: number }[]) => void;
  consumeBagGift: (giftId: string, count: number) => boolean;
  globalJackpotBanner: GlobalJackpotBannerState | null;
  triggerGlobalJackpotBanner: (payload: Omit<GlobalJackpotBannerState, 'id' | 'createdAt'>) => void;
  evaluateLuckyGiftWin: (
    gift: GiftItem,
    count: number,
    comboHits: number,
    comboCumulativeCoins: number,
    roomTitle?: string
  ) => { won: boolean; multiplier: number; winCoins: number };
  activeModal: 'none' | 'wallet' | 'vip' | 'store' | 'backpack' | 'games' | 'agency' | 'profile' | 'create_room' | 'messages';
  setActiveModal: (modal: 'none' | 'wallet' | 'vip' | 'store' | 'backpack' | 'games' | 'agency' | 'profile' | 'create_room' | 'messages') => void;
  viewingProfileUser: User | null;
  setViewingProfileUser: (u: User | null) => void;

  // Room Role Helpers
  isRoomOwner: (room: VoiceRoom, userId?: string) => boolean;
  isRoomModerator: (room: VoiceRoom, userId?: string) => boolean;
  canManageRoom: (room: VoiceRoom, userId?: string) => boolean;

  // Actions
  joinRoom: (
    roomId: string,
    enteredPassword?: string
  ) => {
    success: boolean;
    reason?: 'banned' | 'password_required' | 'wrong_password' | 'vip_only' | 'locked' | 'not_found';
    message?: string;
  };
  leaveRoom: () => void;
  takeSeat: (seatIndex: number) => void;
  leaveSeat: () => void;
  toggleMic: () => void;
  toggleSeatLock: (seatIndex: number) => void;
  toggleAllSeatsLock: () => void;
  toggleSeatMuteByModerator: (seatIndex: number) => void;
  kickUserFromSeat: (seatIndex: number) => void;
  clearSeatHeartPoints: (seatIndex: number) => void;
  toggleRoomModerator: (roomId: string, targetUserId: string) => { success: boolean; message: string };
  adminToggleRoomModerator: (roomId: string, targetUserId: string) => { success: boolean; message: string };
  banUserFromRoom: (roomId: string, targetUserId: string) => void;
  unbanUserFromRoom: (roomId: string, targetUserId: string) => void;
  updateRoomPrivacySettings: (
    roomId: string,
    updates: {
      title?: string;
      announcement?: string;
      type?: VoiceRoom['type'];
      password?: string;
      isLocked?: boolean;
      backgroundId?: string;
      backgroundUrl?: string;
      coverImage?: string;
    }
  ) => boolean;
  sendRoomMessage: (text: string) => void;
  appendRoomMessage: (msg: RoomChatMessage) => void;
  sendGift: (
    giftId: string,
    count: number,
    targetType: 'speaker' | 'seat' | 'all',
    seatIndex?: number,
    seatIndices?: number[],
    options?: { skipLiveBroadcast?: boolean }
  ) => boolean;
  triggerFlyingGift: (gift: GiftItem, count: number, targetName: string) => void;
  rechargeCoins: (coins: number, paymentMethod: string) => void;
  agentRechargeUser: (agentId: string, targetUserCode: string, coinAmount: number) => { success: boolean; message: string };
  purchaseVip: (level: number, durationMonths: number) => boolean;
  ownedStoreItems: Record<string, OwnedStoreItemRecord>;
  isStoreItemOwned: (itemId: string) => boolean;
  purchaseStoreItem: (itemId: string) => boolean;
  equipInventoryItem: (
    type: 'frame' | 'entrance' | 'badge' | 'bubble' | 'vip',
    itemId: string,
    bypassOwnership?: boolean
  ) => boolean;
  triggerEntranceEffect: (item?: StoreItem) => void;
  clearEntranceBanner: () => void;
  convertDiamondsToCoins: (diamonds: number) => boolean;
  requestWithdrawal: (diamonds: number, bankInfo: string) => boolean;
  createVoiceRoom: (roomData: {
    title: string;
    category: VoiceRoom['category'];
    type: VoiceRoom['type'];
    seatCount: VoiceRoom['seatCount'];
    password?: string;
    backgroundId?: string;
    backgroundUrl?: string;
  }) => void;
  updateUserProfile: (updates: Partial<User>) => void;
  
  // Admin & Staff Actions
  adminAddBalance: (userId: string, coins: number, diamonds: number, note: string) => void;
  adminToggleBan: (userId: string) => void;
  adminToggleMute: (userId: string) => void;
  adminSetVipLevel: (userId: string, level: number) => void;
  adminCloseRoom: (roomId: string) => void;
  adminCreateRoomBackground: (bg: { nameAr: string; imageUrl: string }) => RoomBackground;
  adminDeleteRoomBackground: (bgId: string) => void;
  adminCreateGift: (gift: GiftItem) => void;
  adminUpdateGift: (giftId: string, updates: Partial<GiftItem>) => void;
  adminDeleteGift: (giftId: string) => void;
  adminCreateStoreItem: (item: StoreItem) => void;
  adminUpdateStoreItem: (itemId: string, updates: Partial<StoreItem>) => void;
  adminDeleteStoreItem: (itemId: string) => void;
  adminCreateAgent: (agent: Partial<RechargeAgent>) => void;
  adminTopupAgent: (agentId: string, coins: number) => void;
  adminUpdateAgencyStatus: (agencyId: string, status: 'active' | 'pending' | 'suspended') => void;
  switchUserIdentity: (userId: string) => void;
  triggerSoundboard: (type: 'applause' | 'oud' | 'fanfare' | 'roar' | 'magic') => void;

  // Auth & Server Sync
  authUser: LocalAuthUser | null;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  guestAccessBypass: boolean;
  enterAsGuestDemo: () => void;
  returnToAuthScreen: () => void;
  cloudMessage: string | null;
  registerWithEmailProfile: (params: {
    displayName: string;
    email: string;
    password: string;
    country: string;
    countryFlag: string;
    age: number;
    gender: 'male' | 'female';
    avatar?: string;
  }) => Promise<boolean>;
  loginWithEmail: (email: string, password: string) => Promise<boolean>;
  loginWithGoogle: () => Promise<boolean>;
  firebaseUser: FirebaseUser | null;
  firebaseStatus: FirebaseStatusSnapshot;
  refreshFirebaseConnection: () => Promise<FirebaseStatusSnapshot>;
  publishRoomLiveEvent: (roomId: string, event: RoomLiveEvent) => void;
  subscribeRoomLiveEvents: (cb: (ev: RoomLiveEvent) => void) => () => void;
  signOutCloud: () => Promise<void>;
  purgeMockCatalogs: () => Promise<string>;
}

const LEGACY_GIFT_ID_SET = new Set(LEGACY_MOCK_GIFT_IDS);
const LEGACY_STORE_ID_SET = new Set(LEGACY_MOCK_STORE_IDS);

function stripLegacyMockCosmetics(user: User): User {
  let changed = false;
  const next = { ...user };
  if (next.activeFrameId && LEGACY_STORE_ID_SET.has(next.activeFrameId)) {
    next.activeFrameId = '';
    changed = true;
  }
  if (next.activeEntranceId && LEGACY_STORE_ID_SET.has(next.activeEntranceId)) {
    next.activeEntranceId = '';
    changed = true;
  }
  if (next.activeBadgeId && LEGACY_STORE_ID_SET.has(next.activeBadgeId)) {
    next.activeBadgeId = '';
    changed = true;
  }
  return changed ? next : user;
}

function sanitizeRealGifts(list: GiftItem[]): GiftItem[] {
  return list.filter(
    (g) =>
      Boolean(g?.id) &&
      !g.isStarterDefault &&
      g.id !== STARTER_DEFAULT_GIFT_ID &&
      !LEGACY_GIFT_ID_SET.has(g.id)
  );
}

function sanitizeRealStoreItems(list: StoreItem[]): StoreItem[] {
  return list.filter((item) => Boolean(item?.id) && !LEGACY_STORE_ID_SET.has(item.id));
}

function sanitizeBagGiftsRecord(raw: Record<string, number>): Record<string, number> {
  const clean: Record<string, number> = {};
  Object.entries(raw || {}).forEach(([giftId, count]) => {
    if (
      giftId &&
      !LEGACY_GIFT_ID_SET.has(giftId) &&
      typeof count === 'number' &&
      count > 0
    ) {
      clean[giftId] = count;
    }
  });
  return clean;
}

const LOCAL_ACCOUNTS_KEY = 'auravoice_local_accounts_v1';
const LOCAL_SESSION_KEY = 'auravoice_auth_session_v1';

interface StoredLocalAccount {
  uid: string;
  email: string;
  displayName: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

async function hashLocalPassword(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below when Web Crypto is unavailable
  }
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function readLocalAccounts(): StoredLocalAccount[] {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as StoredLocalAccount[]) : [];
  } catch {
    return [];
  }
}

function writeLocalAccounts(accounts: StoredLocalAccount[]): void {
  try {
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage quota errors
  }
}

function readSavedAuthSession(): LocalAuthUser | null {
  try {
    const raw = localStorage.getItem(LOCAL_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalAuthUser>;
    if (parsed && typeof parsed.uid === 'string' && typeof parsed.email === 'string') {
      return {
        uid: parsed.uid,
        email: parsed.email,
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : 'مستخدم صوتي',
      };
    }
  } catch {
    // ignore
  }
  return null;
}

const ADMIN_EMAIL = (
  import.meta.env.VITE_ADMIN_EMAIL || 'hhsiggidfhkgogfc@gmail.com'
)
  .trim()
  .toLowerCase();

const ADMIN_EMAILS = new Set([
  ADMIN_EMAIL,
  'hhsiggidfhkgogfc@gmail.com',
  'dbehswvxdsbsn@gmail.com',
]);

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>('ar');
  const [currentView, setCurrentViewRaw] = useState<'user_app' | 'agent_portal' | 'admin_dashboard'>('user_app');
  const [activeTab, setActiveTab] = useState<ActiveScreenTab>('room');
  
  // State loaded from localStorage or clean initial defaults
  const [users, setUsers] = useState<User[]>(() => {
    const saved = localStorage.getItem('auravoice_users');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some((u: User) => u.userCode === '2026091')) {
          return parsed.map((u: User) => stripLegacyMockCosmetics(u));
        }
      } catch (e) {
        // ignore
      }
    }
    return INITIAL_USERS.map((u) => stripLegacyMockCosmetics(u));
  });

  const [currentUserId, setCurrentUserId] = useState<string>('user_current');

  const [rooms, setRooms] = useState<VoiceRoom[]>(() => {
    const saved = localStorage.getItem('auravoice_rooms_8mic_v4');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some((r: VoiceRoom) => r.roomNo === '2026091' && r.seats.length === 8)) {
          return parsed.map((r: VoiceRoom) => ({
            ...r,
            seats: Array.isArray(r.seats)
              ? r.seats.map((s) =>
                  s.activeFrameId && LEGACY_STORE_ID_SET.has(s.activeFrameId)
                    ? { ...s, activeFrameId: '' }
                    : s
                )
              : r.seats,
          }));
        }
      } catch (e) {
        // ignore
      }
    }
    return INITIAL_ROOMS;
  });

  const [roomBackgrounds, setRoomBackgrounds] = useState<RoomBackground[]>(() => {
    try {
      const saved = localStorage.getItem('auravoice_room_backgrounds_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return SNAPSHOT_ROOM_BACKGROUNDS;
  });

  const [gifts, setGifts] = useState<GiftItem[]>(() => {
    const saved = localStorage.getItem('auravoice_gifts');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const clean = sanitizeRealGifts(parsed);
          if (clean.length > 0) return clean;
        }
      } catch (e) {
        // ignore
      }
    }
    const snapshotClean = sanitizeRealGifts(SNAPSHOT_GIFTS);
    return snapshotClean.length > 0 ? snapshotClean : [STARTER_DEFAULT_GIFT];
  });

  const [vipTiers] = useState<VipTier[]>(VIP_TIERS);
  const [storeItems, setStoreItems] = useState<StoreItem[]>(() => {
    try {
      const saved = localStorage.getItem('auravoice_store_items_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const clean = sanitizeRealStoreItems(parsed);
          if (clean.length > 0) return clean;
        }
      }
    } catch {
      // ignore
    }
    return sanitizeRealStoreItems(SNAPSHOT_STORE_ITEMS);
  });

  const [agencies, setAgencies] = useState<Agency[]>(() => {
    const saved = localStorage.getItem('auravoice_agencies');
    return saved ? JSON.parse(saved) : INITIAL_AGENCIES;
  });

  const [agents, setAgents] = useState<RechargeAgent[]>(() => {
    const saved = localStorage.getItem('auravoice_agents');
    return saved ? JSON.parse(saved) : INITIAL_AGENTS;
  });

  const [staff, setStaff] = useState<StaffMember[]>(() => {
    const saved = localStorage.getItem('auravoice_staff');
    return saved ? JSON.parse(saved) : INITIAL_STAFF;
  });

  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    const saved = localStorage.getItem('auravoice_transactions');
    return saved ? JSON.parse(saved) : INITIAL_TRANSACTIONS;
  });

  // Active in-room state
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [activeRoomMessages, setActiveRoomMessages] = useState<RoomChatMessage[]>([]);
  const [flyingGift, setFlyingGift] = useState<FlyingGiftState | null>(null);
  const flyingTimerRef = React.useRef<number | null>(null);
  const [entranceBanner, setEntranceBanner] = useState<EntranceBannerState | null>(null);
  const entranceTimerRef = React.useRef<number | null>(null);

  // Lucky Gifts Configuration (Controlled via Admin Dashboard)
  const [luckyConfig, setLuckyConfig] = useState<LuckyGiftConfig>(() => {
    try {
      const saved = localStorage.getItem('auravoice_lucky_config_v1');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return {
      winRatePercent: 75,
      lowMultiplierWeight: 70,
      midMultiplierWeight: 22,
      highMultiplierWeight: 8,
      megaComboThreshold: 1000000,
    };
  });

  const [agoraConfig, setAgoraConfig] = useState<AgoraVoiceConfig>(() => getAgoraConfig());

  // Persistent Backpack Lucky/Bag Gifts (no mock pre-filled items)
  const [bagGifts, setBagGifts] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem('auravoice_bag_gifts_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return sanitizeBagGiftsRecord(parsed as Record<string, number>);
        }
      }
    } catch {
      // ignore
    }
    return {};
  });

  // Persistent Store Ownership Inventory per User (Store purchase -> Backpack -> Equip/Unequip)
  const [ownedStoreInventory, setOwnedStoreInventory] = useState<
    Record<string, Record<string, OwnedStoreItemRecord>>
  >(() => {
    try {
      const saved = localStorage.getItem('auravoice_owned_store_inventory_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return parsed as Record<string, Record<string, OwnedStoreItemRecord>>;
        }
      }
    } catch {
      // ignore
    }
    return {};
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        'auravoice_owned_store_inventory_v1',
        JSON.stringify(ownedStoreInventory)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [ownedStoreInventory]);

  // Global 3-Second Jackpot Ticker Banner across entire app & all rooms
  const [globalJackpotBanner, setGlobalJackpotBanner] = useState<GlobalJackpotBannerState | null>(null);
  const jackpotTimerRef = React.useRef<number | null>(null);
  const lastJackpotIdRef = React.useRef<string | null>(null);

  // Modals
  const [activeModal, setActiveModal] = useState<'none' | 'wallet' | 'vip' | 'store' | 'backpack' | 'games' | 'agency' | 'profile' | 'create_room' | 'messages'>('none');
  const [viewingProfileUser, setViewingProfileUser] = useState<User | null>(null);

  // Local Auth, Firebase Auth & Server Sync State
  const [authUser, setAuthUser] = useState<LocalAuthUser | null>(() => readSavedAuthSession());
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const firebaseUserRef = React.useRef<FirebaseUser | null>(null);
  const [firebaseStatus, setFirebaseStatus] = useState<FirebaseStatusSnapshot>(() =>
    getFirebaseStatus()
  );
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [guestAccessBypass, setGuestAccessBypass] = useState<boolean>(false);
  const [cloudMessage, setCloudMessage] = useState<string | null>(null);

  // Server-verified Admin Email+Password session held strictly in React memory (never persisted to storage)
  const [adminSession, setAdminSession] = useState<AdminEmailSession | null>(null);
  const adminSessionRef = React.useRef<AdminEmailSession | null>(null);
  adminSessionRef.current = adminSession;
  const [adminAuthStatus, setAdminAuthStatus] = useState<AdminAuthStatus | null>(null);
  const activeRoomIdRef = React.useRef<string | null>(activeRoomId);
  activeRoomIdRef.current = activeRoomId;
  const processedCommandIdsRef = React.useRef<Set<string>>(new Set());
  const firestoreRoomIdsRef = React.useRef<Set<string>>(new Set());
  const roomLiveEventListenersRef = React.useRef<Set<(ev: RoomLiveEvent) => void>>(new Set());
  const hasSeededFirestoreCatalogRef = React.useRef<{
    gifts: boolean;
    store: boolean;
    backgrounds: boolean;
    rooms: boolean;
  }>({ gifts: false, store: false, backgrounds: false, rooms: false });
  const hasFirestoreCatalogRef = React.useRef<{
    gifts: boolean;
    store: boolean;
    backgrounds: boolean;
    rooms: boolean;
  }>({ gifts: false, store: false, backgrounds: false, rooms: false });

  const refreshAdminAuthStatus = React.useCallback(async () => {
    try {
      const res = await fetch('/api/admin/auth/status', { cache: 'no-store' });
      if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return;
      const data = (await res.json()) as Partial<AdminAuthStatus>;
      setAdminAuthStatus({
        configured: Boolean(data.configured),
        source:
          data.source === 'env' || data.source === 'claimed' || data.source === 'unclaimed'
            ? data.source
            : 'unknown',
        emailHint: typeof data.emailHint === 'string' ? data.emailHint : '',
      });
    } catch {
      // ignore on offline/serverless
    }
  }, []);

  useEffect(() => {
    void refreshAdminAuthStatus();
  }, [refreshAdminAuthStatus]);

  useEffect(() => {
    return subscribeToFirebaseStatus(setFirebaseStatus);
  }, []);

  // Exclusive Admin Account Check (Server-Verified Admin Session OR Verified Firebase Bootstrapped Admin)
  const isAdminAccount = Boolean(adminSession) || isVerifiedFirebaseAdmin(firebaseUser);

  const setCurrentView = (view: 'user_app' | 'agent_portal' | 'admin_dashboard') => {
    if (view === 'admin_dashboard' && !isAdminAccount) {
      setCurrentViewRaw('user_app');
      return;
    }
    setCurrentViewRaw(view);
  };

  useEffect(() => {
    if (currentView === 'admin_dashboard' && !isAdminAccount) {
      setCurrentViewRaw('user_app');
    }
  }, [currentView, isAdminAccount]);

  const upsertUserIntoState = (userObj: User) => {
    setUsers((prev) => {
      const exists = prev.some((u) => u.id === userObj.id);
      if (exists) {
        return prev.map((u) => (u.id === userObj.id ? { ...u, ...userObj } : u));
      }
      return [userObj, ...prev];
    });
  };

  const buildAuthenticatedVoiceUser = (params: {
    uid: string;
    displayName: string;
    country: string;
    countryFlag: string;
    age: number;
    gender: 'male' | 'female';
    avatar?: string;
  }): User => {
    const cleanName = params.displayName.trim() || 'مستخدم صوتي';
    const rawSlug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
    const username = `${rawSlug || 'voice_user'}_${params.uid.slice(0, 5)}`;
    const userCode = String(Math.floor(1000000 + Math.random() * 8999999));
    const safeAvatar =
      params.avatar && params.avatar.trim().length > 0 && params.avatar.trim().length <= 1024
        ? params.avatar.trim()
        : buildVoiceAvatarSvg(params.gender, cleanName);

    return {
      id: params.uid,
      userCode,
      username,
      displayName: cleanName,
      avatar: safeAvatar,
      coverImage: '',
      bio: 'عضو جديد في غرف الدردشة الصوتية 🎙️',
      age: params.age,
      gender: params.gender,
      level: 1,
      vipLevel: 0,
      coins: 5000,
      diamonds: 0,
      country: params.country,
      countryFlag: params.countryFlag,
      followersCount: 0,
      followingCount: 0,
      friendsCount: 0,
      likesCount: 0,
      visitorsCount: 0,
      isMuted: false,
      isBanned: false,
      online: true,
      createdAt: new Date().toISOString().slice(0, 10),
    };
  };

  const currentUser = users.find((u) => u.id === currentUserId) || users[0];
  const rawActiveRoom = rooms.find((r) => r.id === activeRoomId) || null;
  const activeRoom: VoiceRoom | null = rawActiveRoom
    ? {
        ...rawActiveRoom,
        seatCount: 8,
        seats: Array.from({ length: 8 }, (_, idx) => {
          const existing = rawActiveRoom.seats?.[idx];
          if (existing && (!existing.userId || !existing.userId.startsWith('u_s'))) {
            return {
              ...existing,
              index: idx,
              heartPoints: existing.heartPoints ?? 0,
            };
          }
          return {
            index: idx,
            userId: null,
            heartPoints: 0,
            isMuted: false,
            isLocked: false,
            isReserved: false,
            isSpeaking: false,
            audioLevel: 0,
          };
        }),
      }
    : null;
  const t = translations[lang];

  // Sync to localStorage
  useEffect(() => {
    localStorage.setItem('auravoice_users', JSON.stringify(users));
  }, [users]);
  useEffect(() => {
    localStorage.setItem('auravoice_rooms_8mic_v4', JSON.stringify(rooms));
  }, [rooms]);
  useEffect(() => {
    localStorage.setItem('auravoice_gifts', JSON.stringify(sanitizeRealGifts(gifts)));
  }, [gifts]);
  useEffect(() => {
    localStorage.setItem('auravoice_agencies', JSON.stringify(agencies));
  }, [agencies]);
  useEffect(() => {
    localStorage.setItem('auravoice_agents', JSON.stringify(agents));
  }, [agents]);
  useEffect(() => {
    localStorage.setItem('auravoice_transactions', JSON.stringify(transactions));
  }, [transactions]);
  useEffect(() => {
    localStorage.setItem('auravoice_lucky_config_v1', JSON.stringify(luckyConfig));
  }, [luckyConfig]);
  useEffect(() => {
    localStorage.setItem('auravoice_bag_gifts_v1', JSON.stringify(bagGifts));
  }, [bagGifts]);
  useEffect(() => {
    localStorage.setItem('auravoice_store_items_v1', JSON.stringify(storeItems));
  }, [storeItems]);
  useEffect(() => {
    localStorage.setItem('auravoice_room_backgrounds_v1', JSON.stringify(roomBackgrounds));
  }, [roomBackgrounds]);

  // Restore saved local auth user profile + observe Firebase Auth state on mount
  useEffect(() => {
    const saved = readSavedAuthSession();
    if (saved) {
      setAuthUser(saved);
      const matched = users.find((u) => u.id === saved.uid);
      if (matched) {
        setCurrentUserId(matched.id);
      }
      setGuestAccessBypass(false);
    }

    const unsubAuth = subscribeToFirebaseAuth((fbUser) => {
      firebaseUserRef.current = fbUser;
      setFirebaseUser(fbUser);
      setAuthReady(true);

      if (fbUser) {
        const cleanEmail = (fbUser.email || '').trim().toLowerCase();
        const displayName = fbUser.displayName?.trim() || cleanEmail.split('@')[0] || 'مستخدم صوتي';
        const sessionObj: LocalAuthUser = {
          uid: fbUser.uid,
          email: cleanEmail,
          displayName,
        };
        setAuthUser(sessionObj);
        try {
          localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(sessionObj));
        } catch {
          // ignore
        }
        setGuestAccessBypass(false);

        const defaultProfile = buildAuthenticatedVoiceUser({
          uid: fbUser.uid,
          displayName,
          country: 'السعودية',
          countryFlag: '🇸🇦',
          age: 22,
          gender: 'male',
          avatar: fbUser.photoURL || undefined,
        });

        void ensureFirebaseUserDocs(fbUser, defaultProfile)
          .then((syncedUser) => {
            upsertUserIntoState(syncedUser);
            setCurrentUserId(syncedUser.id);
            setCloudMessage(`تم الربط بقاعدة بيانات Firebase (${firebaseStatus.projectId}) بنجاح.`);
          })
          .catch((err) => {
            console.warn('Firestore user bootstrap error:', err);
          });
      }
    });

    return () => {
      unsubAuth();
    };
  }, []);

  // Attach Firestore real-time listeners strictly AFTER authReady && firebaseUser authenticated
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const unsubCatalogs = subscribeToFirestoreCatalogs({
      onGifts: (fsGifts, meta) => {
        if (fsGifts.length > 0) {
          hasFirestoreCatalogRef.current.gifts = true;
          const clean = sanitizeRealGifts(fsGifts);
          setGifts(clean.length > 0 ? clean : [STARTER_DEFAULT_GIFT]);
        } else if (meta?.isEmpty && meta?.serverSynced) {
          if (
            isVerifiedFirebaseAdmin(firebaseUser) &&
            !hasSeededFirestoreCatalogRef.current.gifts
          ) {
            hasSeededFirestoreCatalogRef.current.gifts = true;
            const localReal = sanitizeRealGifts(gifts);
            if (localReal.length > 0) {
              hasFirestoreCatalogRef.current.gifts = true;
              localReal.forEach((g) => void publishGiftToFirestore(g).catch(() => {}));
            }
          } else if (hasFirestoreCatalogRef.current.gifts) {
            setGifts([STARTER_DEFAULT_GIFT]);
          }
        }
      },
      onStoreItems: (fsItems, meta) => {
        if (fsItems.length > 0) {
          hasFirestoreCatalogRef.current.store = true;
          const clean = sanitizeRealStoreItems(fsItems);
          setStoreItems(clean);
        } else if (meta?.isEmpty && meta?.serverSynced) {
          if (
            isVerifiedFirebaseAdmin(firebaseUser) &&
            !hasSeededFirestoreCatalogRef.current.store
          ) {
            hasSeededFirestoreCatalogRef.current.store = true;
            const localReal = sanitizeRealStoreItems(storeItems);
            if (localReal.length > 0) {
              hasFirestoreCatalogRef.current.store = true;
              localReal.forEach((s) => void publishStoreItemToFirestore(s).catch(() => {}));
            }
          } else if (hasFirestoreCatalogRef.current.store) {
            setStoreItems([]);
          }
        }
      },
      onBackgrounds: (fsBgs, meta) => {
        if (fsBgs.length > 0) {
          hasFirestoreCatalogRef.current.backgrounds = true;
          setRoomBackgrounds(fsBgs);
        } else if (meta?.isEmpty && meta?.serverSynced) {
          if (
            isVerifiedFirebaseAdmin(firebaseUser) &&
            !hasSeededFirestoreCatalogRef.current.backgrounds
          ) {
            hasSeededFirestoreCatalogRef.current.backgrounds = true;
            if (roomBackgrounds.length > 0) {
              hasFirestoreCatalogRef.current.backgrounds = true;
              roomBackgrounds.forEach((bg) =>
                void publishRoomBackgroundToFirestore(bg).catch(() => {})
              );
            }
          } else if (hasFirestoreCatalogRef.current.backgrounds) {
            setRoomBackgrounds([]);
          }
        }
      },
      onRooms: (fsRooms, meta) => {
        if (fsRooms.length > 0) {
          hasFirestoreCatalogRef.current.rooms = true;
          firestoreRoomIdsRef.current = new Set(fsRooms.map((r) => r.id));
          setRooms((prev) => {
            const byId = new Map<string, VoiceRoom>();
            fsRooms.forEach((r) => byId.set(r.id, r));
            prev.forEach((r) => {
              if (!byId.has(r.id)) byId.set(r.id, r);
            });
            return Array.from(byId.values());
          });
        } else if (
          meta?.isEmpty &&
          meta?.serverSynced &&
          isVerifiedFirebaseAdmin(firebaseUser) &&
          !hasSeededFirestoreCatalogRef.current.rooms
        ) {
          hasSeededFirestoreCatalogRef.current.rooms = true;
          rooms.forEach((r) => {
            firestoreRoomIdsRef.current.add(r.id);
            void upsertRoomToFirestore(r).catch(() => {});
          });
        }
      },
      onPublicProfiles: (profiles) => {
        if (profiles.length === 0) return;
        setUsers((prev) => {
          const byId = new Map<string, User>();
          prev.forEach((u) => byId.set(u.id, u));
          profiles.forEach((p) => {
            const existing = byId.get(p.id);
            if (existing) {
              byId.set(p.id, {
                ...existing,
                displayName: p.displayName || existing.displayName,
                avatar: p.avatar || existing.avatar,
                country: p.country || existing.country,
                countryFlag: p.countryFlag || existing.countryFlag,
                level: p.level ?? existing.level,
                vipLevel: p.vipLevel ?? existing.vipLevel,
                activeFrameId: p.activeFrameId ?? existing.activeFrameId,
                activeEntranceId: p.activeEntranceId ?? existing.activeEntranceId,
                activeBadgeId: p.activeBadgeId ?? existing.activeBadgeId,
                activeBubbleId: p.activeBubbleId ?? existing.activeBubbleId,
                online: p.online,
              });
            } else {
              byId.set(p.id, p);
            }
          });
          return Array.from(byId.values());
        });
      },
      onAgencies: (fsAgencies) => {
        if (fsAgencies.length === 0) return;
        setAgencies((prev) => {
          const byId = new Map<string, Agency>();
          prev.forEach((a) => byId.set(a.id, a));
          fsAgencies.forEach((a) => byId.set(a.id, a));
          return Array.from(byId.values());
        });
      },
      onAgents: (fsAgents) => {
        if (fsAgents.length === 0) return;
        setAgents((prev) => {
          const byId = new Map<string, RechargeAgent>();
          prev.forEach((a) => byId.set(a.id, a));
          fsAgents.forEach((a) => byId.set(a.id, a));
          return Array.from(byId.values());
        });
      },
      onLuckyConfig: (cfg) => {
        setLuckyConfig((prev) => ({ ...prev, ...cfg }));
      },
      onAgoraConfig: (cfg) => {
        const applied = agoraVoice.setConfig(cfg, true);
        setAgoraConfig(applied);
      },
      onGlobalJackpot: (banner) => {
        if (banner?.id && lastJackpotIdRef.current !== banner.id && Date.now() - banner.createdAt < 10_000) {
          lastJackpotIdRef.current = banner.id;
          if (jackpotTimerRef.current) window.clearTimeout(jackpotTimerRef.current);
          setGlobalJackpotBanner(banner);
          jackpotTimerRef.current = window.setTimeout(() => {
            setGlobalJackpotBanner(null);
            jackpotTimerRef.current = null;
          }, 3000);
        }
      },
    });

    const unsubOwn = subscribeToOwnUserAndTransactions(
      firebaseUser,
      (userPatch) => {
        setUsers((prev) =>
          prev.map((u) => (u.id === firebaseUser.uid ? { ...u, ...userPatch } : u))
        );
      },
      (fsTxs) => {
        setTransactions((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          const incoming = fsTxs.filter((tx) => tx?.id && !seen.has(tx.id));
          return incoming.length > 0 ? [...incoming, ...prev] : prev;
        });
      },
      (fsInventory) => {
        if (fsInventory.length === 0) return;
        setOwnedStoreInventory((prev) => {
          const existingMap = { ...(prev[firebaseUser.uid] || {}) };
          for (const rec of fsInventory) {
            if (rec?.itemId) {
              existingMap[rec.itemId] = rec;
            }
          }
          return {
            ...prev,
            [firebaseUser.uid]: existingMap,
          };
        });
      }
    );

    return () => {
      unsubCatalogs();
      unsubOwn();
    };
  }, [authReady, firebaseUser?.uid]);

  // Attach Firestore active room subcollections (messages & live events)
  useEffect(() => {
    if (!authReady || !firebaseUser || !activeRoomId) return;
    if (!firestoreRoomIdsRef.current.has(activeRoomId)) return;

    return subscribeToRoomSubcollections(activeRoomId, {
      onMessages: (fsMsgs) => {
        setActiveRoomMessages((prev) => {
          const byId = new Map<string, RoomChatMessage>();
          prev.forEach((m) => byId.set(m.id, m));
          fsMsgs.forEach((m) => byId.set(m.id, m));
          return Array.from(byId.values()).slice(-120);
        });
      },
      onLiveEvent: (ev) => {
        roomLiveEventListenersRef.current.forEach((cb) => {
          try {
            cb(ev);
          } catch {
            // ignore
          }
        });
      },
    });
  }, [authReady, firebaseUser?.uid, activeRoomId]);

  // Authoritative Server Catalog Ref
  const serverCatalogRef = React.useRef<{
    loaded: boolean;
    gifts: GiftItem[];
    storeItems: StoreItem[];
    roomBackgrounds: RoomBackground[];
    deletedGiftIds: string[];
    deletedStoreIds: string[];
    deletedBackgroundIds: string[];
  }>({
    loaded: false,
    gifts: [],
    storeItems: [],
    roomBackgrounds: [],
    deletedGiftIds: [],
    deletedStoreIds: [],
    deletedBackgroundIds: [],
  });

  const applyMergedCatalog = React.useCallback(() => {
    if (!serverCatalogRef.current.loaded) return;
    if (!hasFirestoreCatalogRef.current.gifts) {
      const deletedGiftSet = new Set(serverCatalogRef.current.deletedGiftIds);
      const mergedGifts = sanitizeRealGifts(
        serverCatalogRef.current.gifts.filter((g) => g?.id && !deletedGiftSet.has(g.id))
      );
      setGifts(mergedGifts.length > 0 ? mergedGifts : [STARTER_DEFAULT_GIFT]);
    }

    if (!hasFirestoreCatalogRef.current.store) {
      const deletedStoreSet = new Set(serverCatalogRef.current.deletedStoreIds);
      const mergedStore = sanitizeRealStoreItems(
        serverCatalogRef.current.storeItems.filter((item) => item?.id && !deletedStoreSet.has(item.id))
      );
      setStoreItems(mergedStore);
    }

    if (!hasFirestoreCatalogRef.current.backgrounds) {
      const deletedBgSet = new Set(serverCatalogRef.current.deletedBackgroundIds);
      const mergedBgs = serverCatalogRef.current.roomBackgrounds.filter(
        (bg) => bg?.id && !deletedBgSet.has(bg.id)
      );
      setRoomBackgrounds(mergedBgs);
    }
  }, []);

  const lastServerVersionsRef = React.useRef<{ catalog: number; dashboard: number }>({
    catalog: 0,
    dashboard: 0,
  });

  const handleServerCatalogPayload = React.useCallback(
    (payload: {
      version?: number;
      gifts?: GiftItem[];
      storeItems?: StoreItem[];
      roomBackgrounds?: RoomBackground[];
      deletedGiftIds?: string[];
      deletedStoreIds?: string[];
      deletedBackgroundIds?: string[];
    }) => {
      if (!payload || typeof payload !== 'object') return;
      if (typeof payload.version === 'number') {
        lastServerVersionsRef.current.catalog = payload.version;
      }
      serverCatalogRef.current = {
        loaded: true,
        gifts: Array.isArray(payload.gifts) ? sanitizeRealGifts(payload.gifts) : [],
        storeItems: Array.isArray(payload.storeItems)
          ? sanitizeRealStoreItems(payload.storeItems)
          : [],
        roomBackgrounds: Array.isArray(payload.roomBackgrounds) ? payload.roomBackgrounds : [],
        deletedGiftIds: Array.isArray(payload.deletedGiftIds)
          ? payload.deletedGiftIds.map(String)
          : serverCatalogRef.current.deletedGiftIds,
        deletedStoreIds: Array.isArray(payload.deletedStoreIds)
          ? payload.deletedStoreIds.map(String)
          : serverCatalogRef.current.deletedStoreIds,
        deletedBackgroundIds: Array.isArray(payload.deletedBackgroundIds)
          ? payload.deletedBackgroundIds.map(String)
          : serverCatalogRef.current.deletedBackgroundIds,
      };
      applyMergedCatalog();
    },
    [applyMergedCatalog]
  );

  const applyServerDashboardState = React.useCallback((state: Record<string, unknown>) => {
    if (!state || typeof state !== 'object') return;

    if (state.luckyConfig && typeof state.luckyConfig === 'object' && !Array.isArray(state.luckyConfig)) {
      setLuckyConfig((prev) => ({
        ...prev,
        ...(state.luckyConfig as Partial<LuckyGiftConfig>),
      }));
    }

    if (state.agoraConfig && typeof state.agoraConfig === 'object' && !Array.isArray(state.agoraConfig)) {
      const applied = agoraVoice.setConfig(state.agoraConfig as Partial<AgoraVoiceConfig>, true);
      setAgoraConfig(applied);
    }

    if (state.userOverrides && typeof state.userOverrides === 'object' && !Array.isArray(state.userOverrides)) {
      const overrides = state.userOverrides as Record<string, Record<string, unknown>>;
      const entries = Object.entries(overrides);
      if (entries.length > 0) {
        setUsers((prev) =>
          prev.map((u) => {
            const patch = overrides[u.id];
            if (!patch || typeof patch !== 'object') return u;
            return {
              ...u,
              ...(typeof patch.coins === 'number' ? { coins: Math.max(0, patch.coins) } : {}),
              ...(typeof patch.diamonds === 'number'
                ? { diamonds: Math.max(0, patch.diamonds) }
                : {}),
              ...(typeof patch.isBanned === 'boolean' ? { isBanned: patch.isBanned } : {}),
              ...(typeof patch.isMuted === 'boolean' ? { isMuted: patch.isMuted } : {}),
              ...(typeof patch.vipLevel === 'number' ? { vipLevel: patch.vipLevel } : {}),
            };
          })
        );
      }
    }

    const closedRoomIds = Array.isArray(state.closedRoomIds)
      ? state.closedRoomIds.map(String)
      : [];
    const closedSet = new Set(closedRoomIds);
    if (activeRoomIdRef.current && closedSet.has(activeRoomIdRef.current)) {
      setActiveRoomId(null);
      setActiveRoomMessages([]);
      setFlyingGift(null);
      setEntranceBanner(null);
    }

    const customRooms = Array.isArray(state.customRooms)
      ? (state.customRooms as VoiceRoom[])
      : [];
    const roomModOverrides =
      state.roomModOverrides && typeof state.roomModOverrides === 'object'
        ? (state.roomModOverrides as Record<
            string,
            { moderators?: string[]; bannedUserIds?: string[] }
          >)
        : {};

    if (closedSet.size > 0 || customRooms.length > 0 || Object.keys(roomModOverrides).length > 0) {
      setRooms((prev) => {
        const byId = new Map<string, VoiceRoom>();
        for (const r of prev) {
          if (!closedSet.has(r.id)) {
            byId.set(r.id, r);
          }
        }
        for (const cr of customRooms) {
          if (cr?.id && !closedSet.has(cr.id) && !byId.has(cr.id)) {
            byId.set(cr.id, cr);
          }
        }
        return Array.from(byId.values()).map((r) => {
          const modPatch = roomModOverrides[r.id];
          if (!modPatch) return r;
          return {
            ...r,
            ...(Array.isArray(modPatch.moderators) ? { moderators: modPatch.moderators } : {}),
            ...(Array.isArray(modPatch.bannedUserIds)
              ? { bannedUserIds: modPatch.bannedUserIds }
              : {}),
          };
        });
      });
    }

    if (Array.isArray(state.agents) && state.agents.length > 0) {
      const serverAgents = state.agents as RechargeAgent[];
      setAgents((prev) => {
        const byId = new Map<string, RechargeAgent>();
        prev.forEach((a) => byId.set(a.id, a));
        serverAgents.forEach((a) => {
          if (a?.id) byId.set(a.id, a);
        });
        return Array.from(byId.values());
      });
    }

    if (
      state.agencyStatusOverrides &&
      typeof state.agencyStatusOverrides === 'object' &&
      !Array.isArray(state.agencyStatusOverrides)
    ) {
      const agencyOv = state.agencyStatusOverrides as Record<string, { status?: string }>;
      setAgencies((prev) =>
        prev.map((ag) => {
          const patch = agencyOv[ag.id];
          if (
            patch?.status === 'active' ||
            patch?.status === 'pending' ||
            patch?.status === 'suspended'
          ) {
            return { ...ag, status: patch.status };
          }
          return ag;
        })
      );
    }

    if (Array.isArray(state.adminTransactions) && state.adminTransactions.length > 0) {
      const serverTxs = state.adminTransactions as Transaction[];
      setTransactions((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const incoming = serverTxs.filter((tx) => tx?.id && !seen.has(tx.id));
        return incoming.length > 0 ? [...incoming, ...prev] : prev;
      });
    }

    if (Array.isArray(state.recentCommands)) {
      for (const c of state.recentCommands as Array<{ id?: string }>) {
        if (c?.id) {
          processedCommandIdsRef.current.add(String(c.id));
        }
      }
    }
  }, []);

  const applyDashboardCommand = React.useCallback((cmd: Record<string, unknown>) => {
    if (!cmd || typeof cmd !== 'object') return;
    const cmdId = typeof cmd.id === 'string' ? cmd.id : '';
    const cmdType = typeof cmd.type === 'string' ? cmd.type : '';
    const payload =
      cmd.payload && typeof cmd.payload === 'object' && !Array.isArray(cmd.payload)
        ? (cmd.payload as Record<string, unknown>)
        : {};
    if (!cmdId || !cmdType || processedCommandIdsRef.current.has(cmdId)) return;
    processedCommandIdsRef.current.add(cmdId);

    if (cmdType === 'ADD_BALANCE') {
      const userId = typeof payload.userId === 'string' ? payload.userId : '';
      const absCoins = typeof payload.coins === 'number' ? payload.coins : undefined;
      const absDiamonds = typeof payload.diamonds === 'number' ? payload.diamonds : undefined;
      const coinsDelta = typeof payload.coinsDelta === 'number' ? payload.coinsDelta : 0;
      const diamondsDelta = typeof payload.diamondsDelta === 'number' ? payload.diamondsDelta : 0;

      if (userId) {
        setUsers((prev) =>
          prev.map((u) => {
            if (u.id !== userId) return u;
            return {
              ...u,
              coins: absCoins !== undefined ? Math.max(0, absCoins) : Math.max(0, u.coins + coinsDelta),
              diamonds:
                absDiamonds !== undefined
                  ? Math.max(0, absDiamonds)
                  : Math.max(0, u.diamonds + diamondsDelta),
            };
          })
        );
      }
      if (payload.tx && typeof payload.tx === 'object' && !Array.isArray(payload.tx)) {
        const txObj = payload.tx as Transaction;
        if (txObj.id) {
          setTransactions((prev) => (prev.some((t) => t.id === txObj.id) ? prev : [txObj, ...prev]));
        }
      }
    } else if (cmdType === 'TOGGLE_BAN') {
      const userId = typeof payload.userId === 'string' ? payload.userId : '';
      if (userId && typeof payload.isBanned === 'boolean') {
        const nextBanned = payload.isBanned;
        setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, isBanned: nextBanned } : u)));
      }
    } else if (cmdType === 'TOGGLE_MUTE') {
      const userId = typeof payload.userId === 'string' ? payload.userId : '';
      if (userId && typeof payload.isMuted === 'boolean') {
        const nextMuted = payload.isMuted;
        setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, isMuted: nextMuted } : u)));
      }
    } else if (cmdType === 'SET_VIP_LEVEL') {
      const userId = typeof payload.userId === 'string' ? payload.userId : '';
      if (userId && typeof payload.vipLevel === 'number') {
        const lvl = payload.vipLevel;
        setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, vipLevel: lvl } : u)));
      }
    } else if (cmdType === 'CLOSE_ROOM') {
      const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
      if (roomId) {
        if (activeRoomIdRef.current === roomId) {
          setActiveRoomId(null);
          setActiveRoomMessages([]);
          setFlyingGift(null);
          setEntranceBanner(null);
        }
        setRooms((prev) => prev.filter((r) => r.id !== roomId));
      }
    } else if (cmdType === 'CREATE_ROOM') {
      const room =
        payload.room && typeof payload.room === 'object' && !Array.isArray(payload.room)
          ? (payload.room as VoiceRoom)
          : null;
      if (room?.id) {
        setRooms((prev) => [room, ...prev.filter((r) => r.id !== room.id)]);
      }
    } else if (cmdType === 'TOGGLE_ROOM_MODERATOR') {
      const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
      if (roomId) {
        const moderators = Array.isArray(payload.moderators) ? payload.moderators.map(String) : null;
        const bannedUserIds = Array.isArray(payload.bannedUserIds)
          ? payload.bannedUserIds.map(String)
          : null;
        setRooms((prev) =>
          prev.map((r) =>
            r.id === roomId
              ? {
                  ...r,
                  ...(moderators ? { moderators } : {}),
                  ...(bannedUserIds ? { bannedUserIds } : {}),
                }
              : r
          )
        );
      }
    } else if (cmdType === 'UPDATE_LUCKY_CONFIG') {
      if (payload.luckyConfig && typeof payload.luckyConfig === 'object') {
        setLuckyConfig((prev) => ({
          ...prev,
          ...(payload.luckyConfig as Partial<LuckyGiftConfig>),
        }));
      }
    } else if (cmdType === 'UPDATE_AGORA_CONFIG') {
      if (payload.agoraConfig && typeof payload.agoraConfig === 'object') {
        const applied = agoraVoice.setConfig(payload.agoraConfig as Partial<AgoraVoiceConfig>, true);
        setAgoraConfig(applied);
      }
    } else if (cmdType === 'CREATE_AGENT' || cmdType === 'TOPUP_AGENT') {
      const agent =
        payload.agent && typeof payload.agent === 'object' && !Array.isArray(payload.agent)
          ? (payload.agent as RechargeAgent)
          : null;
      if (agent?.id) {
        setAgents((prev) => [agent, ...prev.filter((a) => a.id !== agent.id)]);
      }
    } else if (cmdType === 'UPDATE_AGENCY_STATUS') {
      const agencyId = typeof payload.agencyId === 'string' ? payload.agencyId : '';
      const status = payload.status;
      if (agencyId && (status === 'active' || status === 'pending' || status === 'suspended')) {
        setAgencies((prev) => prev.map((a) => (a.id === agencyId ? { ...a, status } : a)));
      }
    } else if (cmdType === 'PURGE_MOCK_CATALOGS') {
      setGifts((prev) => {
        const clean = sanitizeRealGifts(prev);
        return clean.length > 0 ? clean : [STARTER_DEFAULT_GIFT];
      });
      setStoreItems((prev) => sanitizeRealStoreItems(prev));
      setBagGifts((prev) => sanitizeBagGiftsRecord(prev));
      setUsers((prev) => prev.map((u) => stripLegacyMockCosmetics(u)));
    }
  }, []);

  // Real-Time Multi-User Server Catalog & Command Sync (Initial Fetch + SSE + WebSocket + 5s Version Heartbeat)
  useEffect(() => {
    let closed = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: number | null = null;
    const isServerlessModeRef = { active: false };

    const fetchServerStateNow = async () => {
      if (isServerlessModeRef.active) return;
      try {
        const res = await fetch('/api/server/state', { cache: 'no-store' });
        if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return;
        const data = (await res.json()) as {
          catalog?: Parameters<typeof handleServerCatalogPayload>[0];
          dashboardState?: Record<string, unknown>;
        };
        if (!closed) {
          if (data.catalog) handleServerCatalogPayload(data.catalog);
          if (data.dashboardState) {
            if (typeof data.dashboardState.version === 'number') {
              lastServerVersionsRef.current.dashboard = data.dashboardState.version;
            }
            applyServerDashboardState(data.dashboardState);
          }
        }
      } catch {
        // ignore transient offline error
      }
    };

    const fetchServerCatalogNow = async (): Promise<boolean> => {
      if (isServerlessModeRef.active) return true;
      try {
        const res = await fetch('/api/catalog', { cache: 'no-store' });
        if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
          return false;
        }
        const data = (await res.json()) as {
          mode?: string;
          version?: number;
          gifts?: GiftItem[];
          storeItems?: StoreItem[];
          roomBackgrounds?: RoomBackground[];
          deletedGiftIds?: string[];
          deletedStoreIds?: string[];
          deletedBackgroundIds?: string[];
        };
        const isServerlessSnapshot =
          data?.mode === 'serverless_cloud' ||
          data?.mode === 'serverless_snapshot' ||
          data?.mode === 'serverless_api';
        if (isServerlessSnapshot) {
          isServerlessModeRef.active = true;
          eventSource?.close();
          eventSource = null;
          // On Vercel/serverless, Firestore is the single source of truth; do not overwrite Firestore data with static snapshot
          if (
            hasFirestoreCatalogRef.current.gifts ||
            hasFirestoreCatalogRef.current.store ||
            hasFirestoreCatalogRef.current.backgrounds
          ) {
            return true;
          }
        }
        if (!closed) {
          handleServerCatalogPayload(data);
        }
        return true;
      } catch {
        return false;
      }
    };

    const connectCatalogStream = () => {
      if (closed || isServerlessModeRef.active || typeof EventSource === 'undefined') return;
      try {
        eventSource?.close();
        const es = new EventSource('/api/catalog/stream');
        eventSource = es;

        const onCatalogEvent = (evt: MessageEvent) => {
          try {
            const parsed = JSON.parse(evt.data);
            if (!closed) handleServerCatalogPayload(parsed);
          } catch {
            // ignore malformed event
          }
        };

        const onServerStateEvent = (evt: MessageEvent) => {
          try {
            const parsed = JSON.parse(evt.data);
            if (!closed) {
              if (typeof parsed?.version === 'number') {
                lastServerVersionsRef.current.dashboard = parsed.version;
              }
              applyServerDashboardState(parsed);
            }
          } catch {
            // ignore
          }
        };

        const onDashboardCommandEvent = (evt: MessageEvent) => {
          try {
            const parsed = JSON.parse(evt.data);
            if (!closed) applyDashboardCommand(parsed);
          } catch {
            // ignore
          }
        };

        es.addEventListener('catalog:init', onCatalogEvent as EventListener);
        es.addEventListener('catalog:update', onCatalogEvent as EventListener);
        es.addEventListener('server:state', onServerStateEvent as EventListener);
        es.addEventListener('dashboard:command', onDashboardCommandEvent as EventListener);

        es.onerror = () => {
          es.close();
          if (eventSource === es) eventSource = null;
          if (!closed && !isServerlessModeRef.active && !reconnectTimer) {
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              void fetchServerCatalogNow().then((ok) => {
                if (ok && !isServerlessModeRef.active) {
                  void fetchServerStateNow();
                  connectCatalogStream();
                }
              });
            }, 5000);
          }
        };
      } catch {
        // Fallback already handled by fetchServerCatalogNow & heartbeat
      }
    };

    void fetchServerCatalogNow().then((ok) => {
      if (ok && !isServerlessModeRef.active) {
        void fetchServerStateNow();
        connectCatalogStream();
      }
    });

    const unsubWsSync = selfHostedVoice.subscribeServerSync((ev) => {
      if (closed) return;
      if (ev.type === 'server:catalog_update' && ev.catalog) {
        handleServerCatalogPayload(ev.catalog as Parameters<typeof handleServerCatalogPayload>[0]);
      } else if (ev.type === 'server:dashboard_command') {
        if (ev.command) applyDashboardCommand(ev.command);
        if (ev.state) {
          if (typeof ev.state.version === 'number') {
            lastServerVersionsRef.current.dashboard = ev.state.version;
          }
          applyServerDashboardState(ev.state);
        }
      }
    });

    // Guarantee instant cross-user gift & command propagation on Express host even if SSE/WS is buffered by proxy
    const heartbeatPoll = window.setInterval(() => {
      if (closed || document.visibilityState !== 'visible' || isServerlessModeRef.active) return;
      void (async () => {
        try {
          const res = await fetch('/api/health', { cache: 'no-store' });
          if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return;
          const health = (await res.json()) as {
            mode?: string;
            catalogVersion?: number;
            dashboardVersion?: number;
          };
          if (
            health?.mode === 'serverless_cloud' ||
            health?.mode === 'serverless_api' ||
            health?.mode === 'serverless_snapshot'
          ) {
            isServerlessModeRef.active = true;
            eventSource?.close();
            eventSource = null;
            return;
          }
          const catChanged =
            typeof health.catalogVersion === 'number' &&
            health.catalogVersion !== lastServerVersionsRef.current.catalog;
          const dashChanged =
            typeof health.dashboardVersion === 'number' &&
            health.dashboardVersion !== lastServerVersionsRef.current.dashboard;
          if (catChanged || dashChanged) {
            await fetchServerStateNow();
          }
        } catch {
          // ignore transient network check
        }
      })();
    }, 5000);

    const handleResumeSync = () => {
      if (document.visibilityState === 'visible' && !isServerlessModeRef.active) {
        void fetchServerCatalogNow();
        void fetchServerStateNow();
        if (!eventSource || eventSource.readyState === EventSource.CLOSED) {
          connectCatalogStream();
        }
      }
    };
    const handleOnline = () => {
      if (isServerlessModeRef.active) return;
      void fetchServerCatalogNow();
      void fetchServerStateNow();
      if (!eventSource || eventSource.readyState === EventSource.CLOSED) {
        connectCatalogStream();
      }
    };

    document.addEventListener('visibilitychange', handleResumeSync);
    window.addEventListener('online', handleOnline);

    return () => {
      closed = true;
      window.clearInterval(heartbeatPoll);
      unsubWsSync();
      document.removeEventListener('visibilitychange', handleResumeSync);
      window.removeEventListener('online', handleOnline);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      eventSource?.close();
    };
  }, [handleServerCatalogPayload, applyServerDashboardState, applyDashboardCommand]);

  const clearAuthError = () => setAuthError(null);

  const refreshFirebaseConnection = async (): Promise<FirebaseStatusSnapshot> => {
    const status = await testConnection();
    setFirebaseStatus(status);
    return status;
  };

  const loginWithGoogle = async (): Promise<boolean> => {
    try {
      setAuthError(null);
      setAuthLoading(true);
      const fbUser = await signInWithGoogle();
      firebaseUserRef.current = fbUser;
      setFirebaseUser(fbUser);
      const cleanEmail = (fbUser.email || '').trim().toLowerCase();
      const displayName = fbUser.displayName?.trim() || cleanEmail.split('@')[0] || 'مستخدم صوتي';
      const defaultProfile = buildAuthenticatedVoiceUser({
        uid: fbUser.uid,
        displayName,
        country: 'السعودية',
        countryFlag: '🇸🇦',
        age: 22,
        gender: 'male',
        avatar: fbUser.photoURL || undefined,
      });
      const syncedUser = await ensureFirebaseUserDocs(fbUser, defaultProfile);
      upsertUserIntoState(syncedUser);
      setCurrentUserId(syncedUser.id);

      const sessionObj: LocalAuthUser = {
        uid: syncedUser.id,
        email: cleanEmail,
        displayName: syncedUser.displayName,
      };
      setAuthUser(sessionObj);
      try {
        localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(sessionObj));
      } catch {
        // ignore
      }
      setGuestAccessBypass(false);
      setCloudMessage('تم تسجيل الدخول بحساب Google والربط بقاعدة البيانات بنجاح.');
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر Google.';
      setAuthError(msg);
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const publishRoomLiveEvent = React.useCallback((roomId: string, event: RoomLiveEvent) => {
    selfHostedVoice.broadcastRoomEvent(event);
    const fbUser = firebaseUserRef.current;
    if (fbUser && fbUser.emailVerified && firestoreRoomIdsRef.current.has(roomId)) {
      void sendRoomLiveEventToFirestore(roomId, {
        ...event,
        senderId: fbUser.uid,
      }).catch((err) => {
        console.warn('Firestore live event sync failed:', err);
      });
    }
  }, []);

  const subscribeRoomLiveEvents = React.useCallback(
    (cb: (ev: RoomLiveEvent) => void): (() => void) => {
      roomLiveEventListenersRef.current.add(cb);
      return () => {
        roomLiveEventListenersRef.current.delete(cb);
      };
    },
    []
  );

  const enterAsGuestDemo = () => {
    setAuthError(null);
    setGuestAccessBypass(true);
  };

  const returnToAuthScreen = () => {
    setAuthError(null);
    setGuestAccessBypass(false);
    setActiveRoomId(null);
    setCurrentView('user_app');
  };

  const registerWithEmailProfile = async (params: {
    displayName: string;
    email: string;
    password: string;
    country: string;
    countryFlag: string;
    age: number;
    gender: 'male' | 'female';
    avatar?: string;
  }): Promise<boolean> => {
    try {
      setAuthError(null);
      setAuthLoading(true);
      const cleanEmail = params.email.trim().toLowerCase();

      // Seamless server-side claim for owner admin email without needing a separate Admin button
      if (ADMIN_EMAILS.has(cleanEmail)) {
        try {
          const statusRes = await fetch('/api/admin/auth/status');
          if (statusRes.ok) {
            const statusData = (await statusRes.json().catch(() => ({}))) as {
              configured?: boolean;
            };
            if (!statusData.configured) {
              const claimed = await claimAdminEmailAccount({
                email: params.email.trim(),
                password: params.password,
                displayName: params.displayName.trim() || 'مدير التطبيق',
              });
              if (claimed) return true;
            }
          }
        } catch {
          // Fall through to local account registration
        }
      }

      const accounts = readLocalAccounts();
      if (accounts.some((acc) => acc.email.toLowerCase() === cleanEmail)) {
        setAuthError('هذا البريد الإلكتروني مسجل مسبقاً، يمكنك تسجيل الدخول مباشرة.');
        return false;
      }

      const uid = `user_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const salt = Math.random().toString(36).slice(2, 12);
      const passwordHash = await hashLocalPassword(params.password, salt);
      const cleanDisplayName = params.displayName.trim() || 'مستخدم صوتي';

      const newAccount: StoredLocalAccount = {
        uid,
        email: cleanEmail,
        displayName: cleanDisplayName,
        salt,
        passwordHash,
        createdAt: new Date().toISOString(),
      };
      writeLocalAccounts([newAccount, ...accounts]);

      const newUser = buildAuthenticatedVoiceUser({
        uid,
        displayName: cleanDisplayName,
        country: params.country,
        countryFlag: params.countryFlag,
        age: params.age,
        gender: params.gender,
        avatar: params.avatar,
      });
      upsertUserIntoState(newUser);
      setCurrentUserId(newUser.id);

      const sessionUser: LocalAuthUser = {
        uid: newUser.id,
        email: cleanEmail,
        displayName: newUser.displayName,
      };
      setAuthUser(sessionUser);
      try {
        localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(sessionUser));
      } catch {
        // ignore
      }
      setGuestAccessBypass(false);
      setCloudMessage('تم إنشاء حسابك في الدردشة الصوتية بنجاح.');
      return true;
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب.');
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const loginWithEmail = async (email: string, password: string): Promise<boolean> => {
    try {
      setAuthError(null);
      setAuthLoading(true);
      const cleanEmail = email.trim();
      const lowerEmail = cleanEmail.toLowerCase();

      // 1. Check server-verified Admin Email + Password login first
      let adminStatusCode = 0;
      let adminServerError = '';
      try {
        const adminRes = await fetch('/api/admin/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, password }),
        });
        adminStatusCode = adminRes.status;
        const adminData = (await adminRes.json().catch(() => ({}))) as {
          ok?: boolean;
          token?: string;
          email?: string;
          displayName?: string;
          expiresAt?: number;
          error?: string;
        };
        if (adminRes.ok && adminData.ok && adminData.token && adminData.email) {
          const sessionObj = {
            token: adminData.token,
            email: adminData.email,
            displayName: adminData.displayName || 'مدير التطبيق',
            expiresAt: adminData.expiresAt || Date.now() + 86400000,
          };
          adminSessionRef.current = sessionObj;
          activateAdminEmailSession(sessionObj);
          void signInWithFirebaseEmail(cleanEmail, password).catch(() => {
            // Optional Firebase Email/Password sync if enabled in Firebase Console
          });
          return true;
        }
        if (adminData.error) {
          adminServerError = adminData.error;
        }
        if (adminStatusCode === 401 || adminStatusCode === 429) {
          setAuthError(adminServerError || 'كلمة مرور حساب المدير غير صحيحة.');
          return false;
        }
      } catch {
        // Network error on admin route — continue to local account verification
      }

      // 2. Verify against local user accounts
      const accounts = readLocalAccounts();
      const matchedAccount = accounts.find((acc) => acc.email.toLowerCase() === lowerEmail);
      if (!matchedAccount) {
        setAuthError(
          adminServerError && ADMIN_EMAILS.has(lowerEmail)
            ? adminServerError
            : 'البريد الإلكتروني غير مسجل أو كلمة المرور غير صحيحة.'
        );
        return false;
      }

      const candidateHash = await hashLocalPassword(password, matchedAccount.salt);
      if (candidateHash !== matchedAccount.passwordHash) {
        setAuthError('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
        return false;
      }

      const existingProfile = users.find((u) => u.id === matchedAccount.uid) || null;
      const resolvedProfile =
        existingProfile ||
        buildAuthenticatedVoiceUser({
          uid: matchedAccount.uid,
          displayName: matchedAccount.displayName,
          country: 'السعودية',
          countryFlag: '🇸🇦',
          age: 22,
          gender: 'male',
        });

      upsertUserIntoState({ ...resolvedProfile, online: true });
      setCurrentUserId(resolvedProfile.id);

      const sessionUser: LocalAuthUser = {
        uid: resolvedProfile.id,
        email: matchedAccount.email,
        displayName: resolvedProfile.displayName,
      };
      setAuthUser(sessionUser);
      try {
        localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(sessionUser));
      } catch {
        // ignore
      }
      setGuestAccessBypass(false);
      setCloudMessage('مرحباً بعودتك! تم تسجيل الدخول بنجاح.');
      return true;
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const activateAdminEmailSession = (session: AdminEmailSession) => {
    setAdminSession(session);
    const adminUserId = 'admin_email_owner';
    const existingAdmin = users.find((u) => u.id === adminUserId);
    const adminUserProfile: User = existingAdmin
      ? { ...existingAdmin, displayName: session.displayName || existingAdmin.displayName, online: true }
      : {
          ...buildAuthenticatedVoiceUser({
            uid: adminUserId,
            displayName: session.displayName || 'مدير التطبيق',
            country: 'مصر',
            countryFlag: '🇪🇬',
            age: 28,
            gender: 'male',
          }),
          userCode: '1000001',
          level: 50,
          vipLevel: 10,
          coins: 500000,
          bio: 'الحساب الرسمي لمدير التطبيق 👑',
        };
    upsertUserIntoState(adminUserProfile);
    setCurrentUserId(adminUserProfile.id);
    setGuestAccessBypass(false);
    setCurrentViewRaw('admin_dashboard');
    setCloudMessage(`مرحباً ${session.displayName}! تم فتح لوحة تحكم المدير بنجاح.`);
  };

  const claimAdminEmailAccount = async (params: {
    email: string;
    password: string;
    displayName?: string;
  }): Promise<boolean> => {
    try {
      setAuthError(null);
      setAuthLoading(true);
      const res = await fetch('/api/admin/auth/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: params.email.trim(),
          password: params.password,
          displayName: params.displayName?.trim() || 'مدير التطبيق',
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setAuthError('خادم المصادقة غير متاح حالياً لتعيين حساب المدير.');
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        email?: string;
        displayName?: string;
        expiresAt?: number;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.token || !data.email) {
        setAuthError(data.error || 'تعذر إنشاء حساب المدير.');
        return false;
      }
      const sessionObj: AdminEmailSession = {
        token: data.token,
        email: data.email,
        displayName: data.displayName || 'مدير التطبيق',
        expiresAt: data.expiresAt || Date.now() + 86400000,
      };
      adminSessionRef.current = sessionObj;
      setAdminAuthStatus({
        configured: true,
        source: 'claimed',
        emailHint: data.email,
      });
      activateAdminEmailSession(sessionObj);
      void registerWithFirebaseEmail(data.email, params.password).catch(() => {
        // Optional Firebase Email/Password registration if provider is enabled in Firebase Console
      });
      return true;
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'تعذر الاتصال بالخادم لتعيين حساب المدير.');
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const loginAdminEmailAccount = async (email: string, password: string): Promise<boolean> => {
    try {
      setAuthError(null);
      setAuthLoading(true);
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setAuthError('خادم المصادقة غير متاح حالياً.');
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        email?: string;
        displayName?: string;
        expiresAt?: number;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.token || !data.email) {
        setAuthError(data.error || 'البريد الإلكتروني أو كلمة المرور غير صحيحة.');
        return false;
      }
      const sessionObj = {
        token: data.token,
        email: data.email,
        displayName: data.displayName || 'مدير التطبيق',
        expiresAt: data.expiresAt || Date.now() + 86400000,
      };
      adminSessionRef.current = sessionObj;
      setAdminAuthStatus({
        configured: true,
        source: 'claimed',
        emailHint: data.email,
      });
      activateAdminEmailSession(sessionObj);
      return true;
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const updateAdminEmailCredentials = async (params: {
    email: string;
    password: string;
    displayName?: string;
  }): Promise<{ ok: boolean; message: string }> => {
    const headers = await getAdminAuthHeaders();
    if (!headers) {
      if (isVerifiedFirebaseAdmin(firebaseUserRef.current) && !adminAuthStatus?.configured) {
        const claimed = await claimAdminEmailAccount(params);
        return claimed
          ? { ok: true, message: `تم إنشاء وتفعيل حساب المدير ${params.email.trim()} بنجاح.` }
          : { ok: false, message: 'تعذر إنشاء حساب المدير بالبريد وكلمة المرور.' };
      }
      return { ok: false, message: 'يرجى تسجيل الدخول بحساب المدير أولاً.' };
    }
    try {
      const res = await fetch('/api/admin/auth/update', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: params.email.trim(),
          password: params.password,
          displayName: params.displayName?.trim() || 'مدير التطبيق',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        email?: string;
        displayName?: string;
        expiresAt?: number;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.token || !data.email) {
        return { ok: false, message: data.error || 'تعذر تحديث بيانات حساب المدير.' };
      }
      const nextSession: AdminEmailSession = {
        token: data.token,
        email: data.email,
        displayName: data.displayName || 'مدير التطبيق',
        expiresAt: data.expiresAt || Date.now() + 86400000,
      };
      adminSessionRef.current = nextSession;
      setAdminSession(nextSession);
      setAdminAuthStatus({
        configured: true,
        source: 'claimed',
        emailHint: data.email,
      });
      setCloudMessage(`تم تحديث حساب المدير إلى ${data.email} بنجاح.`);
      return { ok: true, message: `تم تحديث حساب المدير إلى ${data.email} بنجاح.` };
    } catch {
      return { ok: false, message: 'تعذر الاتصال بالخادم لتحديث بيانات المدير.' };
    }
  };

  const signOutCloud = async () => {
    try {
      localStorage.removeItem(LOCAL_SESSION_KEY);
    } catch {
      // ignore
    }
    try {
      await signOutFirebase();
    } catch {
      // ignore when not signed into Firebase
    }
    firebaseUserRef.current = null;
    setFirebaseUser(null);
    setAuthUser(null);
    setAdminSession(null);
    adminSessionRef.current = null;
    setActiveRoomId(null);
    setGuestAccessBypass(false);
    setAuthError(null);
    setCurrentViewRaw('user_app');
    setCloudMessage('تم تسجيل الخروج بنجاح.');
  };

  const getAdminAuthHeaders = React.useCallback(async (): Promise<Record<string, string> | null> => {
    const activeAdminSession = adminSessionRef.current || adminSession;
    if (activeAdminSession?.token) {
      return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeAdminSession.token}`,
      };
    }
    return null;
  }, [adminSession]);

  const sendAdminCommand = React.useCallback(
    async (type: string, payload: Record<string, unknown>) => {
      const cmdId = `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      processedCommandIdsRef.current.add(cmdId);

      const headers = await getAdminAuthHeaders();
      if (!headers) return;
      try {
        await fetch('/api/admin/commands', {
          method: 'POST',
          headers,
          body: JSON.stringify({ id: cmdId, type, payload }),
        });
      } catch {
        // Best-effort live server dispatch
      }
    },
    [getAdminAuthHeaders]
  );

  const purgeMockCatalogs = async (): Promise<string> => {
    setGifts((prev) => {
      const clean = sanitizeRealGifts(prev);
      return clean.length > 0 ? clean : [STARTER_DEFAULT_GIFT];
    });
    setStoreItems((prev) => sanitizeRealStoreItems(prev));
    setBagGifts((prev) => sanitizeBagGiftsRecord(prev));
    setUsers((prev) => prev.map((u) => stripLegacyMockCosmetics(u)));

    await sendAdminCommand('PURGE_MOCK_CATALOGS', {
      legacyGiftIds: LEGACY_MOCK_GIFT_IDS,
      legacyStoreIds: LEGACY_MOCK_STORE_IDS,
    });

    const msg = 'تم تنظيف الهدايا والمتجر والحقيبة الوهمية على السيرفر وتحديث جميع المستخدمين.';
    setCloudMessage(msg);
    return msg;
  };

  const updateLuckyConfig = (updates: Partial<LuckyGiftConfig>) => {
    const next = { ...luckyConfig, ...updates };
    setLuckyConfig(next);
    void sendAdminCommand('UPDATE_LUCKY_CONFIG', { luckyConfig: next });
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
      void syncAppConfigToFirestore('lucky_config', next).catch((err) => console.warn(err));
    }
  };

  const updateAgoraConfig = (
    updates: Partial<AgoraVoiceConfig>,
    resetToDefault = false
  ): AgoraVoiceConfig => {
    const applied = resetToDefault
      ? agoraVoice.resetConfig()
      : agoraVoice.setConfig(updates, true);
    setAgoraConfig(applied);
    void sendAdminCommand('UPDATE_AGORA_CONFIG', { agoraConfig: applied });
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
      void syncAppConfigToFirestore('agora_config', applied).catch((err) => console.warn(err));
    }
    return applied;
  };

  const addBagGifts = (items: { giftId: string; count: number }[]) => {
    setBagGifts((prev) => {
      const next = { ...prev };
      items.forEach(({ giftId, count }) => {
        if (count > 0) next[giftId] = (next[giftId] || 0) + count;
      });
      return next;
    });
  };

  const consumeBagGift = (giftId: string, count: number): boolean => {
    const owned = bagGifts[giftId] || 0;
    if (owned < count || count <= 0) return false;
    setBagGifts((prev) => {
      const next = { ...prev };
      const rem = (next[giftId] || 0) - count;
      if (rem <= 0) delete next[giftId];
      else next[giftId] = rem;
      return next;
    });
    return true;
  };

  const triggerGlobalJackpotBanner = (
    payload: Omit<GlobalJackpotBannerState, 'id' | 'createdAt'>
  ) => {
    const now = Date.now();
    const banner: GlobalJackpotBannerState = {
      ...payload,
      id: `jackpot_${now}_${Math.random().toString(36).slice(2, 8)}`,
      createdAt: now,
    };
    lastJackpotIdRef.current = banner.id;
    if (jackpotTimerRef.current) {
      window.clearTimeout(jackpotTimerRef.current);
    }
    sound.playLuckySplashJackpot();
    setGlobalJackpotBanner(banner);
    if (firebaseUserRef.current?.emailVerified) {
      void syncAppConfigToFirestore('global_jackpot', banner).catch((err) => console.warn(err));
    }
    jackpotTimerRef.current = window.setTimeout(() => {
      setGlobalJackpotBanner(null);
      jackpotTimerRef.current = null;
    }, 3000);
  };

  const evaluateLuckyGiftWin = (
    gift: GiftItem,
    count: number,
    comboHits: number,
    comboCumulativeCoins: number,
    roomTitle?: string
  ): { won: boolean; multiplier: number; winCoins: number } => {
    const roll = Math.random() * 100;
    const isWin = roll <= luckyConfig.winRatePercent;

    let multiplier = 0;
    let winCoins = 0;

    if (isWin) {
      const lowW = Math.max(0, luckyConfig.lowMultiplierWeight);
      const midW = Math.max(0, luckyConfig.midMultiplierWeight);
      const highW = Math.max(0, luckyConfig.highMultiplierWeight);
      const totalW = lowW + midW + highW || 100;
      const tierRoll = Math.random() * totalW;

      if (tierRoll < highW) {
        const highPool = comboHits >= 5 ? [188, 250] : [128, 188];
        multiplier = highPool[Math.floor(Math.random() * highPool.length)];
      } else if (tierRoll < highW + midW) {
        const midPool = [50, 66, 88];
        multiplier = midPool[Math.floor(Math.random() * midPool.length)];
      } else {
        const lowPool = [5, 8, 12, 18, 25];
        multiplier = lowPool[Math.floor(Math.random() * lowPool.length)];
      }

      winCoins = Math.round(gift.coinPrice * multiplier * count);

      // Credit lucky winnings to current user + record lucky_win transaction
      setUsers((prev) =>
        prev.map((u) => {
          if (u.id === currentUser.id) {
            const updated = { ...u, coins: u.coins + winCoins };
            return updated;
          }
          return u;
        })
      );

      const winTx: Transaction = {
        id: `tx_lucky_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        userId: currentUser.id,
        userName: currentUser.displayName,
        type: 'lucky_win',
        coinsDelta: winCoins,
        diamondsDelta: 0,
        details: `ربح هدية الحظ (${gift.nameAr} ×${count}) بمضاعف ${multiplier}X`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
        status: 'completed',
      };
      setTransactions((prev) => [winTx, ...prev]);
    }

    const threshold = luckyConfig.megaComboThreshold || 1000000;
    const hitComboMillion = comboCumulativeCoins >= threshold || winCoins >= threshold;
    if (hitComboMillion) {
      const displayWin = winCoins > 0 ? winCoins : comboCumulativeCoins;
      triggerGlobalJackpotBanner({
        winnerName: currentUser.displayName,
        winnerAvatar: currentUser.avatar,
        roomTitle: roomTitle || activeRoom?.title || 'غرفة صوتية',
        giftName: gift.nameAr,
        giftIcon: gift.icon,
        giftImageUrl: gift.imageUrl,
        amountWon: displayWin,
        comboTotalCoins: comboCumulativeCoins,
        multiplier: multiplier || Math.max(1, comboHits),
      });
    }

    return { won: isWin, multiplier, winCoins };
  };

  // Set RTL or LTR on document
  const setLang = (newLang: Language) => {
    setLangState(newLang);
    document.documentElement.lang = newLang;
    document.documentElement.dir = newLang === 'ar' ? 'rtl' : 'ltr';
  };

  // Switch identity
  const switchUserIdentity = (userId: string) => {
    const found = users.find((u) => u.id === userId);
    if (found) {
      setCurrentUserId(found.id);
    }
  };

  const isRoomOwner = (room: VoiceRoom, userId?: string): boolean => {
    const uid = userId ?? currentUser.id;
    return room.ownerId === uid;
  };

  const isRoomModerator = (room: VoiceRoom, userId?: string): boolean => {
    const uid = userId ?? currentUser.id;
    return Array.isArray(room.moderators) && room.moderators.includes(uid);
  };

  const canManageRoom = (room: VoiceRoom, userId?: string): boolean => {
    const uid = userId ?? currentUser.id;
    return room.ownerId === uid || (Array.isArray(room.moderators) && room.moderators.includes(uid));
  };

  // Join Room (Enforces Bans, Locked Rooms, Password Rooms & VIP Privacy — Owner & Moderators bypass locks)
  const joinRoom = (
    roomId: string,
    enteredPassword?: string
  ): {
    success: boolean;
    reason?: 'banned' | 'password_required' | 'wrong_password' | 'vip_only' | 'locked' | 'not_found';
    message?: string;
  } => {
    const room = rooms.find((r) => r.id === roomId);
    if (!room) {
      return { success: false, reason: 'not_found', message: 'الغرفة غير موجودة أو تم إغلاقها.' };
    }

    if (Array.isArray(room.bannedUserIds) && room.bannedUserIds.includes(currentUser.id)) {
      return {
        success: false,
        reason: 'banned',
        message: 'تم حظرك من دخول هذه الغرفة من قِبل المالك أو المشرفين.',
      };
    }

    const isManager = canManageRoom(room, currentUser.id);
    if (!isManager) {
      const cleanPass = room.password?.trim() || '';
      if (room.type === 'password' && cleanPass) {
        if (!enteredPassword || !enteredPassword.trim()) {
          return {
            success: false,
            reason: 'password_required',
            message: 'هذه الغرفة محمية برمز مرور للدخول.',
          };
        }
        if (enteredPassword.trim() !== cleanPass) {
          return {
            success: false,
            reason: 'wrong_password',
            message: 'رمز المرور غير صحيح، يرجى المحاولة مرة أخرى.',
          };
        }
      } else if (room.isLocked) {
        if (cleanPass) {
          if (!enteredPassword || !enteredPassword.trim()) {
            return {
              success: false,
              reason: 'password_required',
              message: 'الغرفة مقفلة برمز مرور.',
            };
          }
          if (enteredPassword.trim() !== cleanPass) {
            return {
              success: false,
              reason: 'wrong_password',
              message: 'رمز المرور غير صحيح.',
            };
          }
        } else {
          return {
            success: false,
            reason: 'locked',
            message: 'هذه الغرفة مقفلة حالياً بواسطة المالك أو المشرف.',
          };
        }
      }

      if (room.type === 'vip' && currentUser.vipLevel < 1) {
        return {
          success: false,
          reason: 'vip_only',
          message: 'هذه الغرفة مخصصة لأعضاء VIP فقط.',
        };
      }
    }

    setActiveRoomId(roomId);
    
    // Increment viewer count
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id === roomId) {
          const updated = { ...r, onlineViewersCount: r.onlineViewersCount + 1 };
          return updated;
        }
        return r;
      })
    );

    // Initial greeting in room chat
    const roleTag = isRoomOwner(room, currentUser.id)
      ? ' · المالك 👑'
      : isRoomModerator(room, currentUser.id)
      ? ' · مشرف الغرفة 🛡️'
      : '';

    const welcomeMsg: RoomChatMessage = {
      id: `msg_${Date.now()}`,
      roomId,
      senderId: 'system',
      senderName: 'نظام الغرفة',
      senderAvatar: '',
      vipLevel: 0,
      level: 0,
      isSystem: true,
      text: `دخل ${currentUser.displayName} إلى الغرفة (VIP ${currentUser.vipLevel}${roleTag}) ✨`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setActiveRoomMessages([welcomeMsg]);

    // Trigger equipped store entrance effect OR VIP tier entrance on joining room
    // Respect explicit entrance removal (`activeEntranceId === ''`)
    const hasRemovedEntrance = currentUser.activeEntranceId === '';
    const activeStoreEntrance = currentUser.activeEntranceId
      ? storeItems.find((i) => i.id === currentUser.activeEntranceId && i.type === 'entrance')
      : undefined;

    if (activeStoreEntrance || (!hasRemovedEntrance && currentUser.vipLevel >= 1)) {
      sound.unlockAudio();
      const vipInfo = vipTiers.find((v) => v.level === currentUser.vipLevel) || vipTiers[0];
      const resolved = resolveEntranceStageMedia(activeStoreEntrance);
      if (entranceTimerRef.current) {
        window.clearTimeout(entranceTimerRef.current);
        entranceTimerRef.current = null;
      }
      setEntranceBanner({
        id: `ent_${Date.now()}`,
        userName: currentUser.displayName,
        userAvatar: currentUser.avatar,
        vipLevel: currentUser.vipLevel,
        entranceName: activeStoreEntrance?.nameAr || vipInfo?.entranceName || 'دخولية ملكية',
        entranceIcon: activeStoreEntrance?.icon || vipInfo?.entranceIcon || '🚘',
        entrancePreviewUrl: resolved.previewThumbUrl,
        entranceVideoUrl: activeStoreEntrance?.videoUrl?.trim() || undefined,
        entranceMediaUrl: resolved.primaryUrl,
        preferVideo: resolved.preferVideo,
        isVideoEntrance: resolved.isVideoEntrance,
        durationMs: resolved.durationMs,
        hasExplicitDuration: resolved.hasExplicitDuration,
      });

      sound.playGiftSound('fanfare');

      // Media-backed entrances (Video, APNG, GIF, WebP) dismiss via SmartMediaView.onEnded;
      // keep only a generous safety net unless icon-only VIP entrance.
      const timerMs = resolved.primaryUrl ? 180000 : resolved.durationMs;
      entranceTimerRef.current = window.setTimeout(() => {
        setEntranceBanner(null);
        entranceTimerRef.current = null;
      }, timerMs);
    }

    return { success: true };
  };

  // Leave Room
  const leaveRoom = () => {
    if (activeRoomId) {
      // Free up any seat held by currentUser
      setRooms((prev) =>
        prev.map((r) => {
          if (r.id === activeRoomId) {
            const updated = {
              ...r,
              onlineViewersCount: Math.max(1, r.onlineViewersCount - 1),
              seats: r.seats.map((s) =>
                s.userId === currentUser.id
                  ? {
                      ...s,
                      userId: null,
                      userName: undefined,
                      userAvatar: undefined,
                      vipLevel: undefined,
                      level: undefined,
                      isSpeaking: false,
                      audioLevel: 0,
                    }
                  : s
              ),
            };
            return updated;
          }
          return r;
        })
      );
    }
    setActiveRoomId(null);
    setActiveRoomMessages([]);
    setFlyingGift(null);
    setEntranceBanner(null);
  };

  // Take Mic Seat
  const takeSeat = (seatIndex: number) => {
    if (!activeRoom || seatIndex < 0 || seatIndex >= 8) return;
    const currentSeats = activeRoom.seats || [];
    const seat = currentSeats[seatIndex];
    if (seat?.isLocked) {
      return;
    }
    if (seat?.userId && seat.userId !== currentUser.id) {
      return;
    }

    sound.playMicClick(true);

    const expandedSeatsForSync: RoomSeat[] = Array.from({ length: 8 }, (_, idx) => {
      if (activeRoom.seats && activeRoom.seats[idx]) return activeRoom.seats[idx];
      return {
        index: idx,
        userId: null,
        heartPoints: 0,
        isMuted: false,
        isLocked: false,
        isReserved: false,
        isSpeaking: false,
        audioLevel: 0,
      };
    }).map((s, idx) => {
      if (s.userId === currentUser.id) {
        return {
          ...s,
          userId: null,
          userName: undefined,
          userAvatar: undefined,
          vipLevel: undefined,
          level: undefined,
          isSpeaking: false,
          audioLevel: 0,
        };
      }
      if (idx === seatIndex) {
        return {
          ...s,
          userId: currentUser.id,
          userName: currentUser.displayName,
          userAvatar: currentUser.avatar,
          vipLevel: currentUser.vipLevel,
          level: currentUser.level,
          activeFrameId: currentUser.activeFrameId,
          isMuted: false,
          isSpeaking: true,
          audioLevel: 65,
        };
      }
      return s;
    });

    setRooms((prev) =>
      prev.map((r) => (r.id === activeRoom.id ? { ...r, seats: expandedSeatsForSync } : r))
    );

    if (firebaseUserRef.current?.emailVerified && firestoreRoomIdsRef.current.has(activeRoom.id)) {
      void upsertRoomToFirestore({ ...activeRoom, seats: expandedSeatsForSync }).catch((err) =>
        console.warn(err)
      );
    }

    // Announce in room chat
    const msg: RoomChatMessage = {
      id: `msg_${Date.now()}`,
      roomId: activeRoom.id,
      senderId: 'system',
      senderName: 'نظام الغرفة',
      senderAvatar: '',
      vipLevel: 0,
      level: 0,
      isSystem: true,
      text: `صعد ${currentUser.displayName} إلى المايك رقم ${seatIndex + 1} 🎙️`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setActiveRoomMessages((prev) => [...prev, msg]);
  };

  // Leave Seat
  const leaveSeat = () => {
    if (!activeRoom) return;
    sound.playMicClick(false);

    const nextSeats = activeRoom.seats.map((s) =>
      s.userId === currentUser.id
        ? {
            ...s,
            userId: null,
            userName: undefined,
            userAvatar: undefined,
            vipLevel: undefined,
            level: undefined,
            isSpeaking: false,
            audioLevel: 0,
          }
        : s
    );

    setRooms((prev) =>
      prev.map((r) => (r.id === activeRoom.id ? { ...r, seats: nextSeats } : r))
    );

    if (firebaseUserRef.current?.emailVerified && firestoreRoomIdsRef.current.has(activeRoom.id)) {
      void upsertRoomToFirestore({ ...activeRoom, seats: nextSeats }).catch((err) =>
        console.warn(err)
      );
    }
  };

  // Toggle Mic (Mute/Unmute self)
  const toggleMic = () => {
    if (!activeRoom) return;
    const mySeat = activeRoom.seats.find((s) => s.userId === currentUser.id);
    if (!mySeat) return;

    const nextMuted = !mySeat.isMuted;
    sound.playMicClick(!nextMuted);

    const nextSeats = activeRoom.seats.map((s) =>
      s.userId === currentUser.id
        ? {
            ...s,
            isMuted: nextMuted,
            isSpeaking: !nextMuted,
            audioLevel: nextMuted ? 0 : 70,
          }
        : s
    );

    setRooms((prev) =>
      prev.map((r) => (r.id === activeRoom.id ? { ...r, seats: nextSeats } : r))
    );

    if (firebaseUserRef.current?.emailVerified && firestoreRoomIdsRef.current.has(activeRoom.id)) {
      void upsertRoomToFirestore({ ...activeRoom, seats: nextSeats }).catch((err) =>
        console.warn(err)
      );
    }
  };

  const pushRoomSystemNotice = (roomId: string, text: string) => {
    const sysMsg: RoomChatMessage = {
      id: `msg_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      roomId,
      senderId: 'system',
      senderName: 'نظام الغرفة',
      senderAvatar: '',
      vipLevel: 0,
      level: 0,
      isSystem: true,
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    if (activeRoomId === roomId) {
      setActiveRoomMessages((prev) => [...prev, sysMsg]);
    }
  };

  // Toggle Seat Lock (strictly restricted to room owner or granted moderators)
  const toggleSeatLock = (seatIndex: number) => {
    if (!activeRoom || seatIndex < 0 || seatIndex >= 8) return;
    if (!canManageRoom(activeRoom, currentUser.id)) return;

    setRooms((prev) =>
      prev.map((r) => {
        if (r.id === activeRoom.id) {
          const expandedSeats: RoomSeat[] = Array.from({ length: 8 }, (_, idx) => {
            if (r.seats && r.seats[idx]) return r.seats[idx];
            return {
              index: idx,
              userId: null,
              heartPoints: 0,
              isMuted: false,
              isLocked: false,
              isReserved: false,
              isSpeaking: false,
              audioLevel: 0,
            };
          });

          const updated = {
            ...r,
            seats: expandedSeats.map((s, idx) =>
              idx === seatIndex ? { ...s, isLocked: !s.isLocked } : s
            ),
          };
          return updated;
        }
        return r;
      })
    );
  };

  const toggleAllSeatsLock = () => {
    if (!activeRoom || !canManageRoom(activeRoom, currentUser.id)) return;
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id === activeRoom.id) {
          const expandedSeats: RoomSeat[] = Array.from({ length: 8 }, (_, idx) => {
            if (r.seats && r.seats[idx]) return r.seats[idx];
            return {
              index: idx,
              userId: null,
              heartPoints: 0,
              isMuted: false,
              isLocked: false,
              isReserved: false,
              isSpeaking: false,
              audioLevel: 0,
            };
          });
          const anyUnlocked = expandedSeats.some((s) => !s.isLocked);
          const updated = {
            ...r,
            seats: expandedSeats.map((s) => ({ ...s, isLocked: anyUnlocked })),
          };
          return updated;
        }
        return r;
      })
    );
  };

  const toggleSeatMuteByModerator = (seatIndex: number) => {
    if (!activeRoom || seatIndex < 0 || seatIndex >= 8) return;
    const seat = activeRoom.seats[seatIndex];
    if (!seat?.userId) return;
    const isSelf = seat.userId === currentUser.id;
    if (!isSelf && !canManageRoom(activeRoom, currentUser.id)) return;

    const nextMuted = !seat.isMuted;
    sound.playMicClick(!nextMuted);

    setRooms((prev) =>
      prev.map((r) => {
        if (r.id === activeRoom.id) {
          const updated = {
            ...r,
            seats: r.seats.map((s, idx) =>
              idx === seatIndex
                ? {
                    ...s,
                    isMuted: nextMuted,
                    isSpeaking: !nextMuted,
                    audioLevel: nextMuted ? 0 : 70,
                  }
                : s
            ),
          };
          return updated;
        }
        return r;
      })
    );

    if (!isSelf) {
      pushRoomSystemNotice(
        activeRoom.id,
        nextMuted
          ? `قام ${currentUser.displayName} بكتم مايك ${seat.userName || `مايك ${seatIndex + 1}`} 🔇`
          : `قام ${currentUser.displayName} بفتح مايك ${seat.userName || `مايك ${seatIndex + 1}`} 🎙️`
      );
    }
  };

  const kickUserFromSeat = (seatIndex: number) => {
    if (!activeRoom || seatIndex < 0 || seatIndex >= 8) return;
    if (!canManageRoom(activeRoom, currentUser.id)) return;
    const seat = activeRoom.seats[seatIndex];
    if (!seat?.userId) return;
    if (seat.userId === activeRoom.ownerId && currentUser.id !== activeRoom.ownerId) return;

    sound.playMicClick(false);
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id === activeRoom.id) {
          const updated = {
            ...r,
            seats: r.seats.map((s, idx) =>
              idx === seatIndex
                ? {
                    ...s,
                    userId: null,
                    userName: undefined,
                    userAvatar: undefined,
                    vipLevel: undefined,
                    level: undefined,
                    activeFrameId: undefined,
                    isSpeaking: false,
                    audioLevel: 0,
                  }
                : s
            ),
          };
          return updated;
        }
        return r;
      })
    );

    pushRoomSystemNotice(
      activeRoom.id,
      `قام ${currentUser.displayName} بإنزال ${seat.userName || `مايك ${seatIndex + 1}`} من المايك`
    );
  };

  const clearSeatHeartPoints = (seatIndex: number) => {
    if (!activeRoom || seatIndex < 0 || seatIndex >= 8) return;
    if (!canManageRoom(activeRoom, currentUser.id)) return;
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id === activeRoom.id) {
          const updated = {
            ...r,
            seats: r.seats.map((s, idx) => (idx === seatIndex ? { ...s, heartPoints: 0 } : s)),
          };
          return updated;
        }
        return r;
      })
    );
  };

  const applyModeratorToggle = (
    roomId: string,
    targetUserId: string,
    requireOwner: boolean
  ): { success: boolean; message: string } => {
    const room = rooms.find((r) => r.id === roomId);
    if (!room) return { success: false, message: 'الغرفة غير موجودة.' };
    if (requireOwner && room.ownerId !== currentUser.id) {
      return { success: false, message: 'منح أو سحب الإشراف متاح لمالك الغرفة فقط.' };
    }
    if (targetUserId === room.ownerId) {
      return { success: false, message: 'مالك الغرفة يمتلك كافة الصلاحيات بشكل دائم.' };
    }

    const targetUser = users.find((u) => u.id === targetUserId);
    const targetName = targetUser?.displayName || targetUserId;
    const currentMods = Array.isArray(room.moderators) ? room.moderators : [room.ownerId];
    const isAlreadyMod = currentMods.includes(targetUserId);

    const nextMods = isAlreadyMod
      ? currentMods.filter((id) => id !== targetUserId)
      : Array.from(new Set([...currentMods, targetUserId]));

    const nextBanned = isAlreadyMod
      ? room.bannedUserIds || []
      : (room.bannedUserIds || []).filter((id) => id !== targetUserId);

    setRooms((prev) =>
      prev.map((r) => {
        if (r.id === roomId) {
          const updated = { ...r, moderators: nextMods, bannedUserIds: nextBanned };
          return updated;
        }
        return r;
      })
    );

    if (!requireOwner || isAdminAccount) {
      void sendAdminCommand('TOGGLE_ROOM_MODERATOR', {
        roomId,
        moderators: nextMods,
        bannedUserIds: nextBanned,
      });
    }

    const noticeText = isAlreadyMod
      ? `تم سحب صلاحيات إشراف الغرفة من ${targetName}`
      : `تم منح ${targetName} إشراف الغرفة الكامل 🛡️`;

    if (activeRoomId === roomId) {
      pushRoomSystemNotice(roomId, noticeText);
    }

    return { success: true, message: noticeText };
  };

  const toggleRoomModerator = (roomId: string, targetUserId: string) =>
    applyModeratorToggle(roomId, targetUserId, true);

  const adminToggleRoomModerator = (roomId: string, targetUserId: string) =>
    applyModeratorToggle(roomId, targetUserId, false);

  const banUserFromRoom = (roomId: string, targetUserId: string) => {
    const room = rooms.find((r) => r.id === roomId);
    if (!room || !canManageRoom(room, currentUser.id)) return;
    if (targetUserId === room.ownerId) return;

    const targetUser = users.find((u) => u.id === targetUserId);
    const targetName = targetUser?.displayName || 'عضو';

    const updatedRoom: VoiceRoom = {
      ...room,
      moderators: (room.moderators || []).filter((id) => id !== targetUserId),
      bannedUserIds: Array.from(new Set([...(room.bannedUserIds || []), targetUserId])),
      seats: room.seats.map((s) =>
        s.userId === targetUserId
          ? {
              ...s,
              userId: null,
              userName: undefined,
              userAvatar: undefined,
              vipLevel: undefined,
              level: undefined,
              activeFrameId: undefined,
              isSpeaking: false,
              audioLevel: 0,
            }
          : s
      ),
    };

    setRooms((prev) => prev.map((r) => (r.id === roomId ? updatedRoom : r)));

    if (firebaseUserRef.current?.emailVerified && firestoreRoomIdsRef.current.has(roomId)) {
      void upsertRoomToFirestore(updatedRoom).catch((err) => console.warn(err));
    }

    if (activeRoomId === roomId) {
      pushRoomSystemNotice(roomId, `تم حظر ${targetName} وطرده من الغرفة بواسطة ${currentUser.displayName} 🚫`);
    }
  };

  const unbanUserFromRoom = (roomId: string, targetUserId: string) => {
    const room = rooms.find((r) => r.id === roomId);
    if (!room || !canManageRoom(room, currentUser.id)) return;

    const targetUser = users.find((u) => u.id === targetUserId);
    const targetName = targetUser?.displayName || 'عضو';

    const updatedRoom: VoiceRoom = {
      ...room,
      bannedUserIds: (room.bannedUserIds || []).filter((id) => id !== targetUserId),
    };

    setRooms((prev) => prev.map((r) => (r.id === roomId ? updatedRoom : r)));

    if (firebaseUserRef.current?.emailVerified && firestoreRoomIdsRef.current.has(roomId)) {
      void upsertRoomToFirestore(updatedRoom).catch((err) => console.warn(err));
    }

    if (activeRoomId === roomId) {
      pushRoomSystemNotice(roomId, `تم رفع الحظر عن ${targetName} في الغرفة ✅`);
    }
  };

  const updateRoomPrivacySettings = (
    roomId: string,
    updates: {
      title?: string;
      announcement?: string;
      type?: VoiceRoom['type'];
      password?: string;
      isLocked?: boolean;
      backgroundId?: string;
      backgroundUrl?: string;
      coverImage?: string;
    }
  ): boolean => {
    const room = rooms.find((r) => r.id === roomId);
    if (!room || !canManageRoom(room, currentUser.id)) return false;

    const nextType = updates.type ?? room.type;
    const nextPassword =
      updates.password !== undefined
        ? updates.password.trim()
        : nextType === 'public' || nextType === 'official'
        ? ''
        : room.password || '';
    const nextBgUrl =
      updates.backgroundUrl !== undefined ? updates.backgroundUrl.trim() : room.backgroundUrl;
    const nextCover =
      updates.coverImage !== undefined
        ? updates.coverImage
        : updates.backgroundUrl !== undefined && updates.backgroundUrl.trim()
        ? updates.backgroundUrl.trim()
        : room.coverImage;

    const updatedRoom: VoiceRoom = {
      ...room,
      title: updates.title !== undefined ? updates.title.trim() || room.title : room.title,
      announcement:
        updates.announcement !== undefined ? updates.announcement.trim() : room.announcement,
      type: nextType,
      password: nextPassword,
      isLocked: updates.isLocked !== undefined ? updates.isLocked : room.isLocked,
      backgroundId:
        updates.backgroundId !== undefined ? updates.backgroundId : room.backgroundId,
      backgroundUrl: nextBgUrl,
      coverImage: nextCover,
    };

    setRooms((prev) => prev.map((r) => (r.id === roomId ? updatedRoom : r)));

    if (firebaseUserRef.current?.emailVerified && firestoreRoomIdsRef.current.has(roomId)) {
      void upsertRoomToFirestore(updatedRoom).catch((err) => console.warn(err));
    }

    return true;
  };

  // Append incoming room message (from WebSocket / real-time sync) with deduplication
  const appendRoomMessage = (msg: RoomChatMessage) => {
    if (!msg || !msg.id) return;
    setActiveRoomMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev.slice(-119), msg];
    });
  };

  // Send Room Chat Message
  const sendRoomMessage = (text: string) => {
    if (!activeRoom || !text.trim()) return;
    const now = Date.now();
    const trimmed = text.trim();
    const newMsg: RoomChatMessage = {
      id: `msg_${now}_${Math.random().toString(36).slice(2, 6)}`,
      roomId: activeRoom.id,
      senderId: currentUser.id,
      senderName: currentUser.displayName,
      senderAvatar: currentUser.avatar,
      vipLevel: currentUser.vipLevel,
      level: currentUser.level,
      text: trimmed,
      timestamp: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setActiveRoomMessages((prev) => [...prev, newMsg]);
    const fbUser = firebaseUserRef.current;
    if (fbUser && fbUser.emailVerified && firestoreRoomIdsRef.current.has(activeRoom.id)) {
      void sendRoomMessageToFirestore(activeRoom.id, {
        ...newMsg,
        senderId: fbUser.uid,
      }).catch((err) => console.warn(err));
    }
    selfHostedVoice.broadcastRoomEvent({
      id: newMsg.id,
      kind: 'chat_message',
      roomId: activeRoom.id,
      senderId: currentUser.id,
      senderName: currentUser.displayName,
      senderAvatar: currentUser.avatar,
      senderVipLevel: currentUser.vipLevel,
      senderLevel: currentUser.level,
      text: trimmed,
      isSystem: false,
      timestamp: newMsg.timestamp,
      createdAt: now,
    });
  };

  // Trigger Flying Gift Stage State (used by sendGift, GiftModal, and BackpackModal)
  const triggerFlyingGift = (gift: GiftItem, count: number, targetName: string) => {
    if (flyingTimerRef.current) {
      window.clearTimeout(flyingTimerRef.current);
      flyingTimerRef.current = null;
    }
    setFlyingGift({
      id: `fly_${Date.now()}_${Math.random()}`,
      gift,
      count,
      senderName: currentUser.displayName,
      senderVip: currentUser.vipLevel,
      targetName,
    });
    flyingTimerRef.current = window.setTimeout(() => {
      setFlyingGift(null);
      flyingTimerRef.current = null;
    }, 4500);
  };

  // Send Gift inside Room
  const sendGift = (
    giftId: string,
    count: number,
    targetType: 'speaker' | 'seat' | 'all',
    seatIndex?: number,
    seatIndices?: number[],
    options?: { skipLiveBroadcast?: boolean }
  ): boolean => {
    if (!activeRoom) return false;
    const gift = gifts.find((g) => g.id === giftId);
    if (!gift) return false;

    // Identify target users & seat indices — STRICTLY OCCUPIED MICS ONLY (no gifting empty seats!)
    let targets: { id: string; name: string; seatIndex?: number }[] = [];

    if (seatIndices && seatIndices.length > 0) {
      seatIndices.forEach((sIdx) => {
        const seat = activeRoom.seats[sIdx];
        if (seat && seat.userId) {
          targets.push({ id: seat.userId, name: seat.userName || `مايك ${sIdx + 1}`, seatIndex: sIdx });
        }
      });
    } else if (targetType === 'all') {
      const activeSeats = activeRoom.seats.filter((s) => Boolean(s.userId));
      targets = activeSeats.map((s) => ({
        id: s.userId!,
        name: s.userName || `مايك ${s.index + 1}`,
        seatIndex: s.index,
      }));
    } else if (targetType === 'seat' && seatIndex !== undefined) {
      const targetSeat = activeRoom.seats[seatIndex];
      if (targetSeat && targetSeat.userId) {
        targets = [{ id: targetSeat.userId, name: targetSeat.userName || `مايك ${seatIndex + 1}`, seatIndex }];
      }
    } else {
      const speakingSeat = activeRoom.seats.find((s) => s.userId && s.isSpeaking) || activeRoom.seats.find((s) => Boolean(s.userId));
      if (speakingSeat && speakingSeat.userId) {
        targets = [{ id: speakingSeat.userId, name: speakingSeat.userName || 'المتحدث', seatIndex: speakingSeat.index }];
      }
    }

    if (targets.length === 0) {
      return false;
    }

    const totalCoinsNeeded = gift.coinPrice * count * targets.length;

    if (currentUser.coins < totalCoinsNeeded) {
      setActiveModal('wallet');
      return false;
    }

    // Deduct coins from sender
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === currentUser.id) {
          const updated = {
            ...u,
            coins: u.coins - totalCoinsNeeded,
            level: Math.min(100, u.level + Math.floor(totalCoinsNeeded / 20000)),
          };
          return updated;
        }
        // Add diamonds to recipients
        const isTarget = targets.some((t) => t.id === u.id);
        if (isTarget) {
          const diamondsReward = gift.diamondReward * count;
          const updated = {
            ...u,
            diamonds: u.diamonds + diamondsReward,
            level: Math.min(100, u.level + Math.floor(diamondsReward / 10000)),
          };
          return updated;
        }
        return u;
      })
    );

    // Update Room total diamonds & seat heartPoints
    const diamondsTotal = gift.diamondReward * count * targets.length;
    const heartPointsPerSeat = gift.coinPrice * count;
    const targetSeatSet = new Set(targets.map((t) => t.seatIndex).filter((x): x is number => x !== undefined));

    setRooms((prev) =>
      prev.map((r) => {
        if (r.id === activeRoom.id) {
          const updatedSeats = r.seats.map((s, idx) =>
            targetSeatSet.has(idx)
              ? { ...s, heartPoints: (s.heartPoints || 0) + heartPointsPerSeat }
              : s
          );
          const updatedRoom = {
            ...r,
            totalDiamondsEarned: r.totalDiamondsEarned + diamondsTotal,
            seats: updatedSeats,
          };
          return updatedRoom;
        }
        return r;
      })
    );

    // Record Transaction
    const newTx: Transaction = {
      id: `tx_${Date.now()}`,
      userId: currentUser.id,
      userName: currentUser.displayName,
      type: 'gift_sent',
      coinsDelta: -totalCoinsNeeded,
      diamondsDelta: 0,
      details: `إرسال هدية (${gift.nameAr}) x${count} إلى ${targets.map((t) => t.name).join(', ')}`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
      status: 'completed',
      referenceId: activeRoom.id,
    };
    setTransactions((prev) => [newTx, ...prev]);

    // Trigger Flying Gift Banner Animation
    triggerFlyingGift(gift, count, targets.map((t) => t.name).join(', '));

    // Post to Room Chat (+ attach liveEvent when triggered outside VoiceRoomView)
    const now = Date.now();
    const targetLabelJoined = targets.map((t) => t.name).join(' & ');
    const targetSeatIndices = targets
      .map((t) => t.seatIndex)
      .filter((x): x is number => x !== undefined);
    const giftLiveEvent: RoomLiveEvent | undefined = options?.skipLiveBroadcast
      ? undefined
      : {
          id: `gift_${now}_${Math.random().toString(36).slice(2, 7)}`,
          kind: 'gift_throw',
          roomId: activeRoom.id,
          senderId: currentUser.id,
          senderName: currentUser.displayName,
          senderAvatar: currentUser.avatar,
          senderVipLevel: currentUser.vipLevel,
          senderLevel: currentUser.level,
          createdAt: now,
          gift: {
            id: gift.id,
            name: gift.name,
            nameAr: gift.nameAr,
            category: gift.category,
            coinPrice: gift.coinPrice,
            diamondReward: gift.diamondReward,
            icon: gift.icon,
            imageUrl: gift.imageUrl,
            videoUrl: gift.videoUrl,
            soundUrl: gift.soundUrl,
            effectDurationSec: gift.effectDurationSec,
            accentColor: gift.accentColor,
            animationType: gift.animationType,
            soundEffect: gift.soundEffect,
            isLucky: gift.isLucky,
          },
          targetSeats: targetSeatIndices,
          targetNames: targetLabelJoined,
          count,
          comboHits: 1,
          isLucky: Boolean(gift.isLucky || gift.category === 'lucky'),
        };

    const chatGiftMsg: RoomChatMessage = {
      id: `msg_${now}_${Math.random().toString(36).slice(2, 6)}`,
      roomId: activeRoom.id,
      senderId: currentUser.id,
      senderName: currentUser.displayName,
      senderAvatar: currentUser.avatar,
      vipLevel: currentUser.vipLevel,
      level: currentUser.level,
      isSystem: false,
      giftData: {
        giftId: gift.id,
        giftName: gift.nameAr,
        giftIcon: gift.icon,
        giftCount: count,
        targetUserName: targetLabelJoined,
        totalCoins: totalCoinsNeeded,
      },
      liveEvent: giftLiveEvent,
      timestamp: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setActiveRoomMessages((prev) => [...prev, chatGiftMsg]);
    if (giftLiveEvent) {
      publishRoomLiveEvent(activeRoom.id, giftLiveEvent);
    }
    if (firebaseUserRef.current?.emailVerified && firebaseUserRef.current.uid === currentUser.id) {
      void syncWalletToFirestore(currentUser.id, {
        coins: Math.max(0, currentUser.coins - totalCoinsNeeded),
        level: Math.min(100, currentUser.level + Math.floor(totalCoinsNeeded / 20000)),
      }).catch((err) => console.warn(err));
      void recordTransactionToFirestore(newTx).catch((err) => console.warn(err));
    }
    return true;
  };

  // Recharge Coins
  const rechargeCoins = (coins: number, paymentMethod: string) => {
    const nextCoins = Math.max(0, currentUser.coins + coins);
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === currentUser.id) {
          const updated = { ...u, coins: Math.max(0, u.coins + coins) };
          return updated;
        }
        return u;
      })
    );

    const newTx: Transaction = {
      id: `tx_${Date.now()}`,
      userId: currentUser.id,
      userName: currentUser.displayName,
      type: 'recharge',
      coinsDelta: coins,
      diamondsDelta: 0,
      details: `شحن رصيد ${coins.toLocaleString()} عملة عبر (${paymentMethod})`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
      status: 'completed',
    };
    setTransactions((prev) => [newTx, ...prev]);

    if (firebaseUserRef.current?.emailVerified && firebaseUserRef.current.uid === currentUser.id) {
      void syncWalletToFirestore(currentUser.id, { coins: nextCoins }).catch((err) =>
        console.warn(err)
      );
      void recordTransactionToFirestore(newTx).catch((err) => console.warn(err));
    }
  };

  // Agent Recharge User
  const agentRechargeUser = (
    agentId: string,
    targetUserCode: string,
    coinAmount: number
  ): { success: boolean; message: string } => {
    const agent = agents.find((a) => a.id === agentId);
    if (!agent) {
      return { success: false, message: 'وكيل الشحن غير مسجل' };
    }
    if (agent.balanceCoins < coinAmount) {
      return { success: false, message: 'رصيد الوكيل لا يكفي لإتمام هذه العملية' };
    }

    const targetUser = users.find((u) => u.userCode === targetUserCode);
    if (!targetUser) {
      return { success: false, message: 'لم يتم العثور على مستخدم بهذا الرمز ID' };
    }

    const commissionEarned = Math.round(coinAmount * (agent.commissionRate / 100));

    // Deduct coins from agent, add commission
    setAgents((prev) =>
      prev.map((a) => {
        if (a.id === agentId) {
          const updated = {
            ...a,
            balanceCoins: a.balanceCoins - coinAmount,
            totalRechargedCoins: a.totalRechargedCoins + coinAmount,
            totalOperations: a.totalOperations + 1,
            commissionEarnedCoins: a.commissionEarnedCoins + commissionEarned,
          };
          return updated;
        }
        return a;
      })
    );

    // Add coins to target user
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === targetUser.id) {
          const updated = { ...u, coins: u.coins + coinAmount };
          return updated;
        }
        return u;
      })
    );

    // Add transactions
    const txUser: Transaction = {
      id: `tx_${Date.now()}_u`,
      userId: targetUser.id,
      userName: targetUser.displayName,
      type: 'recharge',
      coinsDelta: coinAmount,
      diamondsDelta: 0,
      details: `شحن رصيد ${coinAmount.toLocaleString()} عملة من الوكيل المعتمد (${agent.name})`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
      status: 'completed',
      referenceId: agent.agentCode,
    };

    const txAgent: Transaction = {
      id: `tx_${Date.now()}_a`,
      userId: agent.id,
      userName: agent.name,
      type: 'agent_recharge_payout',
      coinsDelta: -coinAmount,
      diamondsDelta: 0,
      details: `تنفيذ عملية شحن للمستخدم ${targetUser.displayName} (ID: ${targetUser.userCode}) وعمولة +${commissionEarned.toLocaleString()}`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
      status: 'completed',
    };

    setTransactions((prev) => [txUser, txAgent, ...prev]);

    sound.playWinChime();
    return {
      success: true,
      message: `تم شحن ${coinAmount.toLocaleString()} عملة بنجاح للمستخدم ${targetUser.displayName}!`,
    };
  };

  // Purchase VIP
  const purchaseVip = (level: number, durationMonths: number): boolean => {
    const tier = vipTiers.find((v) => v.level === level);
    if (!tier) return false;

    const totalCost = tier.coinCostMonthly * durationMonths;
    if (currentUser.coins < totalCost) {
      setActiveModal('wallet');
      return false;
    }

    const nextCoins = Math.max(0, currentUser.coins - totalCost);
    const nextVip = Math.max(currentUser.vipLevel, level);

    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === currentUser.id) {
          const updated = {
            ...u,
            coins: u.coins - totalCost,
            vipLevel: Math.max(u.vipLevel, level),
          };
          return updated;
        }
        return u;
      })
    );

    const tx: Transaction = {
      id: `tx_${Date.now()}`,
      userId: currentUser.id,
      userName: currentUser.displayName,
      type: 'vip_purchase',
      coinsDelta: -totalCost,
      diamondsDelta: 0,
      details: `اشتراك في عضوية ${tier.nameAr} لمدة ${durationMonths} شهر`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
      status: 'completed',
    };
    setTransactions((prev) => [tx, ...prev]);

    if (firebaseUserRef.current?.emailVerified && firebaseUserRef.current.uid === currentUser.id) {
      void syncWalletToFirestore(currentUser.id, {
        coins: nextCoins,
        vipLevel: nextVip,
      }).catch((err) => console.warn(err));
      void recordTransactionToFirestore(tx).catch((err) => console.warn(err));
    }

    return true;
  };

  // Helper to sync current user's equipped frame onto any active mic seat immediately
  const syncUserFrameToSeats = (frameId: string) => {
    setRooms((prev) =>
      prev.map((r) => {
        const hasSeatedUser = r.seats.some((s) => s.userId === currentUser.id);
        if (!hasSeatedUser) return r;
        const updatedRoom = {
          ...r,
          seats: r.seats.map((s) =>
            s.userId === currentUser.id ? { ...s, activeFrameId: frameId } : s
          ),
        };
        return updatedRoom;
      })
    );
  };

  const clearEntranceBanner = () => {
    if (entranceTimerRef.current) {
      window.clearTimeout(entranceTimerRef.current);
      entranceTimerRef.current = null;
    }
    setEntranceBanner(null);
  };

  const triggerEntranceEffect = (item?: StoreItem) => {
    const hasRemovedEntrance = currentUser.activeEntranceId === '';
    if (!item && hasRemovedEntrance) return;
    const resolvedItem =
      item ||
      (currentUser.activeEntranceId
        ? storeItems.find((i) => i.id === currentUser.activeEntranceId && i.type === 'entrance')
        : undefined);
    const vipInfo = vipTiers.find((v) => v.level === currentUser.vipLevel) || vipTiers[0];
    if (!resolvedItem && (currentUser.vipLevel < 1 || hasRemovedEntrance)) return;

    sound.unlockAudio();
    if (entranceTimerRef.current) {
      window.clearTimeout(entranceTimerRef.current);
      entranceTimerRef.current = null;
    }
    const resolved = resolveEntranceStageMedia(resolvedItem);
    setEntranceBanner({
      id: `ent_${Date.now()}`,
      userName: currentUser.displayName,
      userAvatar: currentUser.avatar,
      vipLevel: currentUser.vipLevel,
      entranceName: resolvedItem?.nameAr || vipInfo?.entranceName || 'دخولية ملكية',
      entranceIcon: resolvedItem?.icon || vipInfo?.entranceIcon || '🚘',
      entrancePreviewUrl: resolved.previewThumbUrl,
      entranceVideoUrl: resolvedItem?.videoUrl?.trim() || undefined,
      entranceMediaUrl: resolved.primaryUrl,
      preferVideo: resolved.preferVideo,
      isVideoEntrance: resolved.isVideoEntrance,
      durationMs: resolved.durationMs,
      hasExplicitDuration: resolved.hasExplicitDuration,
    });
    sound.playGiftSound('fanfare');
    const timerMs = resolved.primaryUrl ? 180000 : resolved.durationMs;
    entranceTimerRef.current = window.setTimeout(() => {
      setEntranceBanner(null);
      entranceTimerRef.current = null;
    }, timerMs);
  };

  // Compute active owned store items for currentUser (including already-equipped legacy items)
  const ownedStoreItems: Record<string, OwnedStoreItemRecord> = React.useMemo(() => {
    const userOwned = ownedStoreInventory[currentUser.id] || {};
    const now = Date.now();
    const result: Record<string, OwnedStoreItemRecord> = {};

    for (const [id, rec] of Object.entries(userOwned)) {
      if (rec && rec.itemId && new Date(rec.expiresAt).getTime() > now) {
        result[id] = rec;
      }
    }

    // Backwards compatibility: ensure currently equipped store items remain visible in Backpack
    const equippedIds = [
      currentUser.activeFrameId,
      currentUser.activeEntranceId,
      currentUser.activeBadgeId,
      currentUser.activeBubbleId,
    ].filter((id): id is string => Boolean(id && id.trim().length > 0));

    for (const eqId of equippedIds) {
      if (!result[eqId] && storeItems.some((s) => s.id === eqId)) {
        const matched = storeItems.find((s) => s.id === eqId);
        const days = Math.max(1, matched?.durationDays || 30);
        result[eqId] = {
          itemId: eqId,
          purchasedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + days * 24 * 60 * 60 * 1000).toISOString(),
        };
      }
    }

    return result;
  }, [
    ownedStoreInventory,
    currentUser.id,
    currentUser.activeFrameId,
    currentUser.activeEntranceId,
    currentUser.activeBadgeId,
    currentUser.activeBubbleId,
    storeItems,
  ]);

  const isStoreItemOwned = (itemId: string): boolean => {
    if (!itemId) return false;
    const rec = ownedStoreItems[itemId];
    if (!rec) return false;
    return new Date(rec.expiresAt).getTime() > Date.now();
  };

  // Purchase Store Item (Frame, Entrance, Badge, Bubble) -> Deducts coins and transfers item to Backpack
  const purchaseStoreItem = (itemId: string): boolean => {
    const item = storeItems.find((i) => i.id === itemId);
    if (!item) return false;

    if (currentUser.coins < item.priceCoins) {
      setActiveModal('wallet');
      return false;
    }

    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === currentUser.id) {
          const updated: User = {
            ...u,
            coins: u.coins - item.priceCoins,
          };
          return updated;
        }
        return u;
      })
    );

    const nowMs = Date.now();
    const durationMs = Math.max(1, item.durationDays || 30) * 24 * 60 * 60 * 1000;
    setOwnedStoreInventory((prev) => {
      const userMap = { ...(prev[currentUser.id] || {}) };
      const existing = userMap[item.id];
      const baseMs =
        existing && new Date(existing.expiresAt).getTime() > nowMs
          ? new Date(existing.expiresAt).getTime()
          : nowMs;
      userMap[item.id] = {
        itemId: item.id,
        purchasedAt: existing?.purchasedAt || new Date(nowMs).toISOString(),
        expiresAt: new Date(baseMs + durationMs).toISOString(),
      };
      return {
        ...prev,
        [currentUser.id]: userMap,
      };
    });

    const tx: Transaction = {
      id: `tx_${Date.now()}`,
      userId: currentUser.id,
      userName: currentUser.displayName,
      type: 'item_purchase',
      coinsDelta: -item.priceCoins,
      diamondsDelta: 0,
      details: `شراء ${item.nameAr} من المتجر ونقله إلى الحقيبة لمدة ${item.durationDays} يوم`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
      status: 'completed',
    };
    setTransactions((prev) => [tx, ...prev]);

    if (firebaseUserRef.current?.emailVerified && firebaseUserRef.current.uid === currentUser.id) {
      void syncWalletToFirestore(currentUser.id, {
        coins: Math.max(0, currentUser.coins - item.priceCoins),
      }).catch((err) => console.warn(err));
      void recordTransactionToFirestore(tx).catch((err) => console.warn(err));
    }

    sound.playWinChime();
    return true;
  };

  // Equip or Unequip (itemId === '') Item from Backpack (Strictly requires ownership to equip)
  const equipInventoryItem = (
    type: 'frame' | 'entrance' | 'badge' | 'bubble' | 'vip',
    itemId: string,
    bypassOwnership = false
  ): boolean => {
    if (itemId && type !== 'vip' && !bypassOwnership && !isStoreItemOwned(itemId)) {
      return false;
    }

    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === currentUser.id) {
          let updated = u;
          if (type === 'frame') updated = { ...u, activeFrameId: itemId };
          if (type === 'entrance') updated = { ...u, activeEntranceId: itemId };
          if (type === 'badge') updated = { ...u, activeBadgeId: itemId };
          if (type === 'bubble') updated = { ...u, activeBubbleId: itemId };
          return updated;
        }
        return u;
      })
    );
    if (type === 'frame') {
      syncUserFrameToSeats(itemId);
    }
    if (type === 'entrance') {
      if (!itemId) {
        clearEntranceBanner();
      } else if (activeRoomId) {
        const targetEntrance = storeItems.find((i) => i.id === itemId && i.type === 'entrance');
        if (targetEntrance) triggerEntranceEffect(targetEntrance);
      }
    }
    if (
      firebaseUserRef.current?.emailVerified &&
      firebaseUserRef.current.uid === currentUser.id &&
      type !== 'vip'
    ) {
      const equipPatch =
        type === 'frame'
          ? { activeFrameId: itemId }
          : type === 'entrance'
          ? { activeEntranceId: itemId }
          : type === 'badge'
          ? { activeBadgeId: itemId }
          : { activeBubbleId: itemId };
      void syncCosmeticsEquipToFirestore(currentUser.id, equipPatch).catch((err) =>
        console.warn(err)
      );
    }
    sound.playMicClick(Boolean(itemId));
    return true;
  };

  // Convert Diamonds to Coins
  const convertDiamondsToCoins = (diamondsToExchange: number): boolean => {
    if (currentUser.diamonds < diamondsToExchange) {
      return false;
    }

    // Exchange rate: 1 Diamond = 2 Coins + 10% bonus
    const coinsReceived = Math.round(diamondsToExchange * 2.1);

    const nextDiamonds = Math.max(0, currentUser.diamonds - diamondsToExchange);
    const nextCoins = Math.max(0, currentUser.coins + coinsReceived);

    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === currentUser.id) {
          const updated = {
            ...u,
            diamonds: u.diamonds - diamondsToExchange,
            coins: u.coins + coinsReceived,
          };
          return updated;
        }
        return u;
      })
    );

    const tx: Transaction = {
      id: `tx_${Date.now()}`,
      userId: currentUser.id,
      userName: currentUser.displayName,
      type: 'exchange_diamonds',
      coinsDelta: coinsReceived,
      diamondsDelta: -diamondsToExchange,
      details: `استبدال ${diamondsToExchange.toLocaleString()} ألماس بـ ${coinsReceived.toLocaleString()} عملة ذهبية`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
      status: 'completed',
    };
    setTransactions((prev) => [tx, ...prev]);

    if (firebaseUserRef.current?.emailVerified && firebaseUserRef.current.uid === currentUser.id) {
      void syncWalletToFirestore(currentUser.id, {
        coins: nextCoins,
        diamonds: nextDiamonds,
      }).catch((err) => console.warn(err));
      void recordTransactionToFirestore(tx).catch((err) => console.warn(err));
    }

    return true;
  };

  // Request Profit Withdrawal
  const requestWithdrawal = (diamondsAmount: number, bankInfo: string): boolean => {
    if (currentUser.diamonds < diamondsAmount) {
      return false;
    }

    const nextDiamonds = Math.max(0, currentUser.diamonds - diamondsAmount);

    // Deduction
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === currentUser.id) {
          const updated = { ...u, diamonds: u.diamonds - diamondsAmount };
          return updated;
        }
        return u;
      })
    );

    // 100,000 Diamonds = 500 USD approx
    const usdValue = Math.round(diamondsAmount / 200);

    const tx: Transaction = {
      id: `tx_${Date.now()}`,
      userId: currentUser.id,
      userName: currentUser.displayName,
      type: 'withdrawal',
      coinsDelta: 0,
      diamondsDelta: -diamondsAmount,
      details: `طلب سحب أرباح بقيمة $${usdValue.toLocaleString()} (${diamondsAmount.toLocaleString()} ألماس) إلى حساب: ${bankInfo}`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
      status: 'pending',
    };
    setTransactions((prev) => [tx, ...prev]);

    if (firebaseUserRef.current?.emailVerified && firebaseUserRef.current.uid === currentUser.id) {
      void syncWalletToFirestore(currentUser.id, { diamonds: nextDiamonds }).catch((err) =>
        console.warn(err)
      );
      void recordTransactionToFirestore(tx).catch((err) => console.warn(err));
    }

    return true;
  };

  // Create Voice Room
  const createVoiceRoom = (roomData: {
    title: string;
    category: VoiceRoom['category'];
    type: VoiceRoom['type'];
    seatCount: VoiceRoom['seatCount'];
    password?: string;
    backgroundId?: string;
    backgroundUrl?: string;
  }) => {
    const cleanBgUrl = roomData.backgroundUrl?.trim() || '';
    const newRoom: VoiceRoom = {
      id: `room_${Date.now()}`,
      roomNo: `${Math.floor(1000 + Math.random() * 9000)}`,
      title: roomData.title,
      description: 'مرحباً بالجميع في غرفتنا الصوتية',
      coverImage:
        cleanBgUrl ||
        'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=600&q=80',
      backgroundId: roomData.backgroundId || (cleanBgUrl ? undefined : 'midnight'),
      backgroundUrl: cleanBgUrl || undefined,
      category: roomData.category,
      type: roomData.type,
      password: roomData.type === 'password' ? roomData.password?.trim() || '' : undefined,
      ownerId: currentUser.id,
      ownerName: currentUser.displayName,
      ownerAvatar: currentUser.avatar,
      seatCount: roomData.seatCount,
      seats: Array.from({ length: roomData.seatCount }, (_, i) => ({
        index: i,
        userId: i === 0 ? currentUser.id : null,
        userName: i === 0 ? currentUser.displayName : undefined,
        userAvatar: i === 0 ? currentUser.avatar : undefined,
        vipLevel: i === 0 ? currentUser.vipLevel : 0,
        level: i === 0 ? currentUser.level : 0,
        activeFrameId: i === 0 ? currentUser.activeFrameId : undefined,
        isMuted: false,
        isLocked: false,
        isReserved: false,
        isSpeaking: i === 0,
        audioLevel: i === 0 ? 50 : 0,
      })),
      moderators: [currentUser.id],
      bannedUserIds: [],
      onlineViewersCount: 1,
      totalDiamondsEarned: 0,
      tags: ['غرفة جديدة', 'ترحيب'],
    };

    setRooms((prev) => [newRoom, ...prev]);
    if (isAdminAccount) {
      void sendAdminCommand('CREATE_ROOM', { room: newRoom });
    }
    if (firebaseUserRef.current?.emailVerified) {
      const fbRoom: VoiceRoom = { ...newRoom, ownerId: firebaseUserRef.current.uid };
      firestoreRoomIdsRef.current.add(fbRoom.id);
      void upsertRoomToFirestore(fbRoom).catch((err) => console.warn(err));
    }
    setActiveRoomId(newRoom.id);
    setActiveRoomMessages([
      {
        id: `msg_${Date.now()}`,
        roomId: newRoom.id,
        senderId: 'system',
        senderName: 'نظام الغرفة',
        senderAvatar: '',
        vipLevel: 0,
        level: 0,
        isSystem: true,
        text: `أنشأ ${currentUser.displayName} الغرفة (${newRoom.title}) كمالك الغرفة 👑`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  // Update User Profile (Name, Avatar, Bio, Country, Special ID userCode, etc.)
  const updateUserProfile = (updates: Partial<User>) => {
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === currentUser.id) {
          const updated = { ...u, ...updates };
          return updated;
        }
        return u;
      })
    );
    if (firebaseUserRef.current?.emailVerified && firebaseUserRef.current.uid === currentUser.id) {
      void syncOwnProfileToFirestore(currentUser.id, updates).catch((err) => console.warn(err));
    }
  };

  // Admin Actions
  const adminAddBalance = (userId: string, coins: number, diamonds: number, note: string) => {
    const targetUser = users.find((u) => u.id === userId);
    const nextCoins = targetUser ? Math.max(0, targetUser.coins + coins) : undefined;
    const nextDiamonds = targetUser ? Math.max(0, targetUser.diamonds + diamonds) : undefined;

    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === userId) {
          const updated = {
            ...u,
            coins: Math.max(0, u.coins + coins),
            diamonds: Math.max(0, u.diamonds + diamonds),
          };
          return updated;
        }
        return u;
      })
    );

    const tx: Transaction = {
      id: `tx_${Date.now()}`,
      userId,
      userName: targetUser?.displayName || 'مستخدم',
      type: 'admin_adjustment',
      coinsDelta: coins,
      diamondsDelta: diamonds,
      details: `تعديل رصيد إداري: ${note}`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
      status: 'completed',
    };
    setTransactions((prev) => [tx, ...prev]);
    void sendAdminCommand('ADD_BALANCE', {
      userId,
      ...(nextCoins !== undefined ? { coins: nextCoins } : {}),
      ...(nextDiamonds !== undefined ? { diamonds: nextDiamonds } : {}),
      coinsDelta: coins,
      diamondsDelta: diamonds,
      note,
      tx,
    });
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current) && targetUser) {
      void syncAdminUserPatchToFirestore(targetUser, {
        ...(nextCoins !== undefined ? { coins: nextCoins } : {}),
        ...(nextDiamonds !== undefined ? { diamonds: nextDiamonds } : {}),
      }).catch((err) => console.warn(err));
      void recordTransactionToFirestore(tx).catch((err) => console.warn(err));
    }
  };

  const adminToggleBan = (userId: string) => {
    const target = users.find((u) => u.id === userId);
    const nextBanned = target ? !target.isBanned : true;
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === userId) {
          const updated = { ...u, isBanned: !u.isBanned };
          return updated;
        }
        return u;
      })
    );
    void sendAdminCommand('TOGGLE_BAN', { userId, isBanned: nextBanned });
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current) && target) {
      void syncAdminUserPatchToFirestore(target, { isBanned: nextBanned }).catch((err) =>
        console.warn(err)
      );
    }
  };

  const adminToggleMute = (userId: string) => {
    const target = users.find((u) => u.id === userId);
    const nextMuted = target ? !target.isMuted : true;
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === userId) {
          const updated = { ...u, isMuted: !u.isMuted };
          return updated;
        }
        return u;
      })
    );
    void sendAdminCommand('TOGGLE_MUTE', { userId, isMuted: nextMuted });
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current) && target) {
      void syncAdminUserPatchToFirestore(target, { isMuted: nextMuted }).catch((err) =>
        console.warn(err)
      );
    }
  };

  const adminSetVipLevel = (userId: string, level: number) => {
    const target = users.find((u) => u.id === userId);
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === userId) {
          const updated = { ...u, vipLevel: level };
          return updated;
        }
        return u;
      })
    );
    void sendAdminCommand('SET_VIP_LEVEL', { userId, vipLevel: level });
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current) && target) {
      void syncAdminUserPatchToFirestore(target, { vipLevel: level }).catch((err) =>
        console.warn(err)
      );
    }
  };

  const adminCloseRoom = (roomId: string) => {
    if (activeRoomId === roomId) {
      leaveRoom();
    }
    setRooms((prev) => prev.filter((r) => r.id !== roomId));
    void sendAdminCommand('CLOSE_ROOM', { roomId });
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
      firestoreRoomIdsRef.current.delete(roomId);
      void deleteRoomFromFirestore(roomId).catch((err) => console.warn(err));
    }
  };

  const sendAdminCatalogMutation = React.useCallback(
    async (
      url: string,
      method: 'POST' | 'PUT' | 'DELETE',
      body?: unknown
    ): Promise<{ ok: boolean; data?: Record<string, unknown> }> => {
      const headers = await getAdminAuthHeaders();
      if (!headers) {
        setCloudMessage('يرجى تسجيل الدخول بحساب المدير لمزامنة التعديلات لجميع المستخدمين.');
        return { ok: false };
      }
      try {
        const res = await fetch(url, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.status === 404 || !contentType.includes('application/json')) {
          return { ok: false };
        }
        const jsonData = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) {
          setCloudMessage(
            (typeof jsonData.error === 'string' && jsonData.error) ||
              'تعذر مزامنة التعديل مع الخادم لجميع المستخدمين.'
          );
          return { ok: false, data: jsonData };
        }
        if (typeof jsonData.version === 'number') {
          lastServerVersionsRef.current.catalog = jsonData.version;
        }
        return { ok: true, data: jsonData };
      } catch {
        setCloudMessage('تعذر الاتصال بالخادم لمزامنة التعديل، يرجى المحاولة مرة أخرى.');
        return { ok: false };
      }
    },
    [getAdminAuthHeaders]
  );

  // When Admin logs in, push any existing local real gifts/storeItems/backgrounds once to Server Catalog
  const hasSyncedLocalCatalogToServerRef = React.useRef<boolean>(false);
  useEffect(() => {
    if (!isAdminAccount || hasSyncedLocalCatalogToServerRef.current) return;
    const realLocalGifts = sanitizeRealGifts(gifts);
    const realLocalStore = sanitizeRealStoreItems(storeItems);
    const realLocalBgs = roomBackgrounds;
    if (realLocalGifts.length === 0 && realLocalStore.length === 0 && realLocalBgs.length === 0) {
      return;
    }
    hasSyncedLocalCatalogToServerRef.current = true;
    void sendAdminCatalogMutation('/api/admin/catalog/sync', 'POST', {
      gifts: realLocalGifts,
      storeItems: realLocalStore,
      roomBackgrounds: realLocalBgs,
    }).then((result) => {
      if (result.ok && result.data) {
        handleServerCatalogPayload(result.data as Parameters<typeof handleServerCatalogPayload>[0]);
      }
    });
  }, [isAdminAccount, gifts, storeItems, roomBackgrounds, sendAdminCatalogMutation, handleServerCatalogPayload]);

  const adminCreateRoomBackground = (bg: { nameAr: string; imageUrl: string }): RoomBackground => {
    const nowIso = new Date().toISOString();
    const newBg: RoomBackground = {
      id: `roombg_${Date.now()}`,
      nameAr: bg.nameAr.trim() || 'خلفية غرفة مخصصة',
      imageUrl: bg.imageUrl.trim(),
      createdAt: nowIso.slice(0, 10),
      updatedAt: nowIso,
    };
    serverCatalogRef.current = {
      ...serverCatalogRef.current,
      deletedBackgroundIds: serverCatalogRef.current.deletedBackgroundIds.filter((id) => id !== newBg.id),
      roomBackgrounds: [newBg, ...serverCatalogRef.current.roomBackgrounds.filter((b) => b.id !== newBg.id)],
    };
    setRoomBackgrounds((prev) => [newBg, ...prev]);
    void sendAdminCatalogMutation('/api/admin/catalog/backgrounds', 'POST', newBg);
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
      void publishRoomBackgroundToFirestore(newBg).catch((err) => console.warn(err));
    }
    return newBg;
  };

  const adminDeleteRoomBackground = (bgId: string) => {
    serverCatalogRef.current = {
      ...serverCatalogRef.current,
      deletedBackgroundIds: Array.from(new Set([bgId, ...serverCatalogRef.current.deletedBackgroundIds])),
      roomBackgrounds: serverCatalogRef.current.roomBackgrounds.filter((b) => b.id !== bgId),
    };
    setRoomBackgrounds((prev) => prev.filter((b) => b.id !== bgId));
    void sendAdminCatalogMutation(
      `/api/admin/catalog/backgrounds/${encodeURIComponent(bgId)}`,
      'DELETE'
    );
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
      void deleteRoomBackgroundFromFirestore(bgId).catch((err) => console.warn(err));
    }
  };

  const adminCreateGift = (gift: GiftItem) => {
    const stampedGift: GiftItem = { ...gift, updatedAt: new Date().toISOString() };
    serverCatalogRef.current = {
      ...serverCatalogRef.current,
      deletedGiftIds: serverCatalogRef.current.deletedGiftIds.filter((id) => id !== stampedGift.id),
      gifts: [
        stampedGift,
        ...serverCatalogRef.current.gifts.filter(
          (g) => g.id !== stampedGift.id && !g.isStarterDefault && g.id !== STARTER_DEFAULT_GIFT_ID
        ),
      ],
    };
    setGifts((prev) => [
      stampedGift,
      ...prev.filter((g) => g.id !== stampedGift.id && !g.isStarterDefault && g.id !== STARTER_DEFAULT_GIFT_ID),
    ]);
    void sendAdminCatalogMutation('/api/admin/catalog/gifts', 'POST', stampedGift).then((res) => {
      if (res.ok) {
        setCloudMessage('تم حفظ الهدية على السيرفر ونشرها لجميع المستخدمين المتصلين فوراً.');
      }
    });
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
      void publishGiftToFirestore(stampedGift).catch((err) => console.warn(err));
    }
  };

  const adminUpdateGift = (giftId: string, updates: Partial<GiftItem>) => {
    const nowIso = new Date().toISOString();
    const stampedUpdates: Partial<GiftItem> = { ...updates, updatedAt: nowIso };
    const currentGift = gifts.find((g) => g.id === giftId);
    const mergedGift = currentGift ? { ...currentGift, ...stampedUpdates } : stampedUpdates;
    if (giftId !== STARTER_DEFAULT_GIFT_ID && currentGift) {
      serverCatalogRef.current = {
        ...serverCatalogRef.current,
        gifts: serverCatalogRef.current.gifts.map((g) =>
          g.id === giftId ? { ...g, ...stampedUpdates } : g
        ),
      };
    }
    setGifts((prev) =>
      prev.map((g) => {
        if (g.id === giftId) {
          const updated = { ...g, ...stampedUpdates };
          return updated;
        }
        return g;
      })
    );
    if (giftId !== STARTER_DEFAULT_GIFT_ID) {
      void sendAdminCatalogMutation(
        `/api/admin/catalog/gifts/${encodeURIComponent(giftId)}`,
        'PUT',
        mergedGift
      );
      if (isVerifiedFirebaseAdmin(firebaseUserRef.current) && currentGift) {
        void publishGiftToFirestore(mergedGift as GiftItem).catch((err) => console.warn(err));
      }
    }
  };

  const adminDeleteGift = (giftId: string) => {
    if (giftId === STARTER_DEFAULT_GIFT_ID) return;
    serverCatalogRef.current = {
      ...serverCatalogRef.current,
      deletedGiftIds: Array.from(new Set([giftId, ...serverCatalogRef.current.deletedGiftIds])),
      gifts: serverCatalogRef.current.gifts.filter(
        (g) => g.id !== giftId && !g.isStarterDefault && g.id !== STARTER_DEFAULT_GIFT_ID
      ),
    };
    setGifts((prev) => {
      const remaining = prev.filter(
        (g) => g.id !== giftId && !g.isStarterDefault && g.id !== STARTER_DEFAULT_GIFT_ID
      );
      return remaining.length > 0 ? remaining : [STARTER_DEFAULT_GIFT];
    });
    void sendAdminCatalogMutation(`/api/admin/catalog/gifts/${encodeURIComponent(giftId)}`, 'DELETE');
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
      void deleteGiftFromFirestore(giftId).catch((err) => console.warn(err));
    }
  };

  const adminCreateStoreItem = (item: StoreItem) => {
    const stampedItem: StoreItem = { ...item, updatedAt: new Date().toISOString() };
    serverCatalogRef.current = {
      ...serverCatalogRef.current,
      deletedStoreIds: serverCatalogRef.current.deletedStoreIds.filter((id) => id !== stampedItem.id),
      storeItems: [
        stampedItem,
        ...serverCatalogRef.current.storeItems.filter((i) => i.id !== stampedItem.id),
      ],
    };
    setStoreItems((prev) => [stampedItem, ...prev.filter((i) => i.id !== stampedItem.id)]);
    void sendAdminCatalogMutation('/api/admin/catalog/store-items', 'POST', stampedItem);
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
      void publishStoreItemToFirestore(stampedItem).catch((err) => console.warn(err));
    }
  };

  const adminUpdateStoreItem = (itemId: string, updates: Partial<StoreItem>) => {
    const nowIso = new Date().toISOString();
    const stampedUpdates: Partial<StoreItem> = { ...updates, updatedAt: nowIso };
    const currentItem = storeItems.find((item) => item.id === itemId);
    const mergedItem = currentItem ? { ...currentItem, ...stampedUpdates } : stampedUpdates;
    serverCatalogRef.current = {
      ...serverCatalogRef.current,
      storeItems: serverCatalogRef.current.storeItems.map((item) =>
        item.id === itemId ? { ...item, ...stampedUpdates } : item
      ),
    };
    setStoreItems((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          const updated = { ...item, ...stampedUpdates };
          return updated;
        }
        return item;
      })
    );
    void sendAdminCatalogMutation(
      `/api/admin/catalog/store-items/${encodeURIComponent(itemId)}`,
      'PUT',
      mergedItem
    );
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current) && currentItem) {
      void publishStoreItemToFirestore(mergedItem as StoreItem).catch((err) => console.warn(err));
    }
  };

  const adminDeleteStoreItem = (itemId: string) => {
    serverCatalogRef.current = {
      ...serverCatalogRef.current,
      deletedStoreIds: Array.from(new Set([itemId, ...serverCatalogRef.current.deletedStoreIds])),
      storeItems: serverCatalogRef.current.storeItems.filter((item) => item.id !== itemId),
    };
    setStoreItems((prev) => prev.filter((item) => item.id !== itemId));
    void sendAdminCatalogMutation(
      `/api/admin/catalog/store-items/${encodeURIComponent(itemId)}`,
      'DELETE'
    );
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
      void deleteStoreItemFromFirestore(itemId).catch((err) => console.warn(err));
    }
  };

  const adminCreateAgent = (agentData: Partial<RechargeAgent>) => {
    const newAgent: RechargeAgent = {
      id: `agent_${Date.now()}`,
      agentCode: `AGENT-${Math.floor(100 + Math.random() * 900)}`,
      name: agentData.name || 'وكيل جديد',
      phone: agentData.phone || '+966 50 000 0000',
      avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&q=80',
      balanceCoins: agentData.balanceCoins || 1000000,
      totalRechargedCoins: 0,
      totalOperations: 0,
      commissionEarnedCoins: 0,
      commissionRate: agentData.commissionRate || 5,
      status: 'active',
    };
    setAgents((prev) => [newAgent, ...prev]);
    void sendAdminCommand('CREATE_AGENT', { agent: newAgent });
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
      void upsertAgentToFirestore(newAgent).catch((err) => console.warn(err));
    }
  };

  const adminTopupAgent = (agentId: string, coins: number) => {
    const targetAgent = agents.find((a) => a.id === agentId);
    const updatedAgent = targetAgent
      ? { ...targetAgent, balanceCoins: targetAgent.balanceCoins + coins }
      : null;

    setAgents((prev) =>
      prev.map((a) => {
        if (a.id === agentId) {
          const updated = { ...a, balanceCoins: a.balanceCoins + coins };
          return updated;
        }
        return a;
      })
    );
    if (updatedAgent) {
      void sendAdminCommand('TOPUP_AGENT', { agent: updatedAgent });
      if (isVerifiedFirebaseAdmin(firebaseUserRef.current)) {
        void upsertAgentToFirestore(updatedAgent).catch((err) => console.warn(err));
      }
    }
  };

  const adminUpdateAgencyStatus = (agencyId: string, status: 'active' | 'pending' | 'suspended') => {
    const targetAgency = agencies.find((a) => a.id === agencyId);
    setAgencies((prev) =>
      prev.map((a) => {
        if (a.id === agencyId) {
          const updated = { ...a, status };
          return updated;
        }
        return a;
      })
    );
    void sendAdminCommand('UPDATE_AGENCY_STATUS', { agencyId, status });
    if (isVerifiedFirebaseAdmin(firebaseUserRef.current) && targetAgency) {
      void upsertAgencyToFirestore({ ...targetAgency, status }).catch((err) => console.warn(err));
    }
  };

  // Soundboard Trigger
  const triggerSoundboard = (type: 'applause' | 'oud' | 'fanfare' | 'roar' | 'magic') => {
    if (type === 'applause') sound.playApplause();
    else if (type === 'oud') sound.playOudSample();
    else sound.playGiftSound(type);

    if (activeRoom) {
      const msg: RoomChatMessage = {
        id: `msg_${Date.now()}`,
        roomId: activeRoom.id,
        senderId: currentUser.id,
        senderName: currentUser.displayName,
        senderAvatar: currentUser.avatar,
        vipLevel: currentUser.vipLevel,
        level: currentUser.level,
        isSystem: true,
        text: `قام ${currentUser.displayName} بتشغيل مؤثر صوتي (${type === 'applause' ? 'تصفيق حار 👏' : type === 'oud' ? 'تقاسيم عود 🎶' : type})`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setActiveRoomMessages((prev) => [...prev, msg]);
    }
  };

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        t,
        currentView,
        setCurrentView,
        isAdminAccount,
        adminEmail: adminSession?.email || adminAuthStatus?.emailHint || ADMIN_EMAIL,
        adminSession,
        adminAuthStatus,
        refreshAdminAuthStatus,
        claimAdminEmailAccount,
        loginAdminEmailAccount,
        updateAdminEmailCredentials,
        activeTab,
        setActiveTab,
        currentUser,
        users,
        rooms,
        roomBackgrounds,
        activeRoom,
        activeRoomMessages,
        gifts,
        vipTiers,
        storeItems,
        agencies,
        agents,
        staff,
        transactions,
        flyingGift,
        entranceBanner,
        luckyConfig,
        updateLuckyConfig,
        agoraConfig,
        updateAgoraConfig,
        bagGifts,
        addBagGifts,
        consumeBagGift,
        globalJackpotBanner,
        triggerGlobalJackpotBanner,
        evaluateLuckyGiftWin,
        activeModal,
        setActiveModal,
        viewingProfileUser,
        setViewingProfileUser,
        isRoomOwner,
        isRoomModerator,
        canManageRoom,
        joinRoom,
        leaveRoom,
        takeSeat,
        leaveSeat,
        toggleMic,
        toggleSeatLock,
        toggleAllSeatsLock,
        toggleSeatMuteByModerator,
        kickUserFromSeat,
        clearSeatHeartPoints,
        toggleRoomModerator,
        adminToggleRoomModerator,
        banUserFromRoom,
        unbanUserFromRoom,
        updateRoomPrivacySettings,
        sendRoomMessage,
        appendRoomMessage,
        sendGift,
        triggerFlyingGift,
        rechargeCoins,
        agentRechargeUser,
        purchaseVip,
        ownedStoreItems,
        isStoreItemOwned,
        purchaseStoreItem,
        equipInventoryItem,
        triggerEntranceEffect,
        clearEntranceBanner,
        convertDiamondsToCoins,
        requestWithdrawal,
        createVoiceRoom,
        updateUserProfile,
        adminAddBalance,
        adminToggleBan,
        adminToggleMute,
        adminSetVipLevel,
        adminCloseRoom,
        adminCreateRoomBackground,
        adminDeleteRoomBackground,
        adminCreateGift,
        adminUpdateGift,
        adminDeleteGift,
        adminCreateStoreItem,
        adminUpdateStoreItem,
        adminDeleteStoreItem,
        adminCreateAgent,
        adminTopupAgent,
        adminUpdateAgencyStatus,
        switchUserIdentity,
        triggerSoundboard,
        authUser,
        authReady,
        authLoading,
        authError,
        clearAuthError,
        guestAccessBypass,
        enterAsGuestDemo,
        returnToAuthScreen,
        cloudMessage,
        registerWithEmailProfile,
        loginWithEmail,
        loginWithGoogle,
        firebaseUser,
        firebaseStatus,
        refreshFirebaseConnection,
        publishRoomLiveEvent,
        subscribeRoomLiveEvents,
        signOutCloud,
        purgeMockCatalogs,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
