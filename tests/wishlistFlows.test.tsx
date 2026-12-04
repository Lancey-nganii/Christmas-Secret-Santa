import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { AppError } from '../src/domain/errors';
import {
  createPreviewServices,
  emitPreviewRealtimeEvent,
  getPreviewCanonicalGifts,
  undoPreviewPickAsOtherMember,
} from '../src/infrastructure/devPreview/previewServices';

describe('Family Christmas Wishlist UI flows', () => {
  it('supports username + password sign-in, visibility toggle, and plain-language errors', async () => {
    const user = userEvent.setup();
    const services = createPreviewServices('signin');
    render(<App services={services} />);

    const usernameInput = await screen.findByLabelText(/^username$/i);
    const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;

    expect(passwordInput.type).toBe('password');
    await user.click(screen.getByRole('button', { name: /show password/i }));
    expect(passwordInput.type).toBe('text');
    await user.click(screen.getByRole('button', { name: /hide password/i }));
    expect(passwordInput.type).toBe('password');

    await user.type(usernameInput, 'Ana');
    await user.type(passwordInput, 'wrongpass');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/did not match/i);

    await user.clear(passwordInput);
    await user.type(passwordInput, '12345678');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('heading', { name: /the rivera family/i })).toBeInTheDocument();
  });

  it('lets the family organizer add a new relative and reset passwords in Manage family', async () => {
    const user = userEvent.setup();
    const services = createPreviewServices('family');
    render(<App services={services} />);

    await user.click(await screen.findByRole('button', { name: /manage family/i }));
    expect(await screen.findByRole('heading', { name: /manage family/i })).toBeInTheDocument();

    const nameInput = screen.getByLabelText(/display name/i);
    const usernameInput = screen.getByLabelText(/^username$/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/initial password/i);

    await user.type(nameInput, 'Tito Ben');
    expect(usernameInput.value).toBe('tito.ben');

    await user.type(passwordInput, '12345678');
    await user.click(screen.getByRole('button', { name: /add family member/i }));

    expect(
      await screen.findByText(/added tito ben \(username: tito\.ben\)/i)
    ).toBeInTheDocument();

    const resetBtn = await screen.findByRole('button', {
      name: /reset password for tito ben/i,
    });
    await user.click(resetBtn);

    await user.type(screen.getByLabelText(/new password for tito ben/i), '87654321');
    await user.click(screen.getByRole('button', { name: /save password/i }));

    expect(
      await screen.findByText(/updated the password for tito ben/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /back to family/i }));
    expect(await screen.findByText('Tito Ben')).toBeInTheDocument();
  });

  it('shows Family list with Wishlist coming soon, and enforces up-to-3 picks per relative + Undo', async () => {
    const user = userEvent.setup();
    const services = createPreviewServices('family');
    render(<App services={services} />);

    expect(await screen.findByText('Cousin Sofia')).toBeInTheDocument();
    expect(screen.getByText('Wishlist coming soon')).toBeInTheDocument();

    // Open Mom's wishlist (Mom has 1 already_picked by Marco + 4 available)
    await user.click(screen.getByRole('button', { name: /mom/i }));

    expect(await screen.findByRole('heading', { name: /mom’s wishlist/i })).toBeInTheDocument();
    expect(screen.getByText(/you can pick up to 3 gifts for mom/i)).toBeInTheDocument();
    expect(screen.getByText('Already picked')).toBeInTheDocument();

    expect(screen.getAllByRole('button', { name: /i’ll buy this/i })).toHaveLength(4);

    // Pick 1 of 3
    await user.click(screen.getAllByRole('button', { name: /i’ll buy this/i })[0]!);
    expect(
      await screen.findByText(/you’ve picked 1 of 3 gifts for mom\. you can pick 2 more gifts\./i)
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /i’ll buy this/i })).toHaveLength(3);

    // Pick 2 of 3
    await user.click(screen.getAllByRole('button', { name: /i’ll buy this/i })[0]!);
    expect(
      await screen.findByText(/you’ve picked 2 of 3 gifts for mom\. you can pick 1 more gift\./i)
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /i’ll buy this/i })).toHaveLength(2);

    // Pick 3 of 3 -> blocks 4th pick
    await user.click(screen.getAllByRole('button', { name: /i’ll buy this/i })[0]!);
    expect(
      await screen.findByText(/you already picked 3 gifts for mom/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText('You picked this')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /i’ll buy this/i })).not.toBeInTheDocument();

    // Family list badge reflects 3 picks; Gifts Picked includes all 3 Mom gifts + Dad's gift
    await user.click(screen.getByRole('button', { name: /back to family/i }));
    expect(await screen.findByText('You picked 3 gifts')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /gifts picked/i }));
    expect(await screen.findByText('Ceramic herb planter trio')).toBeInTheDocument();
    expect(screen.getByText('Handcrafted wooden recipe box')).toBeInTheDocument();
    expect(screen.getByText('Brass indoor watering can')).toBeInTheDocument();
    expect(screen.getByText('Stainless travel thermos')).toBeInTheDocument();

    // Return to Mom's list and Undo 1 pick -> restores picking on remaining available gift + undone item
    await user.click(screen.getByRole('button', { name: /^family$/i }));
    await user.click(await screen.findByRole('button', { name: /mom/i }));
    await user.click((await screen.findAllByRole('button', { name: /^undo$/i }))[0]!);

    await waitFor(() => {
      expect(screen.getAllByText('You picked this')).toHaveLength(2);
      expect(screen.getAllByRole('button', { name: /i’ll buy this/i })).toHaveLength(2);
    });
  });

  it('hides pick status on My Wishlist (bluff edit) while keeping canonical family item until Undo', async () => {
    const user = userEvent.setup();
    const services = createPreviewServices('my-wishlist');
    render(<App services={services} />);

    expect(await screen.findByRole('heading', { name: /my wishlist/i })).toBeInTheDocument();
    expect(await screen.findByText('Merino wool crewneck sweater')).toBeInTheDocument();

    // Ana's first gift is picked by Mom, yet owner view must never show Already picked or locks
    expect(screen.queryByText('Already picked')).not.toBeInTheDocument();
    expect(screen.queryByText(/locked/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^edit$/i })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: /^remove$/i })).toHaveLength(3);

    // Bluff-edit the already-picked first gift ("Merino wool crewneck sweater")
    await user.click(screen.getAllByRole('button', { name: /^edit$/i })[0]!);
    const editInput = await screen.findByLabelText(/gift name/i);
    await user.clear(editInput);
    await user.type(editInput, 'Cashmere crewneck sweater');
    await user.click(screen.getByRole('button', { name: /save gift/i }));

    expect(await screen.findByText('Cashmere crewneck sweater')).toBeInTheDocument();
    expect(screen.queryByText('Merino wool crewneck sweater')).not.toBeInTheDocument();

    // Canonical record for relatives still shows original item and pick intact
    const beforeUndo = getPreviewCanonicalGifts(services.wishlist, 'member-ana');
    expect(beforeUndo[0]).toMatchObject({
      id: 'gift-ana-1',
      name: 'Merino wool crewneck sweater',
      isPicked: true,
      ownerShadowEdited: true,
      ownerShadowRemoved: false,
    });

    // If the giver later undoes that pick, owner's latest shadow edit promotes to canonical
    await undoPreviewPickAsOtherMember(services.wishlist, 'pick-ana-ana-1');
    const afterUndo = getPreviewCanonicalGifts(services.wishlist, 'member-ana');
    expect(afterUndo[0]).toMatchObject({
      id: 'gift-ana-1',
      name: 'Cashmere crewneck sweater',
      isPicked: false,
      ownerShadowEdited: false,
    });

    // Owner can also add, edit, and remove unpicked gifts normally
    await user.click(screen.getByRole('button', { name: /add a gift/i }));
    await user.type(await screen.findByLabelText(/gift name/i), 'Warm Alpaca Socks');
    await user.type(screen.getByLabelText(/^note/i), 'Size Medium');
    await user.type(screen.getByLabelText(/store link/i), 'https://example.com/socks');
    await user.click(screen.getByRole('button', { name: /save gift/i }));

    expect(await screen.findByText('Warm Alpaca Socks')).toBeInTheDocument();

    const editButtons = screen.getAllByRole('button', { name: /^edit$/i });
    await user.click(editButtons[editButtons.length - 1]!);
    const giftNameInput = await screen.findByLabelText(/gift name/i);
    await user.clear(giftNameInput);
    await user.type(giftNameInput, 'Merino Hiking Socks');
    await user.click(screen.getByRole('button', { name: /save gift/i }));

    expect(await screen.findByText('Merino Hiking Socks')).toBeInTheDocument();

    const removeButtons = screen.getAllByRole('button', { name: /^remove$/i });
    await user.click(removeButtons[removeButtons.length - 1]!);
    await user.click(screen.getByRole('button', { name: /confirm remove/i }));

    await waitFor(() => {
      expect(screen.queryByText('Merino Hiking Socks')).not.toBeInTheDocument();
    });
  });

  it('keeps a bluff-removed picked gift visible to relatives until the giver Undoes', async () => {
    const user = userEvent.setup();
    const services = createPreviewServices('my-wishlist');
    render(<App services={services} />);

    expect(await screen.findByText('Merino wool crewneck sweater')).toBeInTheDocument();

    // Ana removes the picked gift; her view drops it right away
    await user.click(screen.getAllByRole('button', { name: /^remove$/i })[0]!);
    await user.click(screen.getByRole('button', { name: /confirm remove/i }));

    await waitFor(() => {
      expect(screen.queryByText('Merino wool crewneck sweater')).not.toBeInTheDocument();
    });

    // Family canonical list preserves the picked gift with ownerShadowRemoved flag
    const canonicalBeforeUndo = getPreviewCanonicalGifts(services.wishlist, 'member-ana');
    expect(canonicalBeforeUndo.find((g) => g.id === 'gift-ana-1')).toMatchObject({
      name: 'Merino wool crewneck sweater',
      isPicked: true,
      ownerShadowRemoved: true,
    });

    // Ana's own giftCount reflects what she sees (2 items)
    const familyOverview = await services.wishlist.getFamily();
    expect(familyOverview.viewer.giftCount).toBe(2);

    // Giver undoing later finishes deleting the bluff-removed item
    await undoPreviewPickAsOtherMember(services.wishlist, 'pick-ana-ana-1');
    const canonicalAfterUndo = getPreviewCanonicalGifts(services.wishlist, 'member-ana');
    expect(canonicalAfterUndo.some((g) => g.id === 'gift-ana-1')).toBe(false);
    expect(canonicalAfterUndo).toHaveLength(2);
  });

  it('shows conflict feedback and refreshes when another relative picks a gift first', async () => {
    const user = userEvent.setup();
    const base = createPreviewServices('family');
    const raceServices = {
      ...base,
      wishlist: {
        ...base.wishlist,
        async pickGift(giftId: string) {
          // Simulate another relative winning the race right before Ana taps
          return {
            outcome: 'already_picked' as const,
            giftId,
            recipientMemberId: 'member-mom',
          };
        },
      },
    };

    render(<App services={raceServices} />);
    await user.click(await screen.findByRole('button', { name: /mom/i }));
    const pickButtons = await screen.findAllByRole('button', { name: /i’ll buy this/i });
    await user.click(pickButtons[0]!);

    expect(await screen.findByRole('alert')).toHaveTextContent(/just picked by another relative/i);
  });

  it('denies access cleanly when signed-in account is missing from family roster', async () => {
    const base = createPreviewServices('family');
    const deniedServices = {
      ...base,
      wishlist: {
        ...base.wishlist,
        async getFamily() {
          throw new AppError(
            'ACCESS_DENIED',
            'This account is not listed on the family roster yet.'
          );
        },
      },
    };

    render(<App services={deniedServices} />);

    expect(
      await screen.findByRole('heading', { name: /account not found on family roster/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /sign out and try another username/i })
    ).toBeInTheDocument();
  });

  it('tracks Mark as bought / Bought status, left-to-buy counts, filters, View list, and Undo in Gifts Picked', async () => {
    const user = userEvent.setup();
    const services = createPreviewServices('family');
    render(<App services={services} />);

    // Pick a second gift (for Mom) so Gifts Picked has multiple items to filter
    await user.click(await screen.findByRole('button', { name: /mom/i }));
    await user.click((await screen.findAllByRole('button', { name: /i’ll buy this/i }))[0]!);
    await user.click(screen.getByRole('button', { name: /gifts picked/i }));

    expect(await screen.findByRole('heading', { name: /^gifts picked$/i })).toBeInTheDocument();
    expect(await screen.findByText('Stainless travel thermos')).toBeInTheDocument();
    expect(screen.getByText('Ceramic herb planter trio')).toBeInTheDocument();
    expect(screen.getByText('2 gifts left to buy')).toBeInTheDocument();
    expect(screen.getByText('0 of 2 bought')).toBeInTheDocument();

    // Mark Dad's gift as bought
    await user.click(
      screen.getByRole('button', { name: /mark stainless travel thermos for dad as bought/i })
    );
    expect(await screen.findByText('1 gift left to buy')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 bought')).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: /mark stainless travel thermos for dad as not bought yet/i,
      })
    ).toHaveAttribute('aria-pressed', 'true');

    // Filter To buy vs Bought
    await user.click(screen.getByRole('button', { name: /to buy \(1\)/i }));
    expect(screen.getByText('Ceramic herb planter trio')).toBeInTheDocument();
    expect(screen.queryByText('Stainless travel thermos')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^bought \(1\)$/i }));
    expect(screen.getByText('Stainless travel thermos')).toBeInTheDocument();
    expect(screen.queryByText('Ceramic herb planter trio')).not.toBeInTheDocument();

    // Toggle Bought back to To buy and check empty-bought filter recovery
    await user.click(
      screen.getByRole('button', {
        name: /mark stainless travel thermos for dad as not bought yet/i,
      })
    );
    expect(await screen.findByText('No gifts marked bought yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /show all picks/i }));
    expect(await screen.findByText('2 gifts left to buy')).toBeInTheDocument();

    // Open relative wishlist directly from Gifts Picked, then Undo one item
    await user.click(screen.getAllByRole('button', { name: /view list/i })[0]!);
    expect(await screen.findByRole('heading', { name: /dad’s wishlist/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /gifts picked/i }));
    await user.click(
      await screen.findByRole('button', { name: /undo pick for dad: stainless travel thermos/i })
    );

    await waitFor(() => {
      expect(screen.queryByText('Stainless travel thermos')).not.toBeInTheDocument();
    });
    expect(screen.getByText('1 gift left to buy')).toBeInTheDocument();
  });

  it('refreshes the active wishlist immediately when a realtime broadcast arrives', async () => {
    const user = userEvent.setup();
    const base = createPreviewServices('family');
    let remotePicked = false;

    const realtimeServices = {
      ...base,
      wishlist: {
        ...base.wishlist,
        async getWishlist(memberId: string) {
          const view = await base.wishlist.getWishlist(memberId);
          if (memberId === 'member-mom' && remotePicked) {
            return {
              ...view,
              gifts: view.gifts.map((g) =>
                g.id === 'gift-mom-2'
                  ? { ...g, status: 'already_picked' as const, canPick: false }
                  : g
              ),
            };
          }
          return view;
        },
      },
    };

    render(<App services={realtimeServices} />);
    await user.click(await screen.findByRole('button', { name: /mom/i }));
    expect(await screen.findByRole('heading', { name: /mom’s wishlist/i })).toBeInTheDocument();
    expect(screen.getAllByText('Already picked')).toHaveLength(1);

    // Another relative picks a gift on Mom's list and Realtime triggers an invalidation event
    remotePicked = true;
    emitPreviewRealtimeEvent(realtimeServices.realtime, {
      scope: 'wishlist',
      memberId: 'member-mom',
    });

    await waitFor(() => {
      expect(screen.getAllByText('Already picked')).toHaveLength(2);
    });
  });

  it('shows a readable fallback card instead of a blank screen on startup errors', async () => {
    const base = createPreviewServices('family');
    const brokenServices = {
      ...base,
      auth: {
        ...base.auth,
        onAuthChange() {
          throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY environment variables.');
        },
      },
    };

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(<App services={brokenServices} />);
      expect(
        await screen.findByRole('heading', { name: /unable to start family christmas wishlist/i })
      ).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(/VITE_SUPABASE_URL/i);
    } finally {
      consoleSpy.mockRestore();
    }
  });
});
