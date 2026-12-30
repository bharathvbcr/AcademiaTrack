import React, { useState } from 'react';
import { Application, FerpaWaiverStatus, GlobalRecommender, Recommender, RecommenderStatus } from '../types';
import { FieldSet, Input, Select, TextArea, MaterialIcon, formDashedAddClass } from './ApplicationFormUI';
import { buildRecommenderReminderMailto, getTodayIsoDate } from '../utils/recommenderUtils';

interface RecommenderSectionProps {
    appData: Omit<Application, 'id'>;
    handleRecommenderChange: (index: number, e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void;
    updateRecommenderFields?: (index: number, patch: Partial<Recommender>) => void;
    addRecommender: (globalRecommender?: GlobalRecommender) => void;
    removeRecommender: (index: number) => void;
    isRecommenderOpen: boolean[];
    setIsRecommenderOpen: React.Dispatch<React.SetStateAction<boolean[]>>;
    globalRecommenders?: GlobalRecommender[];
    onAddGlobalRecommender?: (
        recommender: Omit<GlobalRecommender, 'id' | 'applicationIds'>
    ) => GlobalRecommender;
}

const FERPA_OPTIONS: FerpaWaiverStatus[] = ['Unknown', 'Waived', 'Not Waived'];

const RecommenderSection: React.FC<RecommenderSectionProps> = ({
    appData,
    handleRecommenderChange,
    updateRecommenderFields,
    addRecommender,
    removeRecommender,
    isRecommenderOpen,
    setIsRecommenderOpen,
    globalRecommenders = [],
    onAddGlobalRecommender,
}) => {
    const [selectedDirectoryId, setSelectedDirectoryId] = useState('');

    const toggleRecommender = (index: number) => {
        setIsRecommenderOpen(prev => {
            const newState = [...prev];
            newState[index] = !newState[index];
            return newState;
        });
    };

    const linkedGlobalIds = new Set(
        (appData.recommenders || [])
            .map(r => r.globalRecommenderId)
            .filter((id): id is string => Boolean(id))
    );

    const handlePickFromDirectory = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const pickedId = e.target.value;
        setSelectedDirectoryId('');
        if (!pickedId) return;
        const found = globalRecommenders.find(g => g.id === pickedId);
        if (found) {
            addRecommender(found);
        }
    };

    const handleSaveToDirectory = (index: number, recommender: Recommender) => {
        if (!onAddGlobalRecommender || !recommender.name.trim()) return;
        const created = onAddGlobalRecommender({
            name: recommender.name.trim(),
            title: recommender.title.trim(),
            institution: '',
            email: recommender.email.trim(),
            relationship: recommender.relationship.trim(),
            notes: recommender.notes || '',
        });
        updateRecommenderFields?.(index, { globalRecommenderId: created.id });
    };

    const handleRecordReminder = (index: number) => {
        const today = getTodayIsoDate();
        if (updateRecommenderFields) {
            updateRecommenderFields(index, { lastRemindedDate: today });
        } else {
            const syntheticEvent = {
                target: { name: 'lastRemindedDate', value: today },
            } as React.ChangeEvent<HTMLInputElement>;
            handleRecommenderChange(index, syntheticEvent);
        }
    };

    return (
        <FieldSet legend="Letters of Recommendation">
            <div className="space-y-4 md:col-span-2">
                {globalRecommenders.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-xl bg-[#09090b] border border-[#27272a]">
                        <label
                            htmlFor="directory-recommender-picker"
                            className="text-xs font-medium text-[#a1a1aa] flex items-center gap-1.5 whitespace-nowrap"
                        >
                            <MaterialIcon name="contacts" className="text-base text-blue-400" />
                            Add from Directory:
                        </label>
                        <select
                            id="directory-recommender-picker"
                            aria-label="Select recommender from directory"
                            value={selectedDirectoryId}
                            onChange={handlePickFromDirectory}
                            className="flex-1 px-3 py-1.5 text-sm bg-[#18181b] border border-[#27272a] rounded-lg text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                        >
                            <option value="">Choose a saved recommender...</option>
                            {globalRecommenders.map(rec => {
                                const alreadyAdded = linkedGlobalIds.has(rec.id);
                                return (
                                    <option key={rec.id} value={rec.id} disabled={alreadyAdded}>
                                        {rec.name}
                                        {rec.title ? ` (${rec.title})` : ''}
                                        {rec.email ? ` — ${rec.email}` : ''}
                                        {alreadyAdded ? ' [Added]' : ''}
                                    </option>
                                );
                            })}
                        </select>
                    </div>
                )}

                {appData.recommenders?.map((recommender, index) => {
                    const mailtoHref = recommender.email
                        ? buildRecommenderReminderMailto({
                            email: recommender.email,
                            recommenderName: recommender.name,
                            universityName: appData.universityName,
                            programName: appData.programName,
                            deadline: appData.deadline,
                            portalLink: recommender.portalLink,
                        })
                        : null;

                    return (
                        <div key={recommender.id} className="border border-[#27272a] rounded-xl overflow-hidden">
                            <div
                                className="flex items-center justify-between p-4 bg-[#09090b] cursor-pointer hover:bg-[#27272a] transition-colors"
                                onClick={() => toggleRecommender(index)}
                            >
                                <div className="flex items-center gap-3">
                                    <div className={`p-2 rounded-full ${recommender.status === RecommenderStatus.Submitted ? 'bg-green-500/15 text-green-400' : 'bg-blue-500/15 text-blue-400'}`}>
                                        <MaterialIcon name="school" className="text-xl" />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h4 className="font-medium text-[#f4f4f5]">{recommender.name || 'New Recommender'}</h4>
                                            {recommender.globalRecommenderId && (
                                                <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30">
                                                    <MaterialIcon name="link" className="text-xs" />
                                                    Directory
                                                </span>
                                            )}
                                            {recommender.ferpaWaiver && recommender.ferpaWaiver !== 'Unknown' && (
                                                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                                                    recommender.ferpaWaiver === 'Waived'
                                                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                                        : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                                }`}>
                                                    FERPA: {recommender.ferpaWaiver}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-[#a1a1aa]">{recommender.title || 'No Title'} • {recommender.status}</p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    {mailtoHref && (
                                        <a
                                            href={mailtoHref}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleRecordReminder(index);
                                            }}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-blue-500/15 text-blue-300 hover:bg-blue-500/25 transition-colors"
                                            title="Send reminder email"
                                            aria-label={`Send reminder email to ${recommender.name || 'recommender'}`}
                                        >
                                            <MaterialIcon name="mail" className="text-sm" />
                                            Remind
                                        </a>
                                    )}
                                    <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); removeRecommender(index); }}
                                        className="p-1.5 text-[#a1a1aa] hover:text-red-400 hover:bg-red-500/10 rounded-full transition-colors"
                                        aria-label={`Remove ${recommender.name || 'recommender'}`}
                                    >
                                        <MaterialIcon name="delete" className="text-lg" />
                                    </button>
                                    <MaterialIcon name={isRecommenderOpen[index] ? 'expand_less' : 'expand_more'} className="text-[#a1a1aa]" />
                                </div>
                            </div>

                            {isRecommenderOpen[index] && (
                                <div className="p-4 bg-[#18181b] border-t border-[#27272a] space-y-4 animate-fade-in">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <Input
                                            label="Recommender Name"
                                            name="name"
                                            value={recommender.name}
                                            onChange={(e) => handleRecommenderChange(index, e)}
                                            placeholder="e.g. Prof. Jane Doe"
                                        />
                                        <Input
                                            label="Title / Position"
                                            name="title"
                                            value={recommender.title}
                                            onChange={(e) => handleRecommenderChange(index, e)}
                                            placeholder="e.g. Associate Professor"
                                        />
                                        <Input
                                            label="Email"
                                            name="email"
                                            type="email"
                                            value={recommender.email}
                                            onChange={(e) => handleRecommenderChange(index, e)}
                                            placeholder="jane.doe@university.edu"
                                        />
                                        <Input
                                            label="Relationship"
                                            name="relationship"
                                            value={recommender.relationship}
                                            onChange={(e) => handleRecommenderChange(index, e)}
                                            placeholder="e.g. Research Advisor, Course Instructor"
                                        />
                                        <Select
                                            label="Status"
                                            name="status"
                                            value={recommender.status}
                                            onChange={(e) => handleRecommenderChange(index, e)}
                                        >
                                            {Object.values(RecommenderStatus).map(status => (
                                                <option key={status} value={status}>{status}</option>
                                            ))}
                                        </Select>
                                        <Select
                                            label="FERPA Waiver"
                                            name="ferpaWaiver"
                                            value={recommender.ferpaWaiver || 'Unknown'}
                                            onChange={(e) => handleRecommenderChange(index, e)}
                                        >
                                            {FERPA_OPTIONS.map(option => (
                                                <option key={option} value={option}>{option}</option>
                                            ))}
                                        </Select>
                                        <Input
                                            label="Submission Portal Link"
                                            name="portalLink"
                                            type="url"
                                            value={recommender.portalLink || ''}
                                            onChange={(e) => handleRecommenderChange(index, e)}
                                            placeholder="https://portal.university.edu/lor"
                                        />
                                        <Input
                                            label="Date Requested"
                                            name="dateRequested"
                                            type="date"
                                            value={recommender.dateRequested || ''}
                                            onChange={(e) => handleRecommenderChange(index, e)}
                                            className="[color-scheme:light_dark]"
                                        />
                                        <Input
                                            label="Last Reminded Date"
                                            name="lastRemindedDate"
                                            type="date"
                                            value={recommender.lastRemindedDate || ''}
                                            onChange={(e) => handleRecommenderChange(index, e)}
                                            className="[color-scheme:light_dark]"
                                        />
                                        {recommender.status === RecommenderStatus.Submitted && (
                                            <Input
                                                label="Date Submitted"
                                                name="dateSubmitted"
                                                type="date"
                                                value={recommender.dateSubmitted || ''}
                                                onChange={(e) => handleRecommenderChange(index, e)}
                                                className="[color-scheme:light_dark]"
                                            />
                                        )}
                                    </div>
                                    <TextArea
                                        label="Notes"
                                        name="notes"
                                        value={recommender.notes}
                                        onChange={(e) => handleRecommenderChange(index, e)}
                                        placeholder="Any specific points to mention, or reminders sent..."
                                        rows={2}
                                    />
                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#27272a]">
                                        <div className="flex items-center gap-2">
                                            {!recommender.globalRecommenderId && onAddGlobalRecommender && (
                                                <button
                                                    type="button"
                                                    disabled={!recommender.name.trim()}
                                                    onClick={() => handleSaveToDirectory(index, recommender)}
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#27272a] bg-[#09090b] text-[#f4f4f5] hover:bg-[#27272a] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                                                >
                                                    <MaterialIcon name="person_add" className="text-sm" />
                                                    Save to Directory
                                                </button>
                                            )}
                                            {recommender.portalLink && (
                                                <a
                                                    href={recommender.portalLink}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#27272a] text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                                                >
                                                    <MaterialIcon name="open_in_new" className="text-sm" />
                                                    Open Portal
                                                </a>
                                            )}
                                        </div>
                                        {mailtoHref && (
                                            <a
                                                href={mailtoHref}
                                                onClick={() => handleRecordReminder(index)}
                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600/20 text-blue-300 border border-blue-500/30 hover:bg-blue-600/30 transition-colors"
                                            >
                                                <MaterialIcon name="send" className="text-sm" />
                                                Send Reminder Email
                                            </a>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}

                <button
                    type="button"
                    onClick={() => addRecommender()}
                    className={formDashedAddClass}
                >
                    <MaterialIcon name="add" />
                    Add New Recommender
                </button>
            </div>
        </FieldSet>
    );
};

export default RecommenderSection;
