import React, { useState, useMemo } from 'react';
import {
    format,
    startOfMonth,
    endOfMonth,
    startOfWeek,
    endOfWeek,
    eachDayOfInterval,
    isSameMonth,
    addMonths,
    subMonths,
    isToday
} from 'date-fns';
import { Application } from '../types';

interface CalendarViewProps {
    applications: Application[];
    onEdit: (app: Application) => void;
}

type CalendarEventType =
    | 'deadline'
    | 'preferredDeadline'
    | 'decisionDeadline'
    | 'interview'
    | 'reminder';

interface CalendarEvent {
    type: CalendarEventType;
    app: Application;
    label: string;
}

const EVENT_TYPE_STYLES: Record<CalendarEventType, string> = {
    deadline: 'bg-red-500/15 text-red-300 hover:bg-red-500/25',
    preferredDeadline: 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25',
    decisionDeadline: 'bg-purple-500/15 text-purple-300 hover:bg-purple-500/25',
    interview: 'bg-blue-500/15 text-blue-300 hover:bg-blue-500/25',
    reminder: 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25',
};

const normalizeDateKey = (value?: string | null): string | null => {
    if (!value) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoMatch) return isoMatch[1];
    const parsed = new Date(trimmed);
    if (isNaN(parsed.getTime())) return null;
    return format(parsed, 'yyyy-MM-dd');
};

const CalendarView: React.FC<CalendarViewProps> = ({ applications, onEdit }) => {
    const [currentMonth, setCurrentMonth] = useState(new Date());

    const nextMonth = () => setCurrentMonth(addMonths(currentMonth, 1));
    const prevMonth = () => setCurrentMonth(subMonths(currentMonth, 1));
    const goToToday = () => setCurrentMonth(new Date());

    const { monthStart, calendarDays } = useMemo(() => {
        const monthStart = startOfMonth(currentMonth);
        const monthEnd = endOfMonth(monthStart);
        const startDate = startOfWeek(monthStart);
        const endDate = endOfWeek(monthEnd);
        return { monthStart, calendarDays: eachDayOfInterval({ start: startDate, end: endDate }) };
    }, [currentMonth]);

    const eventsByDay = useMemo(() => {
        const map = new Map<string, CalendarEvent[]>();
        const addEvent = (rawDate: string | null | undefined, event: CalendarEvent) => {
            const key = normalizeDateKey(rawDate);
            if (!key) return;
            if (!map.has(key)) map.set(key, []);
            map.get(key)!.push(event);
        };

        applications.forEach(app => {
            addEvent(app.deadline, {
                type: 'deadline',
                app,
                label: `Deadline: ${app.universityName}`,
            });
            addEvent(app.preferredDeadline, {
                type: 'preferredDeadline',
                app,
                label: `Preferred Deadline: ${app.universityName}`,
            });
            addEvent(app.decisionDeadline, {
                type: 'decisionDeadline',
                app,
                label: `Decision Deadline: ${app.universityName}`,
            });
            (app.facultyContacts ?? []).forEach(c => {
                addEvent(c.interviewDate, {
                    type: 'interview',
                    app,
                    label: `Interview: ${c.name} (${app.universityName})`,
                });
            });
            (app.reminders ?? []).forEach(reminder => {
                if (reminder.completed) return;
                const reminderText = reminder.text?.trim();
                addEvent(reminder.date, {
                    type: 'reminder',
                    app,
                    label: reminderText
                        ? `Reminder: ${reminderText} (${app.universityName})`
                        : `Reminder: ${app.universityName}`,
                });
            });
        });
        return map;
    }, [applications]);

    return (
        <div className="liquid-glass rounded-3xl p-6 h-[calc(100vh-200px)] flex flex-col">
            {/* Calendar Header */}
            <div className="flex items-center justify-between mb-6">
                <h2 className="text-2xl font-bold text-[#f4f4f5]">
                    {format(currentMonth, 'MMMM yyyy')}
                </h2>
                <div className="flex items-center gap-2">
                    <button
                        onClick={prevMonth}
                        aria-label="Previous month"
                        className="p-2 rounded-full hover:bg-[#27272a] text-[#a1a1aa] hover:text-[#f4f4f5] transition-colors"
                    >
                        <span className="material-symbols-outlined" aria-hidden="true">chevron_left</span>
                    </button>
                    <button
                        onClick={goToToday}
                        className="px-4 py-1.5 text-sm font-medium rounded-full liquid-glass text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                    >
                        Today
                    </button>
                    <button
                        onClick={nextMonth}
                        aria-label="Next month"
                        className="p-2 rounded-full hover:bg-[#27272a] text-[#a1a1aa] hover:text-[#f4f4f5] transition-colors"
                    >
                        <span className="material-symbols-outlined" aria-hidden="true">chevron_right</span>
                    </button>
                </div>
            </div>

            {/* Days Header */}
            <div role="row" className="grid grid-cols-7 mb-2">
                {[['Sun','Sunday'],['Mon','Monday'],['Tue','Tuesday'],['Wed','Wednesday'],['Thu','Thursday'],['Fri','Friday'],['Sat','Saturday']].map(([abbr, full]) => (
                    <div key={abbr} role="columnheader" aria-label={full} className="text-center text-sm font-semibold text-[#a1a1aa] py-2">
                        {abbr}
                    </div>
                ))}
            </div>

            {/* Calendar Grid */}
            <div role="grid" aria-label="Calendar" className="grid grid-cols-7 auto-rows-fr gap-2 flex-1 min-h-0">
                {calendarDays.map((day, dayIdx) => {
                    const events = eventsByDay.get(format(day, 'yyyy-MM-dd')) ?? [];
                    const isCurrentMonth = isSameMonth(day, monthStart);
                    const isTodayDate = isToday(day);

                    return (
                        <div
                            key={day.toString()}
                            role="gridcell"
                            aria-label={format(day, 'EEEE, MMMM d, yyyy')}
                            className={`
                relative flex flex-col p-2 rounded-xl border transition-all overflow-hidden
                ${isCurrentMonth ? 'liquid-glass border-[#27272a]' : 'liquid-glass border-[#27272a] text-[#a1a1aa]'}
                ${isTodayDate ? 'ring-2 ring-[#dc2626] ring-offset-2' : ''}
              `}
                        >
                            <span className={`text-sm font-semibold mb-1 ${isTodayDate ? 'text-[#dc2626]' : isCurrentMonth ? 'text-[#f4f4f5]' : 'text-[#a1a1aa]'}`}>
                                {format(day, 'd')}
                            </span>

                            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1">
                                {events.map((event, idx) => (
                                    <button
                                        key={idx}
                                        onClick={() => onEdit(event.app)}
                                        className={`
                      w-full text-left px-2 py-1 rounded text-xs font-medium truncate transition-colors
                      ${EVENT_TYPE_STYLES[event.type]}
                    `}
                                        title={event.label}
                                    >
                                        {event.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default CalendarView;
