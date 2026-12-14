import { Application, ApplicationStatus, FacultyContact, Reminder, Scholarship } from '../types';

export type ScheduleEventType =
    | 'deadline'
    | 'preferredDeadline'
    | 'decisionDeadline'
    | 'interview'
    | 'reminder'
    | 'scholarship';

export const SCHEDULE_EVENT_TYPES: readonly ScheduleEventType[] = [
    'deadline',
    'preferredDeadline',
    'decisionDeadline',
    'interview',
    'reminder',
    'scholarship',
] as const;

export const CLOSED_DEADLINE_STATUSES: ReadonlySet<ApplicationStatus> = new Set([
    ApplicationStatus.Submitted,
    ApplicationStatus.Rejected,
    ApplicationStatus.Withdrawn,
    ApplicationStatus.Skipping,
]);

export interface ScheduleEvent {
    id: string;
    type: ScheduleEventType;
    date: string; // Normalized YYYY-MM-DD
    title: string;
    description: string;
    application: Application;
    contact?: FacultyContact;
    reminder?: Reminder;
    scholarship?: Scholarship;
}

export interface ExtractScheduleEventsOptions {
    /**
     * When true, omit application submission deadlines (`deadline` and `preferredDeadline`)
     * for applications in closed statuses (Submitted, Rejected, Withdrawn, Skipping).
     */
    excludeClosedDeadlines?: boolean;
    /**
     * Optional subset of event types to include.
     */
    categories?: readonly ScheduleEventType[] | ReadonlySet<ScheduleEventType>;
}

const TYPE_SORT_ORDER: Record<ScheduleEventType, number> = {
    deadline: 0,
    preferredDeadline: 1,
    decisionDeadline: 2,
    interview: 3,
    scholarship: 4,
    reminder: 5,
};

/**
 * Normalizes a date string (YYYY-MM-DD or ISO datetime) to YYYY-MM-DD.
 * Returns null if the input is empty or not a valid calendar date.
 */
export function normalizeScheduleDate(value: string | null | undefined): string | null {
    if (!value || typeof value !== 'string') {
        return null;
    }

    const trimmed = value.trim();
    if (!trimmed) {
        return null;
    }

    const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/.exec(trimmed);
    if (!match) {
        return null;
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    if (month < 1 || month > 12 || day < 1 || day > 31) {
        return null;
    }

    const probe = new Date(Date.UTC(year, month - 1, day));
    if (
        probe.getUTCFullYear() !== year ||
        probe.getUTCMonth() !== month - 1 ||
        probe.getUTCDate() !== day
    ) {
        return null;
    }

    return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Extracts all typed schedule events from Application records.
 * Includes:
 * - deadline
 * - preferredDeadline
 * - decisionDeadline (only when status === Accepted)
 * - facultyContacts[].interviewDate
 * - incomplete reminders[]
 * - scholarships[].deadline
 */
export function extractScheduleEvents(
    applications: readonly Application[],
    options: ExtractScheduleEventsOptions = {}
): ScheduleEvent[] {
    const { excludeClosedDeadlines = false, categories } = options;
    const allowedCategories: ReadonlySet<ScheduleEventType> | null = categories
        ? categories instanceof Set
            ? categories
            : new Set(categories)
        : null;

    const events: ScheduleEvent[] = [];

    const pushIfAllowed = (event: ScheduleEvent) => {
        if (allowedCategories && !allowedCategories.has(event.type)) {
            return;
        }
        events.push(event);
    };

    for (const app of applications) {
        const isClosedStatus = CLOSED_DEADLINE_STATUSES.has(app.status);

        // 1. Application deadline
        const deadlineDate = normalizeScheduleDate(app.deadline);
        if (deadlineDate && !(excludeClosedDeadlines && isClosedStatus)) {
            pushIfAllowed({
                id: `deadline-${app.id}`,
                type: 'deadline',
                date: deadlineDate,
                title: `Deadline: ${app.universityName}`,
                description: `${app.programName} - ${app.status}\nPortal: ${app.portalLink || 'N/A'}`,
                application: app,
            });
        }

        // 2. Preferred / priority deadline
        const preferredDeadlineDate = normalizeScheduleDate(app.preferredDeadline);
        if (preferredDeadlineDate && !(excludeClosedDeadlines && isClosedStatus)) {
            pushIfAllowed({
                id: `preferred-deadline-${app.id}`,
                type: 'preferredDeadline',
                date: preferredDeadlineDate,
                title: `Priority Deadline: ${app.universityName}`,
                description: `Preferred deadline for ${app.programName} - ${app.status}\nPortal: ${app.portalLink || 'N/A'}`,
                application: app,
            });
        }

        // 3. Decision deadline (only for Accepted offers)
        const decisionDate = normalizeScheduleDate(app.decisionDeadline);
        if (decisionDate && app.status === ApplicationStatus.Accepted) {
            pushIfAllowed({
                id: `decision-${app.id}`,
                type: 'decisionDeadline',
                date: decisionDate,
                title: `Decision Due: ${app.universityName}`,
                description: `Respond to ${app.programName} offer by this date`,
                application: app,
            });
        }

        // 4. Faculty interview dates
        for (const contact of app.facultyContacts ?? []) {
            const interviewDate = normalizeScheduleDate(contact.interviewDate);
            if (interviewDate) {
                pushIfAllowed({
                    id: `interview-${app.id}-${contact.id}`,
                    type: 'interview',
                    date: interviewDate,
                    title: `Interview: ${contact.name} (${app.universityName})`,
                    description: `Interview with ${contact.name}\nSee AcademiaTrack for full contact details.`,
                    application: app,
                    contact,
                });
            }
        }

        // 5. Incomplete reminders
        for (const reminder of app.reminders ?? []) {
            if (reminder.completed) {
                continue;
            }
            const reminderDate = normalizeScheduleDate(reminder.date);
            if (reminderDate) {
                const reminderText = reminder.text?.trim() || 'Follow up';
                pushIfAllowed({
                    id: `reminder-${app.id}-${reminder.id}`,
                    type: 'reminder',
                    date: reminderDate,
                    title: `Reminder: ${reminderText} (${app.universityName})`,
                    description: `${reminderText}\nApplication: ${app.universityName} - ${app.programName}`,
                    application: app,
                    reminder,
                });
            }
        }

        // 6. Scholarship deadlines
        for (const scholarship of app.scholarships ?? []) {
            const scholarshipDate = normalizeScheduleDate(scholarship.deadline);
            if (scholarshipDate) {
                const scholarshipName = scholarship.name?.trim() || 'Scholarship';
                pushIfAllowed({
                    id: `scholarship-${app.id}-${scholarship.id}`,
                    type: 'scholarship',
                    date: scholarshipDate,
                    title: `Scholarship: ${scholarshipName} (${app.universityName})`,
                    description: `${scholarshipName} (${scholarship.status}) for ${app.universityName} - ${app.programName}${scholarship.link ? `\nLink: ${scholarship.link}` : ''}`,
                    application: app,
                    scholarship,
                });
            }
        }
    }

    events.sort((a, b) => {
        const dateCmp = a.date.localeCompare(b.date);
        if (dateCmp !== 0) return dateCmp;
        const typeCmp = TYPE_SORT_ORDER[a.type] - TYPE_SORT_ORDER[b.type];
        if (typeCmp !== 0) return typeCmp;
        return a.title.localeCompare(b.title);
    });

    return events;
}

/**
 * Groups schedule events into a Map keyed by YYYY-MM-DD date string.
 */
export function groupScheduleEventsByDate(
    events: readonly ScheduleEvent[]
): Map<string, ScheduleEvent[]> {
    const map = new Map<string, ScheduleEvent[]>();
    for (const event of events) {
        const list = map.get(event.date);
        if (list) {
            list.push(event);
        } else {
            map.set(event.date, [event]);
        }
    }
    return map;
}
