import { act, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import TranslationRunNotice, { translationRunChanged, watchTranslation } from '../TranslationRunNotice';

jest.mock('react-hot-toast', () => ({ __esModule: true, default: Object.assign(jest.fn(), { dismiss: jest.fn() }) }));

const answer = (data: unknown, ok = true) => ({ ok, json: async () => ({ success: ok, data }) });
const fetchMock = jest.fn();
beforeEach(() => { jest.clearAllMocks(); fetchMock.mockReset(); global.fetch = fetchMock as never; });
afterEach(() => jest.useRealTimers());

describe('the notice in the editor', () => {
  it('names the languages, says the item is saved, and goes once translated', async () => {
    fetchMock.mockResolvedValueOnce(answer({ state: 'failed', failedLocales: ['ar', 'de'] })).mockResolvedValueOnce(answer({ state: 'done', failedLocales: [] }));
    render(<TranslationRunNotice modelType="tour" entityId="t1" />);
    const notice = await screen.findByRole('status');
    expect(notice).toHaveTextContent(/The tour is saved, but automatic translation did not finish for \S+ and \S+\./);
    expect(notice).toHaveTextContent('press Auto Translate');
    act(() => translationRunChanged());
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it.each([[null, true], [{ state: 'running', failedLocales: [] }, true], [null, false]])('stays quiet for %j', async (data, ok) => {
    fetchMock.mockResolvedValue(answer(data, ok as boolean));
    render(<TranslationRunNotice modelType="destination" entityId="d1" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('asks nothing for an item that is not saved yet', () => {
    render(<TranslationRunNotice modelType="tour" />);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the message after a save', () => {
  it('waits for the run and stays on screen when it failed', async () => {
    jest.useFakeTimers();
    fetchMock.mockResolvedValueOnce(answer({ state: 'running', failedLocales: [] })).mockResolvedValue(answer({ state: 'failed', failedLocales: ['fr'] }));
    void watchTranslation('tour', 'a', 'Reef trip');
    await jest.advanceTimersByTimeAsync(4_000);
    expect(toast).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(4_000);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Reef trip\nThe tour is saved, but'), expect.objectContaining({ duration: Infinity }));
  });

  it('says nothing when the translation finished', async () => {
    jest.useFakeTimers();
    fetchMock.mockResolvedValue(answer({ state: 'done', failedLocales: [] }));
    void watchTranslation('tour', 'b', 'Reef trip');
    await jest.advanceTimersByTimeAsync(100_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it('says so when the outcome cannot be confirmed', async () => {
    jest.useFakeTimers();
    fetchMock.mockRejectedValue(new Error('offline'));
    void watchTranslation('destination', 'c', 'Hurghada');
    await jest.advanceTimersByTimeAsync(100_000);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('could not confirm'), expect.anything());
  });

  it('reports once when the item is saved twice', async () => {
    jest.useFakeTimers();
    fetchMock.mockResolvedValue(answer({ state: 'failed', failedLocales: ['fr'] }));
    void watchTranslation('tour', 'd', 'Reef trip');
    await jest.advanceTimersByTimeAsync(1_000);
    void watchTranslation('tour', 'd', 'Reef trip');
    await jest.advanceTimersByTimeAsync(20_000);
    expect(toast).toHaveBeenCalledTimes(1);
  });
});
