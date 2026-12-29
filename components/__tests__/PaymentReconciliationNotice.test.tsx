import { act, fireEvent, render, screen } from '@testing-library/react';
jest.mock('next-intl', () => require('@/test-support/blogIntl').realIntl(() => 'en'));
import PaymentReconciliationNotice, { CONFIRMATION_LOOKS_MS } from '@/components/PaymentReconciliationNotice';
describe('received payment awaiting booking confirmation', () => {
  it('shows truthful processing and a confirmation retry, not another payment action', () => {
    const retry = jest.fn();
    render(<PaymentReconciliationNotice checking={false} onRetry={retry} />);
    expect(screen.getByRole('status')).toHaveTextContent('Booking confirmation is still being checked. Do not pay again.');
    fireEvent.click(screen.getByRole('button', { name: 'Check confirmation again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Booking confirmed!')).not.toBeInTheDocument();
  });
  it('disables repeat requests while the same paid checkout is being checked, then permits retry after failure', () => {
    const retry = jest.fn();
    const view = render(<PaymentReconciliationNotice checking onRetry={retry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Checking confirmation...' }));
    expect(retry).not.toHaveBeenCalled();
    view.rerender(<PaymentReconciliationNotice checking={false} onRetry={retry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Check confirmation again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
  it('looks again by itself until the booking is there: a guest who paid is not left to find the button', () => {
    jest.useFakeTimers();
    const retry = jest.fn();
    const shown = jest.fn();
    Element.prototype.scrollIntoView = shown;
    const view = render(<PaymentReconciliationNotice checking={false} onRetry={retry} />);
    expect(shown).toHaveBeenCalledTimes(1); // on a phone the notice was above the visible part
    act(() => { jest.advanceTimersByTime(CONFIRMATION_LOOKS_MS[0]); });
    expect(retry.mock.calls).toEqual([[true]]);
    // Nothing more is asked while that look is under way.
    view.rerender(<PaymentReconciliationNotice checking onRetry={retry} />);
    act(() => { jest.advanceTimersByTime(60_000); });
    expect(retry).toHaveBeenCalledTimes(1);
    for (const pause of CONFIRMATION_LOOKS_MS.slice(1)) {
      view.rerender(<PaymentReconciliationNotice checking={false} onRetry={retry} />);
      act(() => { jest.advanceTimersByTime(pause); });
      view.rerender(<PaymentReconciliationNotice checking onRetry={retry} />);
    }
    expect(retry).toHaveBeenCalledTimes(CONFIRMATION_LOOKS_MS.length);
    // Then it stops; the button still works, and a look by hand is not a quiet one.
    view.rerender(<PaymentReconciliationNotice checking={false} onRetry={retry} />);
    act(() => { jest.advanceTimersByTime(600_000); });
    expect(retry).toHaveBeenCalledTimes(CONFIRMATION_LOOKS_MS.length);
    fireEvent.click(screen.getByRole('button'));
    expect(retry).toHaveBeenLastCalledWith(false);
    view.unmount();
    jest.useRealTimers();
  });
});
