import { Check, ExternalLink, RefreshCw, ShoppingBag, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useServices } from '../../application/ServiceContext';
import { AppError, isNetworkError } from '../../domain/errors';
import type { PickedGiftSummary } from '../../domain/models';
import { Button } from '../../ui/components/Button';
import { NoticeBanner } from '../../ui/components/NoticeBanner';
import { SkeletonList } from '../../ui/components/SkeletonList';
import { StatusBadge } from '../../ui/components/StatusBadge';

type PickFilter = 'all' | 'to_buy' | 'bought';

interface GiftsPickedScreenProps {
  picks: readonly PickedGiftSummary[] | null;
  isLoading: boolean;
  isRefreshing: boolean;
  error: AppError | null;
  isStaleOffline: boolean;
  onRefresh: () => Promise<void>;
  onBrowseFamily: () => void;
  onOpenRelative: (memberId: string) => void;
  onPickBoughtChanged?: (pickId: string, boughtAt: string | null) => void;
  onPickUndone: (pick: PickedGiftSummary) => void;
}

export function GiftsPickedScreen({
  picks,
  isLoading,
  isRefreshing,
  error,
  isStaleOffline,
  onRefresh,
  onBrowseFamily,
  onOpenRelative,
  onPickBoughtChanged,
  onPickUndone,
}: GiftsPickedScreenProps) {
  const { wishlist: wishlistGateway, externalLinks } = useServices();
  const [busyPickId, setBusyPickId] = useState<string | null>(null);
  const [togglingPickId, setTogglingPickId] = useState<string | null>(null);
  const [filter, setFilter] = useState<PickFilter>('all');
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  async function handleToggleBought(pick: PickedGiftSummary) {
    const nextBought = !Boolean(pick.boughtAt);
    setTogglingPickId(pick.pickId);
    setFeedback(null);
    try {
      const result = await wishlistGateway.setPickBought(pick.pickId, nextBought);
      onPickBoughtChanged?.(result.pickId, result.boughtAt);
      setFeedback({
        tone: nextBought ? 'success' : 'info',
        message: nextBought
          ? `Marked "${pick.giftName}" for ${pick.recipientDisplayName} as bought.`
          : `Moved "${pick.giftName}" for ${pick.recipientDisplayName} back to buy.`,
      });
      void onRefresh();
    } catch (err) {
      if (isNetworkError(err)) {
        setFeedback({
          tone: 'error',
          message:
            'Your connection dropped before saving that shopping status. Refresh once online to check your list.',
        });
      } else {
        setFeedback({
          tone: 'error',
          message:
            err instanceof AppError
              ? err.message
              : 'Could not update bought status right now. Refresh and try again.',
        });
      }
      await onRefresh();
    } finally {
      setTogglingPickId(null);
    }
  }

  async function handleUndo(pick: PickedGiftSummary) {
    setBusyPickId(pick.pickId);
    setFeedback(null);
    try {
      const result = await wishlistGateway.undoPick(pick.pickId);
      onPickUndone(pick);
      if (result.outcome === 'undone') {
        setFeedback({
          tone: 'info',
          message: `Released "${pick.giftName}" for ${pick.recipientDisplayName}.`,
        });
      } else {
        setFeedback({
          tone: 'info',
          message: 'That pick was already released. Showing your latest shopping list.',
        });
      }
      void onRefresh();
    } catch (err) {
      if (isNetworkError(err)) {
        setFeedback({
          tone: 'error',
          message:
            'Your connection dropped before Undo was confirmed. Refresh once online to check your picks.',
        });
      } else {
        setFeedback({
          tone: 'error',
          message:
            err instanceof AppError
              ? err.message
              : 'Could not undo that pick right now. Refresh and try again.',
        });
      }
      await onRefresh();
    } finally {
      setBusyPickId(null);
    }
  }

  const totalCount = picks?.length ?? 0;
  const boughtCount = picks?.filter((p) => Boolean(p.boughtAt)).length ?? 0;
  const remainingCount = totalCount - boughtCount;
  const visiblePicks =
    picks?.filter((pick) => {
      if (filter === 'to_buy') return !pick.boughtAt;
      if (filter === 'bought') return Boolean(pick.boughtAt);
      return true;
    }) ?? [];
  let assignedPrimaryCta = false;

  return (
    <section className="section-stack" aria-labelledby="gifts-picked-heading">
      <div className="section-intro">
        <div className="section-header-row">
          <h2 id="gifts-picked-heading" className="section-heading">
            Gifts Picked
          </h2>

          <Button
            variant="secondary"
            compact
            onClick={() => void onRefresh()}
            disabled={isLoading || isRefreshing}
            aria-label="Refresh picked gifts"
          >
            <RefreshCw size={16} strokeWidth={2} aria-hidden="true" />
            <span>{isRefreshing ? 'Refreshing…' : 'Refresh'}</span>
          </Button>
        </div>
        <p className="section-lead">
          Every gift you&rsquo;ve secretly claimed across your family. Mark items as bought as you
          shop so you always know what is left to get.
        </p>
      </div>

      {feedback ? <NoticeBanner tone={feedback.tone} message={feedback.message} /> : null}

      {isStaleOffline ? (
        <NoticeBanner
          tone="error"
          message="Showing your last loaded picks while offline. Reconnect before updating or undoing a pick."
        />
      ) : null}

      {error && !picks ? (
        <NoticeBanner
          tone="error"
          message={error.message}
          action={
            <Button variant="secondary" compact onClick={() => void onRefresh()}>
              Try again
            </Button>
          }
        />
      ) : null}

      {isLoading && !picks ? <SkeletonList rows={3} label="Loading gifts you picked" /> : null}

      {picks && picks.length === 0 ? (
        <div className="empty-state-card">
          <p className="empty-state-title">No gifts picked yet</p>
          <p className="empty-state-copy">
            Browse your family&rsquo;s wishlists and tap I&rsquo;ll buy this on a gift to keep
            track of what you&rsquo;re buying here.
          </p>
          <Button onClick={onBrowseFamily} data-primary-action>
            Browse Family
          </Button>
        </div>
      ) : null}

      {picks && picks.length > 0 ? (
        <>
          <div className="shopping-progress-card">
            <div className="shopping-progress-top">
              <p className="shopping-progress-count tabular-count">
                {remainingCount === 0
                  ? `All ${totalCount} ${totalCount === 1 ? 'gift' : 'gifts'} bought`
                  : `${remainingCount} ${remainingCount === 1 ? 'gift' : 'gifts'} left to buy`}
              </p>
              <p className="shopping-progress-sub tabular-count">
                {boughtCount} of {totalCount} bought
              </p>
            </div>

            <div className="shopping-filter-bar" role="group" aria-label="Filter picked gifts">
              <button
                type="button"
                className="shopping-filter-pill"
                aria-pressed={filter === 'all'}
                onClick={() => setFilter('all')}
              >
                All ({totalCount})
              </button>
              <button
                type="button"
                className="shopping-filter-pill"
                aria-pressed={filter === 'to_buy'}
                onClick={() => setFilter('to_buy')}
              >
                To buy ({remainingCount})
              </button>
              <button
                type="button"
                className="shopping-filter-pill"
                aria-pressed={filter === 'bought'}
                onClick={() => setFilter('bought')}
              >
                Bought ({boughtCount})
              </button>
            </div>
          </div>

          {visiblePicks.length === 0 ? (
            <div className="empty-state-card">
              <p className="empty-state-title">
                {filter === 'to_buy'
                  ? 'Everything on your list is bought'
                  : 'No gifts marked bought yet'}
              </p>
              <p className="empty-state-copy">
                {filter === 'to_buy'
                  ? 'All the gifts you picked are marked as bought. Check All or Bought anytime to review or adjust them.'
                  : 'Tap Mark as bought on a gift after you purchase it to track what you still need to get.'}
              </p>
              <Button variant="secondary" compact onClick={() => setFilter('all')}>
                Show all picks
              </Button>
            </div>
          ) : (
            <ul className="card-list">
              {visiblePicks.map((pick) => {
                const isBought = Boolean(pick.boughtAt);
                const isBusy = busyPickId === pick.pickId;
                const isToggling = togglingPickId === pick.pickId;
                const anyBusy = busyPickId !== null || togglingPickId !== null;
                const shouldMarkPrimary = !isBought && !assignedPrimaryCta;
                if (shouldMarkPrimary) assignedPrimaryCta = true;

                return (
                  <li
                    key={pick.pickId}
                    className={`gift-card ${isBought ? 'gift-card--bought' : ''}`.trim()}
                  >
                    <div className="picked-card-badges">
                      <StatusBadge tone="peach">For {pick.recipientDisplayName}</StatusBadge>
                      {isBought ? (
                        <StatusBadge
                          tone="pine"
                          icon={<Check size={14} strokeWidth={2} aria-hidden="true" />}
                        >
                          Bought
                        </StatusBadge>
                      ) : (
                        <StatusBadge
                          tone="neutral"
                          icon={<ShoppingBag size={14} strokeWidth={2} aria-hidden="true" />}
                        >
                          To buy
                        </StatusBadge>
                      )}
                    </div>

                    <h3
                      className={`gift-title ${isBought ? 'gift-title--bought' : ''}`.trim()}
                    >
                      {pick.giftName}
                    </h3>

                    {pick.giftNote ? <p className="gift-note">{pick.giftNote}</p> : null}

                    {pick.storeUrl ? (
                      <button
                        type="button"
                        className="gift-store-link"
                        onClick={() => externalLinks.openUrl(pick.storeUrl!)}
                      >
                        <ExternalLink size={15} strokeWidth={2} aria-hidden="true" />
                        <span>Open store link</span>
                      </button>
                    ) : null}

                    <div className="gift-actions-row">
                      <div className="gift-button-group">
                        <Button
                          variant={isBought ? 'secondary' : 'primary'}
                          compact
                          onClick={() => void handleToggleBought(pick)}
                          disabled={anyBusy}
                          aria-pressed={isBought}
                          aria-label={
                            isBought
                              ? `Mark ${pick.giftName} for ${pick.recipientDisplayName} as not bought yet`
                              : `Mark ${pick.giftName} for ${pick.recipientDisplayName} as bought`
                          }
                          data-primary-action={shouldMarkPrimary ? true : undefined}
                        >
                          {isBought ? (
                            <Check size={16} strokeWidth={2} aria-hidden="true" />
                          ) : (
                            <ShoppingBag size={16} strokeWidth={2} aria-hidden="true" />
                          )}
                          <span>
                            {isToggling ? 'Saving…' : isBought ? 'Bought' : 'Mark as bought'}
                          </span>
                        </Button>
                        <Button
                          variant="secondary"
                          compact
                          onClick={() => onOpenRelative(pick.recipientMemberId)}
                          disabled={anyBusy}
                        >
                          <span>View list</span>
                        </Button>
                        <Button
                          variant="secondary"
                          compact
                          onClick={() => void handleUndo(pick)}
                          disabled={anyBusy}
                          aria-label={`Undo pick for ${pick.recipientDisplayName}: ${pick.giftName}`}
                        >
                          <Undo2 size={16} strokeWidth={2} aria-hidden="true" />
                          <span>{isBusy ? 'Undoing…' : 'Undo'}</span>
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : null}
    </section>
  );
}
