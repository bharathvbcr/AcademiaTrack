import React, { useState, useMemo, useEffect, useRef } from 'react';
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
    isToday,
    parseISO,
} from 'date-fns';
import { Application, Reminder } from '../types';
import {
    extractScheduleEvents,
    groupScheduleEventsByDate,
    SCHEDULE_EVENT_TYPES,
    ScheduleEventType,
} from '../utils/scheduleEvents';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface CalendarViewProps {
    applications: Application[];
    onEdit: (app: Application) => void;
    onCreateApplication?: (deadline: string) => void;
    onAddReminder?: (applicationId: string, reminder: Reminder) => void;
    initialMonth?: Date;
}

interface EventTypeStyle {
    label: string;
    chipClass: string;
    dotClass: string;
    toggleActiveClass: string;
}

const EVENT_TYPE_STYLES: Record<ScheduleEventType, EventTypeStyle> = {
    deadline: {
        label: 'Deadlines',
        chipClass: 'bg-red-500/15 text-red-300 hover:bg-red-500/25 border border-red-500/20',
        dotClass: 'bg-red-400',
        toggleActiveClass: 'bg-red-500/15 text-red-200 border-red-500/40',
    },
    preferredDeadline: {
        label: 'Priority',
        chipClass: 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/20',
        dotClass: 'bg-amber-400',
        toggleActiveClass: 'bg-amber-500/15 text-amber-200 border-amber-500/40',
    },
    decisionDeadline: {
        label: 'Decisions',
        chipClass: 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/20',
        dotClass: 'bg-emerald-400',
        toggleActiveClass: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40',
    },
    interview: {
        label: 'Interviews',
        chipClass: 'bg-blue-500/15 text-blue-300 hover:bg-blue-500/25 border border-blue-500/20',
        dotClass: 'bg-blue-400',
        toggleActiveClass: 'bg-blue-500/15 text-blue-200 border-blue-500/40',
    },
    reminder: {
        label: 'Reminders',
        chipClass: 'bg-purple-500/15 text-purple-300 hover:bg-purple-500/25 border border-purple-500/20',
        dotClass: 'bg-purple-400',
        toggleActiveClass: 'bg-purple-500/15 text-purple-200 border-purple-500/40',
    },
    scholarship: {
        label: 'Scholarships',
        chipClass: 'bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 border border-cyan-500/20',
        dotClass: 'bg-cyan-400',
        toggleActiveClass: 'bg-cyan-500/15 text-cyan-200 border-cyan-500/40',
    },
};

const WEEK_ROW_CLASS: Record<number, string> = {
    4: 'grid-rows-4',
    5: 'grid-rows-5',
    6: 'grid-rows-6',
};

const CalendarView: React.FC<CalendarViewProps> = ({
    applications,
    onEdit,
    onCreateApplication,
    onAddReminder,
    initialMonth,
}) => {
    const [currentMonth, setCurrentMonth] = useState(() => initialMonth ?? new Date());
    const [enabledCategories, setEnabledCategories] = useState<Set<ScheduleEventType>>(
        () => new Set(SCHEDULE_EVENT_TYPES)
    );
    const [selectedDate, setSelectedDate] = useState<string | null>(null);
    const [reminderAppId, setReminderAppId] = useState<string>('');
    const [reminderText, setReminderText] = useState<string>('');
    const popoverRef = useRef<HTMLDivElement>(null);
    const lastFocusedCellRef = useRef<HTMLElement | null>(null);

    const closePopover = () => {
        setSelectedDate(null);
        setReminderText('');
        requestAnimationFrame(() => {
            lastFocusedCellRef.current?.focus();
        });
    };

    useEscapeKey(selectedDate !== null, closePopover);

    // Keep default reminder application selection valid when applications change
    useEffect(() => {
        if (applications.length === 0) {
            setReminderAppId('');
            return;
        }
        if (!reminderAppId || !applications.some(app => app.id === reminderAppId)) {
            setReminderAppId(applications[0].id);
        }
    }, [applications, reminderAppId]);

    // Focus the popover when it opens for keyboard accessibility
    useEffect(() => {
        if (selectedDate && popoverRef.current) {
            const firstInteractive = popoverRef.current.querySelector<HTMLElement>(
                'button, input, select'
            );
            firstInteractive?.focus();
        }
    }, [selectedDate]);

    const nextMonth = () => {
        setSelectedDate(null);
        setCurrentMonth(addMonths(currentMonth, 1));
    };
    const prevMonth = () => {
        setSelectedDate(null);
        setCurrentMonth(subMonths(currentMonth, 1));
    };
    const goToToday = () => {
        setSelectedDate(null);
        setCurrentMonth(new Date());
    };

    const toggleCategory = (category: ScheduleEventType) => {
        setEnabledCategories(prev => {
            const next = new Set(prev);
            if (next.has(category)) {
                next.delete(category);
            } else {
                next.add(category);
            }
            return next;
        });
    };

    const { monthStart, calendarDays, weekRowCount } = useMemo(() => {
        const monthStart = startOfMonth(currentMonth);
        const monthEnd = endOfMonth(monthStart);
        const startDate = startOfWeek(monthStart);
        const endDate = endOfWeek(monthEnd);
        const days = eachDayOfInterval({ start: startDate, end: endDate });
        return {
            monthStart,
            calendarDays: days,
            weekRowCount: Math.ceil(days.length / 7),
        };
    }, [currentMonth]);

    const eventsByDay = useMemo(() => {
        const events = extractScheduleEvents(applications, {
            categories: enabledCategories,
        });
        return groupScheduleEventsByDate(events);
    }, [applications, enabledCategories]);

    const handleOpenDatePopover = (dateKey: string, triggerEl: HTMLElement | null) => {
        lastFocusedCellRef.current = triggerEl;
        setSelectedDate(dateKey);
        setReminderText('');
        if (!reminderAppId && applications.length > 0) {
            setReminderAppId(applications[0].id);
        }
    };

    const handleCreateApplicationForSelectedDate = () => {
        if (!selectedDate) return;
        const targetDate = selectedDate;
        setSelectedDate(null);
        setReminderText('');
        onCreateApplication?.(targetDate);
    };

    const handleReminderSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedDate || !reminderAppId || !reminderText.trim() || !onAddReminder) {
            return;
        }
        const newReminder: Reminder = {
            id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `rem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            text: reminderText.trim(),
            date: selectedDate,
            completed: false,
        };
        onAddReminder(reminderAppId, newReminder);
        closePopover();
    };

    const selectedDateLabel = useMemo(() => {
        if (!selectedDate) return '';
        try {
            return format(parseISO(selectedDate), 'EEEE, MMMM d, yyyy');
        } catch {
            return selectedDate;
        }
    }, [selectedDate]);

    const gridRowsClass = WEEK_ROW_CLASS[weekRowCount] ?? 'grid-rows-6';

    return (
        <div className="relative liquid-glass rounded-3xl p-6 h-[calc(100vh-200px)] min-h-[560px] flex flex-col">
            {/* Calendar Header */}
            <div className="flex flex-col gap-3 mb-4">
                <div className="flex items-center justify-between">
                    <h2 className="text-2xl font-bold text-[#f4f4f5]">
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

                {/* Category Filter Toggles */}
                <div
                    role="group"
                    aria-label="Filter calendar event categories"
                    className="flex flex-wrap items-center gap-2"
                >
                    {SCHEDULE_EVENT_TYPES.map(type => {
                        const style = EVENT_TYPE_STYLES[type];
                        const isActive = enabledCategories.has(type);
                        return (
                            <button
                                key={type}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => toggleCategory(type)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                                    isActive
                                        ? style.toggleActiveClass
                                        : 'border-[#27272a] bg-transparent text-[#71717a] hover:text-[#a1a1aa] hover:border-[#3f3f46]'
                                }`}
                            >
                                <span
                                    aria-hidden="true"
                                    className={`w-2 h-2 rounded-full ${isActive ? style.dotClass : 'bg-[#52525b]'}`}
                                />
                                {style.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Days Header */}
            <div role="row" className="grid grid-cols-7 mb-2">
                {[['Sun', 'Sunday'], ['Mon', 'Monday'], ['Tue', 'Tuesday'], ['Wed', 'Wednesday'], ['Thu', 'Thursday'], ['Fri', 'Friday'], ['Sat', 'Saturday']].map(([abbr, full]) => (
                    <div key={abbr} role="columnheader" aria-label={full} className="text-center text-sm font-semibold text-[#a1a1aa] py-1.5">
                        {abbr}
                    </div>
                ))}
            </div>

            {/* Calendar Grid */}
            <div
                role="grid"
                aria-label="Calendar"
                data-week-rows={weekRowCount}
                className={`grid grid-cols-7 ${gridRowsClass} gap-2 flex-1 min-h-0`}
                style={{ gridTemplateRows: `repeat(${weekRowCount}, minmax(0, 1fr))` }}
            >
                {calendarDays.map((day) => {
                    const dateKey = format(day, 'yyyy-MM-dd');
                    const events = eventsByDay.get(dateKey) ?? [];
                    const isCurrentMonth = isSameMonth(day, monthStart);
                    const isTodayDate = isToday(day);
                    const isSelected = selectedDate === dateKey;
                    const dayFullLabel = format(day, 'EEEE, MMMM d, yyyy');

                    return (
                        <div
                            key={dateKey}
                            role="gridcell"
                            tabIndex={0}
                            aria-label={`${dayFullLabel}${events.length > 0 ? `, ${events.length} event${events.length === 1 ? '' : 's'}` : ''}. Click or press Enter to add schedule item`}
                            data-date={dateKey}
                            onClick={(e) => handleOpenDatePopover(dateKey, e.currentTarget)}
                            onKeyDown={(e) => {
                                if (e.target !== e.currentTarget) return;
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleOpenDatePopover(dateKey, e.currentTarget);
                                }
                            }}
                            className={`
                group relative flex flex-col p-2 rounded-xl border transition-all overflow-hidden cursor-pointer
                focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-1 focus:ring-offset-[#09090b]
                ${isCurrentMonth ? 'liquid-glass border-[#27272a] hover:border-[#3f3f46]' : 'liquid-glass border-[#27272a]/70 text-[#a1a1aa] opacity-65 hover:opacity-90'}
                ${isTodayDate ? 'ring-2 ring-[#dc2626] ring-offset-2 ring-offset-[#09090b]' : ''}
                ${isSelected ? 'border-[#dc2626] bg-[#dc2626]/5' : ''}
              `}
                        >
                            <div className="flex items-center justify-between mb-1">
                                <span className={`text-sm font-semibold ${isTodayDate ? 'text-accent-text' : isCurrentMonth ? 'text-[#f4f4f5]' : 'text-[#a1a1aa]'}`}>
                                    {format(day, 'd')}
                                </span>
                                <span
                                    aria-hidden="true"
                                    className="material-symbols-outlined text-xs text-[#71717a] opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity"
                                >
                                    add
                                </span>
                            </div>

                            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1 min-h-0">
                                {events.map((event) => {
                                    const style = EVENT_TYPE_STYLES[event.type];
                                    return (
                                        <button
                                            key={event.id}
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onEdit(event.application);
                                            }}
                                            className={`
                      w-full text-left px-2 py-0.5 rounded text-xs font-medium truncate transition-colors block
                      ${style.chipClass}
                    `}
                                            title={event.title}
                                        >
                                            {event.title}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Quick Date Action Popover */}
            {selectedDate && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
                    onClick={closePopover}
                >
                    <div
                        ref={popoverRef}
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Schedule actions for ${selectedDateLabel}`}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-md liquid-glass-modal-content rounded-2xl border border-[#27272a] p-5 shadow-2xl space-y-4"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <p className="text-xs uppercase tracking-wider text-[#a1a1aa] font-semibold">
                                    Quick Schedule Action
                                </p>
                                <h3 className="text-lg font-bold text-[#f4f4f5] mt-0.5">
                                    {selectedDateLabel}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={closePopover}
                                aria-label="Close schedule action popover"
                                className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                            >
                                <span className="material-symbols-outlined text-lg" aria-hidden="true">close</span>
                            </button>
                        </div>

                        {onCreateApplication && (
                            <button
                                type="button"
                                onClick={handleCreateApplicationForSelectedDate}
                                className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white font-medium text-sm transition-colors"
                            >
                                <span className="flex items-center gap-2">
                                    <span className="material-symbols-outlined text-lg" aria-hidden="true">add_circle</span>
                                    New Application with Deadline
                                </span>
                                <span className="text-xs opacity-90">{selectedDate}</span>
                            </button>
                        )}

                        {onAddReminder && (
                            <div className="border-t border-[#27272a] pt-4">
                                <h4 className="text-sm font-semibold text-[#f4f4f5] mb-2">
                                    Add Reminder to Existing Application
                                </h4>
                                {applications.length === 0 ? (
                                    <p className="text-xs text-[#a1a1aa]">
                                        Create an application first to attach a reminder on this date.
                                    </p>
                                ) : (
                                    <form onSubmit={handleReminderSubmit} className="space-y-3">
                                        <div>
                                            <label
                                                htmlFor="calendar-reminder-app"
                                                className="block text-xs font-medium text-[#a1a1aa] mb-1"
                                            >
                                                Application
                                            </label>
                                            <select
                                                id="calendar-reminder-app"
                                                value={reminderAppId}
                                                onChange={(e) => setReminderAppId(e.target.value)}
                                                className="w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                                            >
                                                {applications.map(app => (
                                                    <option key={app.id} value={app.id} className="bg-[#18181b]">
                                                        {app.universityName} — {app.programName}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label
                                                htmlFor="calendar-reminder-text"
                                                className="block text-xs font-medium text-[#a1a1aa] mb-1"
                                            >
                                                Reminder note
                                            </label>
                                            <input
                                                id="calendar-reminder-text"
                                                type="text"
                                                value={reminderText}
                                                onChange={(e) => setReminderText(e.target.value)}
                                                placeholder="e.g. Follow up with recommender"
                                                className="w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-[#f4f4f5] placeholder:text-[#71717a] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                                            />
                                        </div>
                                        <div className="flex justify-end gap-2">
                                            <button
                                                type="button"
                                                onClick={closePopover}
                                                className="px-3 py-1.5 rounded-lg border border-[#27272a] text-sm text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                                            >
                                                Cancel
                                            </button>
                                            <button
                                                type="submit"
                                                disabled={!reminderText.trim() || !reminderAppId}
                                                className="px-4 py-1.5 rounded-lg bg-[#27272a] hover:bg-[#3f3f46] text-sm font-medium text-[#f4f4f5] disabled:opacity-50 transition-colors"
                                            >
                                                Add Reminder
                                            </button>
                                        </div>
                                    </form>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default CalendarView;
