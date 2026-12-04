import { AppError } from '../../domain/errors';
import {
  MAX_PICKS_PER_RECIPIENT,
  type FamilyMemberAccount,
  type FamilyOverview,
  type FamilySyncEvent,
  type GiftItem,
  type GiftStatus,
  type NormalizedGiftInput,
  type NormalizedNewMemberInput,
  type PickGiftResult,
  type PickedGiftSummary,
  type SetPickBoughtResult,
  type UndoPickResult,
  type WishlistView,
} from '../../domain/models';
import type {
  AppServices,
  AuthGateway,
  AuthSessionUser,
  MemberManagementGateway,
  RealtimeGateway,
  WishlistGateway,
} from '../../domain/ports';
import { normalizeUsername, usernameToAuthEmail } from '../../domain/validation';
import { BrowserExternalLinkAdapter } from '../platform/externalLinks';
import { BrowserLifecycleAdapter } from '../platform/lifecycle';

interface StoredGift {
  id: string;
  ownerMemberId: string;
  name: string;
  note: string | null;
  storeUrl: string | null;
  ownerShadowEdited: boolean;
  ownerShadowName: string | null;
  ownerShadowNote: string | null;
  ownerShadowStoreUrl: string | null;
  ownerShadowRemoved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PreviewCanonicalGiftSnapshot {
  readonly id: string;
  readonly name: string;
  readonly note: string | null;
  readonly storeUrl: string | null;
  readonly ownerShadowEdited: boolean;
  readonly ownerShadowRemoved: boolean;
  readonly isPicked: boolean;
}

function makeStoredGift(
  fields: Pick<
    StoredGift,
    'id' | 'ownerMemberId' | 'name' | 'note' | 'storeUrl' | 'createdAt' | 'updatedAt'
  >
): StoredGift {
  return {
    ...fields,
    ownerShadowEdited: false,
    ownerShadowName: null,
    ownerShadowNote: null,
    ownerShadowStoreUrl: null,
    ownerShadowRemoved: false,
  };
}

interface StoredPick {
  id: string;
  giftId: string;
  giverMemberId: string;
  recipientMemberId: string;
  pickedAt: string;
  boughtAt: string | null;
}

const PREVIEW_USER: AuthSessionUser = {
  id: 'preview-auth-ana',
  email: 'ana@macorol.wishlist',
};

const previewRealtimeEmitters = new WeakMap<RealtimeGateway, (event: FamilySyncEvent) => void>();
const previewCanonicalGetters = new WeakMap<
  WishlistGateway,
  (memberId: string) => readonly PreviewCanonicalGiftSnapshot[]
>();
const previewPickUndos = new WeakMap<
  WishlistGateway,
  (pickId: string) => Promise<UndoPickResult>
>();

export function emitPreviewRealtimeEvent(
  realtime: RealtimeGateway,
  event: FamilySyncEvent
): void {
  previewRealtimeEmitters.get(realtime)?.(event);
}

export function getPreviewCanonicalGifts(
  wishlist: WishlistGateway,
  memberId: string
): readonly PreviewCanonicalGiftSnapshot[] {
  return previewCanonicalGetters.get(wishlist)?.(memberId) ?? [];
}

export async function undoPreviewPickAsOtherMember(
  wishlist: WishlistGateway,
  pickId: string
): Promise<UndoPickResult> {
  const undoFn = previewPickUndos.get(wishlist);
  if (!undoFn) {
    throw new Error('undoPreviewPickAsOtherMember can only be used with preview services.');
  }
  return undoFn(pickId);
}

export function createPreviewServices(previewMode: string): AppServices {
  const viewerId = 'member-ana';
  let nextSeq = 100;

  let currentUser: AuthSessionUser | null =
    previewMode === 'signin' ? null : PREVIEW_USER;
  const authListeners = new Set<(user: AuthSessionUser | null) => void>();
  const syncListeners = new Set<(event: FamilySyncEvent) => void>();

  const emitSync = (event: FamilySyncEvent) => {
    for (const listener of syncListeners) {
      listener(event);
    }
  };

  const realtime: RealtimeGateway = {
    subscribeToFamily(_familyId, handlers) {
      syncListeners.add(handlers.onSync);
      return () => {
        syncListeners.delete(handlers.onSync);
      };
    },
  };
  previewRealtimeEmitters.set(realtime, emitSync);

  const membersList: Array<{
    id: string;
    displayName: string;
    username: string;
    isOrganizer: boolean;
  }> = [
    { id: 'member-ana', displayName: 'Ana', username: 'ana', isOrganizer: true },
    { id: 'member-mom', displayName: 'Mom', username: 'mom', isOrganizer: false },
    { id: 'member-dad', displayName: 'Dad', username: 'dad', isOrganizer: false },
    { id: 'member-marco', displayName: 'Tito Marco', username: 'tito.marco', isOrganizer: false },
    { id: 'member-sofia', displayName: 'Cousin Sofia', username: 'cousin.sofia', isOrganizer: false },
  ];

  const gifts: StoredGift[] = [
    makeStoredGift({
      id: 'gift-ana-1',
      ownerMemberId: 'member-ana',
      name: 'Merino wool crewneck sweater',
      note: 'Size Small, warm oatmeal or forest green',
      storeUrl: 'https://example.com/merino-sweater',
      createdAt: '2026-11-20T09:00:00Z',
      updatedAt: '2026-11-20T09:00:00Z',
    }),
    makeStoredGift({
      id: 'gift-ana-2',
      ownerMemberId: 'member-ana',
      name: 'Pour-over glass coffee carafe',
      note: '600ml size for morning coffee',
      storeUrl: null,
      createdAt: '2026-11-21T10:30:00Z',
      updatedAt: '2026-11-21T10:30:00Z',
    }),
    makeStoredGift({
      id: 'gift-ana-3',
      ownerMemberId: 'member-ana',
      name: 'Linen recipe journal',
      note: 'Hardcover lay-flat binding',
      storeUrl: 'https://example.com/recipe-journal',
      createdAt: '2026-11-22T14:00:00Z',
      updatedAt: '2026-11-22T14:00:00Z',
    }),
    makeStoredGift({
      id: 'gift-mom-1',
      ownerMemberId: 'member-mom',
      name: 'Cashmere reading wrap',
      note: 'Soft camel or burgundy, one size',
      storeUrl: 'https://example.com/cashmere-wrap',
      createdAt: '2026-11-19T08:00:00Z',
      updatedAt: '2026-11-19T08:00:00Z',
    }),
    makeStoredGift({
      id: 'gift-mom-2',
      ownerMemberId: 'member-mom',
      name: 'Ceramic herb planter trio',
      note: 'Matte stoneware with drainage tray',
      storeUrl: null,
      createdAt: '2026-11-20T12:15:00Z',
      updatedAt: '2026-11-20T12:15:00Z',
    }),
    makeStoredGift({
      id: 'gift-mom-3',
      ownerMemberId: 'member-mom',
      name: 'Handcrafted wooden recipe box',
      note: 'With divider cards',
      storeUrl: 'https://example.com/recipe-box',
      createdAt: '2026-11-21T16:40:00Z',
      updatedAt: '2026-11-21T16:40:00Z',
    }),
    makeStoredGift({
      id: 'gift-mom-4',
      ownerMemberId: 'member-mom',
      name: 'Brass indoor watering can',
      note: 'Long spout for herbs',
      storeUrl: null,
      createdAt: '2026-11-22T08:10:00Z',
      updatedAt: '2026-11-22T08:10:00Z',
    }),
    makeStoredGift({
      id: 'gift-mom-5',
      ownerMemberId: 'member-mom',
      name: 'Earl Grey reserve tea tin',
      note: 'Loose leaf bergamot blend',
      storeUrl: 'https://example.com/tea-tin',
      createdAt: '2026-11-22T15:30:00Z',
      updatedAt: '2026-11-22T15:30:00Z',
    }),
    makeStoredGift({
      id: 'gift-dad-1',
      ownerMemberId: 'member-dad',
      name: 'Stainless travel thermos',
      note: '20 oz insulated bottle for early drives',
      storeUrl: 'https://example.com/thermos',
      createdAt: '2026-11-20T11:00:00Z',
      updatedAt: '2026-11-20T11:00:00Z',
    }),
    makeStoredGift({
      id: 'gift-dad-2',
      ownerMemberId: 'member-dad',
      name: 'Leather-bound chess pocket set',
      note: 'Magnetic pieces',
      storeUrl: null,
      createdAt: '2026-11-22T09:45:00Z',
      updatedAt: '2026-11-22T09:45:00Z',
    }),
    makeStoredGift({
      id: 'gift-marco-1',
      ownerMemberId: 'member-marco',
      name: 'Whole-bean espresso sampler',
      note: 'Medium roast',
      storeUrl: null,
      createdAt: '2026-11-23T08:20:00Z',
      updatedAt: '2026-11-23T08:20:00Z',
    }),
  ];

  const picks: StoredPick[] = [
    {
      id: 'pick-ana-ana-1',
      giftId: 'gift-ana-1',
      giverMemberId: 'member-mom',
      recipientMemberId: 'member-ana',
      pickedAt: '2026-11-24T09:00:00Z',
      boughtAt: null,
    },
    {
      id: 'pick-mom-marco',
      giftId: 'gift-mom-1',
      giverMemberId: 'member-marco',
      recipientMemberId: 'member-mom',
      pickedAt: '2026-11-24T10:00:00Z',
      boughtAt: null,
    },
    {
      id: 'pick-dad-ana',
      giftId: 'gift-dad-1',
      giverMemberId: 'member-ana',
      recipientMemberId: 'member-dad',
      pickedAt: '2026-11-24T11:00:00Z',
      boughtAt: null,
    },
  ];

  const auth: AuthGateway = {
    async getCurrentUser() {
      return currentUser;
    },
    onAuthChange(listener) {
      authListeners.add(listener);
      return () => authListeners.delete(listener);
    },
    async signInWithUsername(username, password) {
      if (password === 'wrongpass') {
        throw new AppError(
          'INVALID_CREDENTIALS',
          'That username or password did not match. Try password 12345678 in preview mode.'
        );
      }
      const clean = normalizeUsername(username) || 'ana';
      currentUser = {
        id: PREVIEW_USER.id,
        email: usernameToAuthEmail(clean),
      };
      for (const l of authListeners) l(currentUser);
      return currentUser;
    },
    async signOut() {
      currentUser = null;
      for (const l of authListeners) l(null);
    },
  };

  function toGiftItem(
    g: StoredGift,
    isOwn: boolean,
    viewerPickCountForRecipient: number,
    maxPicksPerRecipient: number
  ): GiftItem {
    const pick = picks.find((p) => p.giftId === g.id) ?? null;
    if (isOwn) {
      return {
        id: g.id,
        name: g.ownerShadowEdited ? (g.ownerShadowName ?? g.name) : g.name,
        note: g.ownerShadowEdited ? g.ownerShadowNote : g.note,
        storeUrl: g.ownerShadowEdited ? g.ownerShadowStoreUrl : g.storeUrl,
        createdAt: g.createdAt,
        updatedAt: g.updatedAt,
        status: 'available',
        canPick: false,
        canEdit: true,
        pickId: null,
      };
    }

    let status: GiftStatus = 'available';
    if (pick) {
      status = pick.giverMemberId === viewerId ? 'picked_by_you' : 'already_picked';
    }
    return {
      id: g.id,
      name: g.name,
      note: g.note,
      storeUrl: g.storeUrl,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
      status,
      canPick: pick === null && viewerPickCountForRecipient < maxPicksPerRecipient,
      canEdit: false,
      pickId: pick && pick.giverMemberId === viewerId ? pick.id : null,
    };
  }

  function reconcileUndoPick(pickId: string, expectedGiverId?: string): UndoPickResult {
    const idx = picks.findIndex((p) => p.id === pickId);
    if (idx === -1) {
      return { outcome: 'already_undone', pickId };
    }
    const removed = picks[idx]!;
    if (expectedGiverId && removed.giverMemberId !== expectedGiverId) {
      throw new AppError('ACCESS_DENIED', 'You can only undo your own gift pick.');
    }
    picks.splice(idx, 1);

    const giftIdx = gifts.findIndex((g) => g.id === removed.giftId);
    if (giftIdx !== -1) {
      const targetGift = gifts[giftIdx]!;
      if (targetGift.ownerShadowRemoved) {
        gifts.splice(giftIdx, 1);
      } else if (targetGift.ownerShadowEdited) {
        targetGift.name = targetGift.ownerShadowName ?? targetGift.name;
        targetGift.note = targetGift.ownerShadowNote;
        targetGift.storeUrl = targetGift.ownerShadowStoreUrl;
        targetGift.ownerShadowEdited = false;
        targetGift.ownerShadowName = null;
        targetGift.ownerShadowNote = null;
        targetGift.ownerShadowStoreUrl = null;
        targetGift.ownerShadowRemoved = false;
        targetGift.updatedAt = new Date().toISOString();
      }
    }

    emitSync({ scope: 'wishlist', memberId: removed.recipientMemberId });
    return {
      outcome: 'undone',
      pickId: removed.id,
      giftId: removed.giftId,
      recipientMemberId: removed.recipientMemberId,
    };
  }

  const wishlist: WishlistGateway = {
    async getFamily(): Promise<FamilyOverview> {
      const viewer = membersList.find((m) => m.id === viewerId)!;
      const viewerGifts = gifts.filter(
        (g) => g.ownerMemberId === viewerId && !g.ownerShadowRemoved
      );
      const viewerPickCount = picks.filter((p) => p.giverMemberId === viewerId).length;
      const relatives = membersList
        .filter((m) => m.id !== viewerId)
        .sort((a, b) => a.displayName.localeCompare(b.displayName))
        .map((m) => {
          const count = gifts.filter((g) => g.ownerMemberId === m.id).length;
          const relativePickCount = picks.filter(
            (p) => p.giverMemberId === viewerId && p.recipientMemberId === m.id
          ).length;
          return {
            memberId: m.id,
            displayName: m.displayName,
            giftCount: count,
            hasWishlist: count > 0,
            pickedByViewer: relativePickCount > 0,
            viewerPickCount: relativePickCount,
          };
        });

      return {
        family: { id: 'family-rivera', name: 'The Rivera Family' },
        viewer: {
          memberId: viewer.id,
          displayName: viewer.displayName,
          username: viewer.username,
          isOrganizer: viewer.isOrganizer,
          giftCount: viewerGifts.length,
          pickCount: viewerPickCount,
        },
        relatives,
      };
    },

    async getWishlist(memberId: string): Promise<WishlistView> {
      const member = membersList.find((m) => m.id === memberId);
      if (!member) {
        throw new AppError('NOT_FOUND', 'Relative was not found.');
      }
      const isOwn = member.id === viewerId;
      const viewerPicks = isOwn
        ? []
        : picks
            .filter((p) => p.giverMemberId === viewerId && p.recipientMemberId === member.id)
            .sort((a, b) => a.pickedAt.localeCompare(b.pickedAt) || a.id.localeCompare(b.id));
      const viewerPickCount = viewerPicks.length;
      const viewerPickedGiftId = viewerPicks[0]?.giftId ?? null;

      const rows = gifts
        .filter((g) => g.ownerMemberId === member.id && (!isOwn || !g.ownerShadowRemoved))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .map((g) => toGiftItem(g, isOwn, viewerPickCount, MAX_PICKS_PER_RECIPIENT));

      return {
        memberId: member.id,
        displayName: member.displayName,
        isOwnWishlist: isOwn,
        viewerPickedGiftId,
        viewerPickCount,
        maxPicksPerRecipient: MAX_PICKS_PER_RECIPIENT,
        gifts: rows,
      };
    },

    async getMyPicks(): Promise<readonly PickedGiftSummary[]> {
      return picks
        .filter((p) => p.giverMemberId === viewerId)
        .map((pick) => {
          const gift = gifts.find((g) => g.id === pick.giftId);
          const recipient = membersList.find((m) => m.id === pick.recipientMemberId);
          if (!gift || !recipient) return null;
          return {
            pickId: pick.id,
            pickedAt: pick.pickedAt,
            boughtAt: pick.boughtAt,
            recipientMemberId: recipient.id,
            recipientDisplayName: recipient.displayName,
            giftId: gift.id,
            giftName: gift.name,
            giftNote: gift.note,
            storeUrl: gift.storeUrl,
          };
        })
        .filter((item): item is PickedGiftSummary => item !== null)
        .sort(
          (a, b) =>
            a.recipientDisplayName.localeCompare(b.recipientDisplayName) ||
            a.pickedAt.localeCompare(b.pickedAt) ||
            a.pickId.localeCompare(b.pickId)
        );
    },

    async setPickBought(pickId: string, bought: boolean): Promise<SetPickBoughtResult> {
      const existing = picks.find((p) => p.id === pickId);
      if (!existing) {
        throw new AppError('NOT_FOUND', 'That gift pick was not found.');
      }
      if (existing.giverMemberId !== viewerId) {
        throw new AppError('ACCESS_DENIED', 'You can only update your own gift picks.');
      }
      existing.boughtAt = bought ? (existing.boughtAt ?? new Date().toISOString()) : null;
      return {
        pickId: existing.id,
        boughtAt: existing.boughtAt,
      };
    },

    async addGift(input: NormalizedGiftInput): Promise<GiftItem> {
      const now = new Date().toISOString();
      const created = makeStoredGift({
        id: `gift-ana-${nextSeq++}`,
        ownerMemberId: viewerId,
        name: input.name,
        note: input.note,
        storeUrl: input.storeUrl,
        createdAt: now,
        updatedAt: now,
      });
      gifts.push(created);
      emitSync({ scope: 'wishlist', memberId: viewerId });
      return toGiftItem(created, true, 0, MAX_PICKS_PER_RECIPIENT);
    },

    async updateGift(giftId: string, input: NormalizedGiftInput): Promise<GiftItem> {
      const existing = gifts.find((g) => g.id === giftId);
      if (!existing || existing.ownerMemberId !== viewerId || existing.ownerShadowRemoved) {
        throw new AppError('NOT_FOUND', 'Gift was not found.');
      }
      const isPicked = picks.some((p) => p.giftId === giftId);
      if (isPicked) {
        existing.ownerShadowEdited = true;
        existing.ownerShadowName = input.name;
        existing.ownerShadowNote = input.note;
        existing.ownerShadowStoreUrl = input.storeUrl;
        existing.ownerShadowRemoved = false;
        existing.updatedAt = new Date().toISOString();
      } else {
        existing.name = input.name;
        existing.note = input.note;
        existing.storeUrl = input.storeUrl;
        existing.ownerShadowEdited = false;
        existing.ownerShadowName = null;
        existing.ownerShadowNote = null;
        existing.ownerShadowStoreUrl = null;
        existing.ownerShadowRemoved = false;
        existing.updatedAt = new Date().toISOString();
        emitSync({ scope: 'wishlist', memberId: viewerId });
      }
      return toGiftItem(existing, true, 0, MAX_PICKS_PER_RECIPIENT);
    },

    async removeGift(giftId: string): Promise<void> {
      const idx = gifts.findIndex((g) => g.id === giftId);
      const existing = idx === -1 ? undefined : gifts[idx];
      if (!existing || existing.ownerMemberId !== viewerId || existing.ownerShadowRemoved) {
        throw new AppError('NOT_FOUND', 'Gift was not found.');
      }
      if (picks.some((p) => p.giftId === giftId)) {
        existing.ownerShadowRemoved = true;
        existing.ownerShadowEdited = false;
        existing.ownerShadowName = null;
        existing.ownerShadowNote = null;
        existing.ownerShadowStoreUrl = null;
        existing.updatedAt = new Date().toISOString();
      } else {
        gifts.splice(idx, 1);
        emitSync({ scope: 'wishlist', memberId: viewerId });
      }
    },

    async pickGift(giftId: string): Promise<PickGiftResult> {
      const target = gifts.find((g) => g.id === giftId);
      if (!target) throw new AppError('NOT_FOUND', 'Gift was not found.');
      if (target.ownerMemberId === viewerId) {
        throw new AppError('ACCESS_DENIED', 'You cannot pick a gift from your own wishlist.');
      }
      const existingOnGift = picks.find((p) => p.giftId === giftId);
      if (existingOnGift) {
        if (existingOnGift.giverMemberId === viewerId) {
          return {
            outcome: 'picked',
            idempotent: true,
            pickId: existingOnGift.id,
            giftId,
            recipientMemberId: target.ownerMemberId,
          };
        }
        return {
          outcome: 'already_picked',
          giftId,
          recipientMemberId: target.ownerMemberId,
        };
      }
      if (target.ownerShadowRemoved) {
        throw new AppError('NOT_FOUND', 'Gift was not found.');
      }
      const existingForRecipient = picks
        .filter((p) => p.giverMemberId === viewerId && p.recipientMemberId === target.ownerMemberId)
        .sort((a, b) => a.pickedAt.localeCompare(b.pickedAt) || a.id.localeCompare(b.id));
      if (existingForRecipient.length >= MAX_PICKS_PER_RECIPIENT) {
        const firstPick = existingForRecipient[0]!;
        return {
          outcome: 'recipient_limit',
          giftId,
          recipientMemberId: target.ownerMemberId,
          existingPickId: firstPick.id,
          existingGiftId: firstPick.giftId,
          maxPicksPerRecipient: MAX_PICKS_PER_RECIPIENT,
        };
      }
      const newPick: StoredPick = {
        id: `pick-${nextSeq++}`,
        giftId,
        giverMemberId: viewerId,
        recipientMemberId: target.ownerMemberId,
        pickedAt: new Date().toISOString(),
        boughtAt: null,
      };
      picks.push(newPick);
      emitSync({ scope: 'wishlist', memberId: target.ownerMemberId });
      return {
        outcome: 'picked',
        idempotent: false,
        pickId: newPick.id,
        giftId,
        recipientMemberId: target.ownerMemberId,
      };
    },

    async undoPick(pickId: string): Promise<UndoPickResult> {
      return reconcileUndoPick(pickId, viewerId);
    },
  };

  previewCanonicalGetters.set(wishlist, (memberId) =>
    gifts
      .filter((g) => g.ownerMemberId === memberId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((g) => ({
        id: g.id,
        name: g.name,
        note: g.note,
        storeUrl: g.storeUrl,
        ownerShadowEdited: g.ownerShadowEdited,
        ownerShadowRemoved: g.ownerShadowRemoved,
        isPicked: picks.some((p) => p.giftId === g.id),
      }))
  );
  previewPickUndos.set(wishlist, async (pickId) => reconcileUndoPick(pickId));

  const members: MemberManagementGateway = {
    async listMembers(): Promise<readonly FamilyMemberAccount[]> {
      return [...membersList]
        .sort(
          (a, b) =>
            Number(b.isOrganizer) - Number(a.isOrganizer) ||
            a.displayName.localeCompare(b.displayName)
        )
        .map((m) => ({
          memberId: m.id,
          displayName: m.displayName,
          username: m.username,
          isOrganizer: m.isOrganizer,
        }));
    },

    async createMember(input: NormalizedNewMemberInput): Promise<FamilyMemberAccount> {
      const normalized = normalizeUsername(input.username);
      if (membersList.some((m) => m.username.toLowerCase() === normalized)) {
        throw new AppError(
          'USERNAME_TAKEN',
          'That username is already in use. Choose a different one.'
        );
      }
      const created = {
        id: `member-${nextSeq++}`,
        displayName: input.displayName.trim(),
        username: normalized,
        isOrganizer: false,
      };
      membersList.push(created);
      emitSync({ scope: 'family', memberId: created.id });
      return {
        memberId: created.id,
        displayName: created.displayName,
        username: created.username,
        isOrganizer: created.isOrganizer,
      };
    },

    async resetPassword(memberId: string, _password: string): Promise<void> {
      const existing = membersList.find((m) => m.id === memberId);
      if (!existing) {
        throw new AppError('NOT_FOUND', 'Family member was not found.');
      }
    },
  };

  let previewRouteHint: string | null = null;
  if (previewMode === 'my-wishlist') previewRouteHint = '/my-wishlist';
  else if (previewMode === 'add-gift') previewRouteHint = '/my-wishlist/new';
  else if (previewMode === 'relative') previewRouteHint = '/family/member-mom';
  else if (previewMode === 'picks') previewRouteHint = '/picks';
  else if (previewMode === 'manage-family') previewRouteHint = '/family/manage';
  else if (previewMode === 'family') previewRouteHint = '/family';

  return {
    auth,
    wishlist,
    members,
    realtime,
    lifecycle: new BrowserLifecycleAdapter(),
    externalLinks: new BrowserExternalLinkAdapter(),
    isPreviewMode: true,
    previewRouteHint,
  };
}
