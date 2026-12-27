import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ConfirmAddressDialog from '@/components/admin/ConfirmAddressDialog';

const realFetch = global.fetch;
afterEach(() => { global.fetch = realFetch; });
type Answer = { status?: number; body: object };
const answers = (...list: Answer[]) => {
  const calls = jest.fn(async (..._args: unknown[]) => {
    const { status = 200, body } = list.shift()!;
    return { ok: status < 400, status, json: async () => body };
  });
  global.fetch = calls as unknown as typeof fetch;
  return calls;
};
const show = () => {
  const [onClose, onConfirmed] = [jest.fn(), jest.fn()];
  render(<ConfirmAddressDialog userId="u1" name="Ann Lee" email="ann@example.test" headers={{}} onClose={onClose} onConfirmed={onConfirmed} />);
  return { onClose, onConfirmed };
};
const counted = { body: { success: true, shownNow: 1, willAppear: 3 } };
const button = () => screen.getByRole('button', { name: 'Confirm address' });
const fill = () => {
  fireEvent.change(screen.getByLabelText('Code the guest reads out'), { target: { value: '123 456' } });
  fireEvent.click(screen.getByLabelText(/called back/));
  fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'Mailbox closed' } });
};

it('says how many bookings will appear before anything can be pressed, and chooses nothing itself', async () => {
  answers(counted);
  show();
  expect(await screen.findByText('3 bookings will become visible in this account.')).toBeInTheDocument();
  expect(screen.getByText(/It shows 1 booking now/)).toBeInTheDocument();
  for (const choice of screen.getAllByRole('radio')) expect(choice).not.toBeChecked();
  expect(button()).toBeDisabled();
});

it('needs the code, the check and the reason, then sends once for a double press', async () => {
  const calls = answers(counted, { body: { success: true, message: 'Address confirmed.' } });
  const { onConfirmed } = show();
  await screen.findByText(/3 bookings/);
  fill();
  expect(button()).toBeEnabled();
  fireEvent.click(button());
  fireEvent.click(screen.getByRole('button', { name: /Confirm/ }));
  await waitFor(() => expect(onConfirmed).toHaveBeenCalledWith('Address confirmed.'));
  expect(calls).toHaveBeenCalledTimes(2);
  expect(JSON.parse((calls.mock.calls[1][1] as { body: string }).body)).toEqual({ check: 'called_back', guestCode: '123456', reason: 'Mailbox closed', expectedToAppear: 3 });
});

it('keeps what was typed after a wrong code', async () => {
  answers(counted, { status: 422, body: { success: false, code: 'WRONG_CODE', error: 'This is not the code.' } });
  const { onConfirmed } = show();
  await screen.findByText(/3 bookings/);
  fill();
  fireEvent.click(button());
  expect(await screen.findByRole('alert')).toHaveTextContent('This is not the code.');
  expect(screen.getByLabelText(/^Reason/)).toHaveValue('Mailbox closed');
  expect(onConfirmed).not.toHaveBeenCalled();
});

it('counts again when the number changed', async () => {
  answers(counted, { status: 409, body: { success: false, code: 'COUNT_CHANGED', error: 'The number of bookings has changed.' } }, { body: { success: true, shownNow: 1, willAppear: 4 } });
  show();
  await screen.findByText(/3 bookings/);
  fill();
  fireEvent.click(button());
  expect(await screen.findByText(/4 bookings will/)).toBeInTheDocument();
});

it('cannot confirm while the count is unknown, and offers another try', async () => {
  answers({ status: 500, body: {} }, counted);
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/3 bookings/)).toBeInTheDocument();
});

it('closes with Escape', async () => {
  answers(counted);
  const { onClose } = show();
  await screen.findByText(/3 bookings/);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).toHaveBeenCalled();
});
