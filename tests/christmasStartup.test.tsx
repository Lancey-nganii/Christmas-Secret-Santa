import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ChristmasStartupOverlay,
  STARTUP_ANIMATION_STORAGE_KEY,
} from '../src/features/shell/ChristmasStartupOverlay';

describe('ChristmasStartupOverlay', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('plays once per session on startup and finishes automatically', () => {
    const onComplete = vi.fn();
    const { unmount } = render(
      <ChristmasStartupOverlay enabled durationMs={1000} exitDurationMs={300} onComplete={onComplete} />
    );

    expect(screen.getByText('Family Christmas Wishlist')).toBeInTheDocument();
    expect(screen.getByText(/unwrapping your family’s wishes/i)).toBeInTheDocument();
    expect(window.sessionStorage.getItem(STARTUP_ANIMATION_STORAGE_KEY)).toBe('1');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onComplete).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Family Christmas Wishlist')).not.toBeInTheDocument();

    unmount();

    // Re-mounting within the same session skips replaying the splash automatically
    render(<ChristmasStartupOverlay enabled />);
    expect(screen.queryByText('Family Christmas Wishlist')).not.toBeInTheDocument();
  });

  it('lets users tap or press Escape to skip immediately', () => {
    const onComplete = vi.fn();
    render(
      <ChristmasStartupOverlay enabled forceShow durationMs={2000} exitDurationMs={250} onComplete={onComplete} />
    );

    fireEvent.click(screen.getByRole('button', { name: /skip startup animation/i }));
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);

    const onEscapeComplete = vi.fn();
    render(
      <ChristmasStartupOverlay
        enabled
        forceShow
        durationMs={2000}
        exitDurationMs={250}
        onComplete={onEscapeComplete}
      />
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onEscapeComplete).toHaveBeenCalledTimes(1);
  });
});
