import React, { useId, useMemo, useState } from 'react';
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

const WEEKDAYS: readonly [string, string][] = [
    ['Sun', 'Sunday'],
    ['Mon', 'Monday'],
    ['Tue', 'Tuesday'],
    ['Wed', 'Wednesday'],
    ['Thu', 'Thursday'],
    ['Fri', 'Friday'],
    ['Sat', 'Saturday'],
];

interface CalendarViewProps {
    applications: Application[];
    onEdit: (app: Application) => void;
}

const CalendarView: React.FC<CalendarViewProps> = ({ applications, onEdit }) => {
    const [currentMonth, setCurrentMonth] = useState(new Date());
    const headingId = useId();

    const nextMonth = () => setCurrentMonth(addMonths(currentMonth, 1));
    const prevMonth = () => setCurrentMonth(subMonths(currentMonth, 1));
    const goToToday = () => setCurrentMonth(new Date());

    const { monthStart, calendarWeeks } = useMemo(() => {
        const monthStart = startOfMonth(currentMonth);
        const monthEnd = endOfMonth(monthStart);
        const startDate = startOfWeek(monthStart);
        const endDate = endOfWeek(monthEnd);
        const calendarDays = eachDayOfInterval({ start: startDate, end: endDate });
        const calendarWeeks: Date[][] = [];
        for (let i = 0; i < calendarDays.length; i += 7) {
            calendarWeeks.push(calendarDays.slice(i, i + 7));
        }
        return { monthStart, calendarWeeks };
    }, [currentMonth]);

    const eventsByDay = useMemo(() => {
        const map = new Map<string, { type: 'deadline' | 'interview'; app: Application; label: string }[]>();
        applications.forEach(app => {
            if (app.deadline) {
                const key = app.deadline;
                if (!map.has(key)) map.set(key, []);
                map.get(key)!.push({ type: 'deadline', app, label: `Deadline: ${app.universityName}` });
            }
            app.facultyContacts.forEach(c => {
                if (c.interviewDate) {
                    if (!map.has(c.interviewDate)) map.set(c.interviewDate, []);
                    map.get(c.interviewDate)!.push({ type: 'interview', app, label: `Interview: ${c.name} (${app.universityName})` });
                }
            });
        });
        return map;
    }, [applications]);

    return (
        <div className="liquid-glass rounded-3xl p-6 h-[calc(100vh-200px)] flex flex-col">
            {/* Calendar Header */}
            <div className="flex items-center justify-between mb-6 shrink-0">
                <h2 id={headingId} className="text-2xl font-bold text-[#f4f4f5]">
                    {format(currentMonth, 'MMMM yyyy')}
                </h2>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={prevMonth}
                        aria-label="Previous month"
                        className="p-2 rounded-full hover:bg-[#27272a] text-[#a1a1aa] hover:text-[#f4f4f5] transition-colors"
                    >
                        <span className="material-symbols-outlined" aria-hidden="true">chevron_left</span>
                    </button>
                    <button
                        type="button"
                        onClick={goToToday}
                        className="px-4 py-1.5 text-sm font-medium rounded-full liquid-glass text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                    >
                        Today
                    </button>
                    <button
                        type="button"
                        onClick={nextMonth}
                        aria-label="Next month"
                        className="p-2 rounded-full hover:bg-[#27272a] text-[#a1a1aa] hover:text-[#f4f4f5] transition-colors"
                    >
                        <span className="material-symbols-outlined" aria-hidden="true">chevron_right</span>
                    </button>
                </div>
            </div>

            {/* Calendar Table */}
            <div className="flex-1 min-h-0 -mx-2 -mb-2">
                <table
                    aria-labelledby={headingId}
                    className="table-fixed w-full h-full border-separate border-spacing-2"
                >
                    <thead>
                        <tr>
                            {WEEKDAYS.map(([abbr, full]) => (
                                <th
                                    key={abbr}
                                    scope="col"
                                    abbr={full}
                                    className="h-9 text-center text-sm font-semibold text-[#a1a1aa] py-2"
                                >
                                    <span aria-hidden="true">{abbr}</span>
                                    <span className="sr-only">{full}</span>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {calendarWeeks.map((week) => (
                            <tr key={format(week[0], 'yyyy-MM-dd')}>
                                {week.map((day) => {
                                    const dateKey = format(day, 'yyyy-MM-dd');
                                    const events = eventsByDay.get(dateKey) ?? [];
                                    const isCurrentMonth = isSameMonth(day, monthStart);
                                    const isTodayDate = isToday(day);

                                    return (
                                        <td
                                            key={dateKey}
                                            className={`
                                                relative p-0 align-top rounded-xl border transition-all
                                                ${isCurrentMonth ? 'liquid-glass border-[#27272a]' : 'liquid-glass border-[#27272a] text-[#a1a1aa]'}
                                                ${isTodayDate ? 'ring-2 ring-[#dc2626] ring-offset-2' : ''}
                                            `}
                                        >
                                            <div className="absolute inset-0 flex flex-col p-2 overflow-hidden">
                                                <time
                                                    dateTime={dateKey}
                                                    aria-current={isTodayDate ? 'date' : undefined}
                                                    className={`text-sm font-semibold mb-1 shrink-0 ${isTodayDate ? 'text-[#dc2626]' : isCurrentMonth ? 'text-[#f4f4f5]' : 'text-[#a1a1aa]'}`}
                                                >
                                                    <span aria-hidden="true">{format(day, 'd')}</span>
                                                    <span className="sr-only">{format(day, 'EEEE, MMMM d, yyyy')}</span>
                                                </time>

                                                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar space-y-1">
                                                    {events.map((event, idx) => (
                                                        <button
                                                            key={idx}
                                                            type="button"
                                                            onClick={() => onEdit(event.app)}
                                                            className={`
                                                                w-full text-left px-2 py-1 rounded text-xs font-medium truncate transition-colors
                                                                ${event.type === 'deadline'
                                                                    ? 'bg-red-500/15 text-red-300 hover:bg-red-500/25'
                                                                    : 'bg-blue-500/15 text-blue-300 hover:bg-blue-500/25'}
                                                            `}
                                                            title={event.label}
                                                        >
                                                            {event.label}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default CalendarView;
