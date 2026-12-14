import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AlertCenter from '../AlertCenter';
import { useAlerts, UseAlertsReturn } from '../../hooks/useAlerts';
import {
  AlertRecord,
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  FacultyContactStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeAlert = (overrides: Partial<AlertRecord> = {}): AlertRecord => ({
  id: 'deadline:app-1:2026-12-14:0',
  dedupeKey: 'deadline:app-1:2026-12-14:0',
  applicationId: 'app-1',
  universityName: 'MIT',
  programName: 'CS PhD',
  kind: 'deadline',
  title: 'Application Deadline Today',
  body: 'Application for MIT (CS PhD) is due today!',
  dueDate: '2026-12-14',
  daysUntil: 0,
  createdAt: '2026-12-14T10:00:00Z',
  deliveredOs: false,
  deliveryError: 'OS notification permission is denied',
  read: false,
  dismissed: false,
  ...overrides,
});

const makeState = (overrides: Partial<UseAlertsReturn> = {}): UseAlertsReturn => ({
  alerts: [makeAlert()],
  unreadCount: 1,
  permissionState: 'granted',
  notificationsEnabled: true,
  isDesktopMode: true,
  markRead: vi.fn().mockResolvedValue(undefined),
  markAllRead: vi.fn().mockResolvedValue(undefined),
  dismiss: vi.fn().mockResolvedValue(undefined),
  dismissAll: vi.fn().mockResolvedValue(undefined),
  requestPermission: vi.fn().mockResolvedValue('granted'),
  refresh: vi.fn().mockResolvedValue(undefined),
  ...overrides,
});

const formatDateOffset = (days: number): string => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const makeApplication = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'MIT',
  programName: 'CS PhD',
  programType: ProgramType.PhD,
  status: ApplicationStatus.InProgress,
  department: 'CS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  deadline: null,
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 0,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: '',
  documents: {
    cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
  },
  facultyContacts: [],
  notes: '',
  reminders: [],
  englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  gre: { status: TestStatus.NotApplicable },
  ...overrides,
});

describe('AlertCenter', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    delete window.desktop;
    vi.restoreAllMocks();
  });

  it('displays unread badge, fallback alert details, and supports mark read and dismiss', async () => {
    const state = makeState();
    render(<AlertCenter alertsState={state} />);

    expect(screen.getByTestId('alert-center-badge')).toHaveTextContent('1');

    fireEvent.click(screen.getByRole('button', { name: /alert center/i }));

    expect(screen.getByRole('dialog', { name: /alert center/i })).toBeInTheDocument();
    expect(screen.getByText('Application Deadline Today')).toBeInTheDocument();
    expect(screen.getByText('In-app fallback')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /mark "application deadline today" as read/i }));
    await waitFor(() => {
      expect(state.markRead).toHaveBeenCalledWith('deadline:app-1:2026-12-14:0');
    });

    fireEvent.click(screen.getByRole('button', { name: /dismiss "application deadline today"/i }));
    await waitFor(() => {
      expect(state.dismiss).toHaveBeenCalledWith('deadline:app-1:2026-12-14:0');
    });

    fireEvent.click(screen.getByRole('button', { name: /clear all/i }));
    await waitFor(() => {
      expect(state.dismissAll).toHaveBeenCalled();
    });
  });

  it('shows OS permission warnings and allows requesting permission when prompt', async () => {
    const requestPermission = vi.fn().mockResolvedValue('granted');
    const state = makeState({
      alerts: [],
      unreadCount: 0,
      permissionState: 'prompt',
      requestPermission,
    });

    render(<AlertCenter alertsState={state} />);

    expect(screen.getByTestId('alert-permission-dot')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /alert center/i }));

    expect(screen.getByText('OS notification permission needed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /enable os notifications/i }));

    await waitFor(() => {
      expect(requestPermission).toHaveBeenCalledTimes(1);
    });
  });

  it('shows blocked warning when OS notification permission is denied', () => {
    const state = makeState({
      permissionState: 'denied',
    });

    render(<AlertCenter alertsState={state} />);
    fireEvent.click(screen.getByRole('button', { name: /alert center/i }));

    expect(screen.getByText('OS notifications are blocked')).toBeInTheDocument();
  });

  it('provides graceful read-only browser fallback when window.desktop is unavailable', async () => {
    const today = formatDateOffset(0);
    const tomorrow = formatDateOffset(1);
    const yesterday = formatDateOffset(-1);

    const apps: Application[] = [
      makeApplication({
        id: 'open-app',
        universityName: 'MIT',
        status: ApplicationStatus.InProgress,
        deadline: today,
        reminders: [
          { id: 'r1', text: 'Submit SOP', date: yesterday, completed: false },
          { id: 'r2', text: 'Done item', date: yesterday, completed: true },
        ],
        facultyContacts: [
          {
            id: 'f1',
            name: 'Prof. Ada',
            website: '',
            email: '',
            researchArea: 'Systems',
            contactStatus: FacultyContactStatus.MeetingScheduled,
            contactDate: null,
            interviewDate: tomorrow,
          },
        ],
      }),
      makeApplication({
        id: 'accepted-app',
        universityName: 'Stanford',
        status: ApplicationStatus.Accepted,
        deadline: today, // ignored because Accepted is terminal for submission deadlines
        decisionDeadline: today, // fires as decision_deadline
      }),
      makeApplication({
        id: 'closed-app',
        universityName: 'Rejected U',
        status: ApplicationStatus.Rejected,
        deadline: today,
        reminders: [{ id: 'rc1', text: 'Closed reminder', date: today, completed: false }],
      }),
    ];

    const { result } = renderHook(() => useAlerts(apps));

    expect(result.current.isDesktopMode).toBe(false);
    expect(result.current.alerts.map(a => a.kind).sort()).toEqual([
      'deadline',
      'decision_deadline',
      'interview',
      'reminder',
    ]);
    expect(result.current.alerts.every(a => a.applicationId !== 'closed-app')).toBe(true);

    const firstId = result.current.alerts[0].id;
    await act(async () => {
      await result.current.dismiss(firstId);
    });
    expect(result.current.alerts.find(a => a.id === firstId)).toBeUndefined();
  });
});
