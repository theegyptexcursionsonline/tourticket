import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CancelBookingDialog from '@/components/admin/CancelBookingDialog';

const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const amounts = (company: unknown, customer: unknown = { amount: 54, percentage: 50, method: 'card' }) =>
  answer({ success: true, inProgress: false, company, customer });
const full = { paid: 108, alreadyRefunded: 0, amount: 108, method: 'card' };
let fetchMock: jest.Mock;
const onCancelled = jest.fn();
const onClose = jest.fn();

async function open(...answers: unknown[]) {
  fetchMock = jest.fn();
  answers.forEach((value) => fetchMock.mockResolvedValueOnce(value));
  global.fetch = fetchMock as never;
  render(<CancelBookingDialog bookingId="b1" currencySymbol="$" headers={{}} onClose={onClose} onCancelled={onCancelled} />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await act(async () => undefined);
}
const sentBody = () => JSON.parse(fetchMock.mock.calls.find(([, init]) => init.method === 'POST')![1].body);

beforeEach(() => jest.clearAllMocks());

it('chooses nothing for staff, shows both amounts, and sends the amount shown once', async () => {
  await open(amounts(full), answer({ success: true, refundStatus: 'succeeded' }));
  expect(screen.getByText('$108.00')).toBeInTheDocument();
  expect(screen.getByText('$54.00')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: /We or the operator/ })).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Cancel booking' })).toBeDisabled();

  fireEvent.click(screen.getByRole('radio', { name: /We or the operator/ }));
  expect(screen.getByRole('button', { name: 'Cancel and refund $108.00' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: ' Boat out of service ' } });
  const confirm = screen.getByRole('button', { name: 'Cancel and refund $108.00' });
  await act(async () => { fireEvent.click(confirm); fireEvent.click(confirm); });
  expect(fetchMock.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1);
  expect(sentBody()).toEqual({ cancelledBy: 'company', reason: 'Boat out of service', expectedAmount: 108 });
  expect(onCancelled).toHaveBeenCalledTimes(1);
});

it('shows what already went back, cash to return by hand, and nothing to refund', async () => {
  await open(amounts({ paid: 108, alreadyRefunded: 20, amount: 88, method: 'manual' }, { amount: 0, percentage: 0, method: 'none' }));
  expect(screen.getByText('Paid $108.00, already returned $20.00.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: /We or the operator/ }));
  expect(screen.getByRole('button', { name: 'Cancel, $88.00 to return' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: /The customer asked/ }));
  expect(screen.getByRole('button', { name: 'Cancel without a refund' })).toBeInTheDocument();
});

it('blocks a choice whose amount could not be worked out', async () => {
  await open(amounts({ error: 'The payment provider could not be reached.' }));
  expect(screen.getByText('The payment provider could not be reached.')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: /We or the operator/ })).toBeDisabled();
});

it('offers another try when the amounts did not load', async () => {
  await open(answer({ error: 'Down for a moment' }, 500), amounts(full));
  expect(screen.getByRole('alert')).toHaveTextContent('Down for a moment');
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
  expect(screen.getByText('$108.00')).toBeInTheDocument();
});

it('shows the new amount when it changed before the confirmation', async () => {
  await open(amounts(full), answer({ code: 'REFUND_AMOUNT_CHANGED', error: 'The amount has changed.' }, 409), amounts({ ...full, alreadyRefunded: 8, amount: 100 }));
  fireEvent.click(screen.getByRole('radio', { name: /We or the operator/ }));
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Weather' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel and refund $108.00' })); });
  expect(screen.getByRole('alert')).toHaveTextContent('The amount has changed.');
  expect(screen.getByRole('button', { name: 'Cancel and refund $100.00' })).toBeEnabled();
  expect(onCancelled).not.toHaveBeenCalled();
});
