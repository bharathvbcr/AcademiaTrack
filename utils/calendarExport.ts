import { Application } from '../types';
import { todayLocalDateString } from './dateUtils';
import { extractScheduleEvents, ScheduleEvent, ScheduleEventType } from './scheduleEvents';

export interface ICSExportOptions {
    excludeClosedDeadlines?: boolean;
    includeAlarms?: boolean;
    includeContactDetails?: boolean;
}

const DEFAULT_ICS_OPTIONS: Required<ICSExportOptions> = {
    excludeClosedDeadlines: true,
    includeAlarms: true,
    includeContactDetails: false,
};

function resolveOptions(options?: boolean | ICSExportOptions): Required<ICSExportOptions> {
    if (typeof options === 'boolean') {
        return {
            ...DEFAULT_ICS_OPTIONS,
            includeContactDetails: options,
        };
    }
    return {
        ...DEFAULT_ICS_OPTIONS,
        ...options,
    };
}

const EVENT_CATEGORY_MAP: Record<ScheduleEventType, string> = {
    deadline: 'DEADLINE',
    preferredDeadline: 'PREFERRED_DEADLINE',
    decisionDeadline: 'DECISION',
    interview: 'INTERVIEW',
    reminder: 'REMINDER',
    scholarship: 'SCHOLARSHIP',
};

const EVENT_EMOJI_MAP: Record<ScheduleEventType, string> = {
    deadline: '📅',
    preferredDeadline: '⚡',
    decisionDeadline: '⏰',
    interview: '🎤',
    reminder: '🔔',
    scholarship: '🎓',
};

/**
 * Computes the next calendar day in YYYYMMDD format using UTC arithmetic
 * so all-day RFC-5545 DTEND;VALUE=DATE values are strictly exclusive and DST-safe.
 */
function getNextCalendarDateCompact(dateStr: string): string {
    const [year, month, day] = dateStr.split('-').map(Number);
    const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
    const y = String(nextDay.getUTCFullYear()).padStart(4, '0');
    const m = String(nextDay.getUTCMonth() + 1).padStart(2, '0');
    const d = String(nextDay.getUTCDate()).padStart(2, '0');
    return `${y}${m}${d}`;
}

function buildEventDescription(event: ScheduleEvent, includeContactDetails: boolean): string {
    if (event.type === 'interview' && event.contact) {
        if (includeContactDetails) {
            const parts = [`Interview with ${event.contact.name}`];
            if (event.contact.email) {
                parts.push(`Email: ${event.contact.email}`);
            }
            if (event.contact.interviewNotes) {
                parts.push(event.contact.interviewNotes);
            }
            return parts.join('\n');
        }
        return `Interview with ${event.contact.name}\nSee AcademiaTrack for full contact details.`;
    }
    return event.description;
}

function getAlarmTrigger(type: ScheduleEventType): string | null {
    switch (type) {
        case 'deadline':
        case 'preferredDeadline':
        case 'decisionDeadline':
        case 'scholarship':
            return '-P1D';
        case 'reminder':
            return 'PT9H';
        default:
            return null;
    }
}

/**
 * Generate an iCalendar (.ics) file from application schedule events
 */
export function generateICS(
    applications: Application[],
    options: boolean | ICSExportOptions = {}
): string {
    const resolved = resolveOptions(options);
    const now = new Date();
    const formatDate = (dateStr: string): string => {
        // Convert YYYY-MM-DD to YYYYMMDD format
        return dateStr.replace(/-/g, '');
    };

    const formatDateTime = (date: Date): string => {
        return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    };

    const escapeText = (text: string): string => {
        return text.replace(/[,;\\]/g, '\\$&').replace(/\n/g, '\\n');
    };

    // RFC 5545 §3.1: content lines longer than 75 octets MUST be folded with
    // CRLF followed by a single space. Split on UTF-8 octet boundaries (never
    // mid-character) so emoji/multibyte content stays intact.
    const encoder = new TextEncoder();
    const foldLine = (line: string): string => {
        if (encoder.encode(line).length <= 75) return line;
        const segments: string[] = [];
        let current = '';
        let first = true;
        for (const ch of line) {
            // Continuation lines carry a leading space that counts toward the limit.
            const limit = first ? 75 : 74;
            if (encoder.encode(current + ch).length > limit) {
                segments.push(current);
                current = ch;
                first = false;
            } else {
                current += ch;
            }
        }
        segments.push(current);
        return segments.join('\r\n ');
    };

    const lines: string[] = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//AcademiaTrack//Application Tracker//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:AcademiaTrack Deadlines',
    ];

    const events = extractScheduleEvents(applications, {
        excludeClosedDeadlines: resolved.excludeClosedDeadlines,
    });

    const dtStamp = formatDateTime(now);

    for (const event of events) {
        const startDate = formatDate(event.date);
        const endDate = getNextCalendarDateCompact(event.date);
        const emoji = EVENT_EMOJI_MAP[event.type];
        const category = EVENT_CATEGORY_MAP[event.type];
        const description = buildEventDescription(event, resolved.includeContactDetails);

        lines.push(
            'BEGIN:VEVENT',
            `UID:${event.id}@academiatrack`,
            `DTSTAMP:${dtStamp}`,
            `DTSTART;VALUE=DATE:${startDate}`,
            `DTEND;VALUE=DATE:${endDate}`,
            `SUMMARY:${emoji} ${escapeText(event.title)}`,
            `DESCRIPTION:${escapeText(description)}`,
            `CATEGORIES:${category}`,
        );

        if (resolved.includeAlarms) {
            const trigger = getAlarmTrigger(event.type);
            if (trigger) {
                lines.push(
                    'BEGIN:VALARM',
                    'ACTION:DISPLAY',
                    `TRIGGER:${trigger}`,
                    `DESCRIPTION:${escapeText(event.title)}`,
                    'END:VALARM',
                );
            }
        }

        lines.push('END:VEVENT');
    }

    lines.push('END:VCALENDAR');

    // RFC 5545 requires CRLF line breaks between (folded) content lines.
    return lines.map(foldLine).join('\r\n');
}

/**
 * Download the ICS file
 */
export function downloadICS(
    applications: Application[],
    options: boolean | ICSExportOptions = {}
): void {
    const icsContent = generateICS(applications, options);
    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `academiatrack-deadlines-${todayLocalDateString()}.ics`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
