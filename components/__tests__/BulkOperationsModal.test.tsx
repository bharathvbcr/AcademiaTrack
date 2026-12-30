import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BulkOperationsModal from '../BulkOperationsModal';
import { emptyApplication } from '../../hooks/useApplicationForm';
import { Application } from '../../types';

vi.mock('../../hooks/useLockBodyScroll', () => ({
  useLockBodyScroll: vi.fn(),
}));

vi.mock('../../hooks/useEscapeKey', () => ({
  useEscapeKey: vi.fn(),
}));

vi.mock('../../hooks/useCustomFields', () => ({
  useCustomFields: () => ({ customFields: [] }),
}));

const makeApp = (overrides: Partial<Application>): Application => ({
  ...emptyApplication,
  id: 'app-1',
  universityName: 'MIT',
  programName: 'CS',
  ...overrides,
});

describe('BulkOperationsModal date handling', () => {
  const onClose = vi.fn();
  const onUpdate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shifts deadlines using local YYYY-MM-DD format instead of full ISO timestamps', () => {
    const app = makeApp({
      id: 'app-1',
      deadline: '2026-07-01',
      preferredDeadline: '2026-06-15T00:00:00.000Z',
    });

    render(
      <BulkOperationsModal
        isOpen={true}
        onClose={onClose}
        selectedApplications={[app]}
        onUpdate={onUpdate}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /dates/i }));
    fireEvent.click(screen.getByRole('button', { name: /increase deadline by 1 day/i }));
    fireEvent.click(screen.getByRole('button', { name: /increase preferred deadline by 1 day/i }));
    fireEvent.click(screen.getByRole('button', { name: /apply to 1 application/i }));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const updater = onUpdate.mock.calls[0][0] as (a: Application) => Partial<Application>;
    const result = updater(app);

    expect(result.deadline).toBe('2026-07-02');
    expect(result.preferredDeadline).toBe('2026-06-16');
  });

  it('stamps bulk reminders using local calendar dates for explicit dates and day offsets', () => {
    vi.setSystemTime(new Date(2026, 5, 30, 23, 45, 0)); // 2026-06-30 23:45 local
    const app = makeApp({ id: 'app-2', reminders: [] });

    render(
      <BulkOperationsModal
        isOpen={true}
        onClose={onClose}
        selectedApplications={[app]}
        onUpdate={onUpdate}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /reminders/i }));
    fireEvent.click(screen.getByLabelText(/add reminder/i));
    fireEvent.change(screen.getByPlaceholderText('Reminder text'), {
      target: { value: 'Submit transcripts' },
    });
    fireEvent.change(screen.getByPlaceholderText('Days from today'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply to 1 application/i }));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const updater = onUpdate.mock.calls[0][0] as (a: Application) => Partial<Application>;
    const result = updater(app);

    expect(result.reminders).toHaveLength(1);
    expect(result.reminders![0].date).toBe('2026-07-02');
  });

  it('preserves explicit YYYY-MM-DD reminder dates without UTC drift', () => {
    const app = makeApp({ id: 'app-3', reminders: [] });

    render(
      <BulkOperationsModal
        isOpen={true}
        onClose={onClose}
        selectedApplications={[app]}
        onUpdate={onUpdate}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /reminders/i }));
    fireEvent.click(screen.getByLabelText(/add reminder/i));
    fireEvent.change(screen.getByPlaceholderText('Reminder text'), {
      target: { value: 'Follow up with PI' },
    });
    fireEvent.change(screen.getByPlaceholderText('Specific date'), {
      target: { value: '2026-07-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply to 1 application/i }));

    const updater = onUpdate.mock.calls[0][0] as (a: Application) => Partial<Application>;
    const result = updater(app);

    expect(result.reminders).toHaveLength(1);
    expect(result.reminders![0].date).toBe('2026-07-01');
  });
});
