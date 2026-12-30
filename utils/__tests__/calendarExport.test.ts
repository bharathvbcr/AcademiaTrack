import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadICS, generateICS } from '../calendarExport';
import { emptyApplication } from '../../hooks/useApplicationForm';
import { Application, ApplicationStatus, FacultyContactStatus } from '../../types';

const makeApp = (overrides: Partial<Application>): Application => ({
  ...emptyApplication,
  id: 'app-1',
  universityName: 'Stanford',
  programName: 'PhD CS',
  ...overrides,
});

describe('calendarExport', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('normalizes YYYY-MM-DD and legacy ISO timestamps to YYYYMMDD VALUE=DATE while keeping UTC DTSTAMP', () => {
    vi.setSystemTime(new Date(2026, 5, 30, 23, 45, 0));

    const app = makeApp({
      id: 'app-1',
      status: ApplicationStatus.Accepted,
      deadline: '2026-12-15T00:00:00.000Z',
      decisionDeadline: '2027-04-15',
      facultyContacts: [
        {
          id: 'fac-1',
          name: 'Dr. Ada',
          email: 'ada@stanford.edu',
          website: '',
          researchArea: 'AI',
          contactStatus: FacultyContactStatus.MeetingScheduled,
          contactDate: '2026-11-01',
          interviewDate: '2027-01-20T00:00:00.000Z',
        },
      ],
    });

    const ics = generateICS([app]);

    expect(ics).toContain('DTSTART;VALUE=DATE:20261215');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270415');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270120');
    expect(ics).toMatch(/DTSTAMP:\d{8}T\d{6}Z/);
  });

  it('skips events with invalid calendar dates', () => {
    const app = makeApp({
      id: 'app-invalid',
      status: ApplicationStatus.Accepted,
      deadline: 'not-a-date',
      decisionDeadline: '2026-02-31',
      facultyContacts: [
        {
          id: 'fac-2',
          name: 'Dr. Invalid',
          email: 'invalid@stanford.edu',
          website: '',
          researchArea: 'Systems',
          contactStatus: FacultyContactStatus.MeetingScheduled,
          contactDate: null,
          interviewDate: 'bad-date',
        },
      ],
    });

    const ics = generateICS([app]);
    expect(ics).not.toContain('BEGIN:VEVENT');
  });

  it('stamps downloaded ICS filename with the local calendar date', () => {
    vi.setSystemTime(new Date(2026, 5, 30, 23, 45, 0)); // 2026-06-30 23:45 local

    const createObjectURL = vi.fn(() => 'blob:test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const appendSpy = vi.spyOn(document.body, 'appendChild');

    downloadICS([makeApp({ deadline: '2026-12-15' })]);

    const link = appendSpy.mock.calls[0][0] as HTMLAnchorElement;
    expect(link.download).toBe('academiatrack-deadlines-2026-06-30.ics');
    expect(clickSpy).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
  });
});
