import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { backdropVariants, modalVariants } from '../hooks/useAnimations';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { Application, ProgramType, ApplicationStatus } from '../types';
import { createDefaultApplication } from '../utils/applicationDefaults';
import { searchLocation } from '../utils/locationService';
import { parseLocalDate, startOfToday, toLocalDateString } from '../utils/dateUtils';
import { MaterialIcon } from './ApplicationFormUI';
import ConfirmationModal from './ConfirmationModal';

export const QUICK_CAPTURE_DRAFT_KEY = 'academiatrack:draft:quick-capture';

const readQuickCaptureDraft = (): string => {
    try {
        return window.sessionStorage.getItem(QUICK_CAPTURE_DRAFT_KEY) || '';
    } catch {
        return '';
    }
};

const writeQuickCaptureDraft = (value: string): void => {
    try {
        window.sessionStorage.setItem(QUICK_CAPTURE_DRAFT_KEY, value);
    } catch {
        // Ignore storage quota or restricted storage errors
    }
};

const clearQuickCaptureDraft = (): void => {
    try {
        window.sessionStorage.removeItem(QUICK_CAPTURE_DRAFT_KEY);
    } catch {
        // Ignore storage errors
    }
};

interface QuickCaptureModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (app: Application) => void;
    initialText?: string;
}

const QuickCaptureModal: React.FC<QuickCaptureModalProps> = ({ isOpen, onClose, onSave, initialText }) => {
    const [input, setInput] = useState('');
    const [isProcessing, setIsProcessing] = useState(false);
    const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
    const [hasDraft, setHasDraft] = useState(false);
    const [isHydrated, setIsHydrated] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const suppressPersistRef = useRef(false);

    const baselineText = (initialText || '').trim();
    const isDirty = input.trim() !== baselineText;

    const requestClose = useCallback(() => {
        if (isProcessing) return;
        if (isDirty) {
            setShowDiscardConfirm(true);
            return;
        }
        onClose();
    }, [isProcessing, isDirty, onClose]);

    const handleConfirmDiscard = useCallback(() => {
        suppressPersistRef.current = true;
        clearQuickCaptureDraft();
        setInput('');
        setHasDraft(false);
        setShowDiscardConfirm(false);
        onClose();
    }, [onClose]);

    const handleClearDraft = useCallback(() => {
        clearQuickCaptureDraft();
        setInput(initialText || '');
        setHasDraft(false);
        inputRef.current?.focus();
    }, [initialText]);

    useLockBodyScroll(isOpen);
    useEscapeKey(isOpen, requestClose);

    useEffect(() => {
        if (!isOpen) {
            setIsHydrated(false);
            setShowDiscardConfirm(false);
            setHasDraft(false);
            suppressPersistRef.current = false;
            return;
        }

        suppressPersistRef.current = false;
        const focusId = setTimeout(() => inputRef.current?.focus(), 100);
        if (initialText) {
            setInput(initialText);
            setHasDraft(false);
        } else {
            const savedDraft = readQuickCaptureDraft();
            if (savedDraft.trim()) {
                setInput(savedDraft);
                setHasDraft(true);
            } else {
                setInput('');
                setHasDraft(false);
            }
        }
        setIsHydrated(true);
        return () => clearTimeout(focusId);
    }, [isOpen, initialText]);

    useEffect(() => {
        if (!isOpen || !isHydrated || suppressPersistRef.current) return;
        if (input.trim() && isDirty) {
            writeQuickCaptureDraft(input);
        } else {
            clearQuickCaptureDraft();
            if (!input.trim()) {
                setHasDraft(false);
            }
        }
    }, [isOpen, isHydrated, input, isDirty]);

    const parseAndSubmit = async () => {
        if (!input.trim()) return;
        setIsProcessing(true);

        try {
            // Enhanced natural language parsing
            // Expected formats:
            // "University Name"
            // "University Name, PhD"
            // "University Name, PhD in CS"
            // "MIT, MS, Dec 15"
            // "Stanford CS PhD due Dec 1"
            // "Harvard, $75 fee, Dec 1"
            // "MIT PhD CS #dream Dec 15"

            const text = input.trim();
            let universityName = '';
            let programType = ProgramType.PhD;
            let programName = '';
            let deadline: string | null = null;
            let department = '';
            let applicationFee = 0;
            const tags: string[] = [];

            // Extract tags (words starting with #)
            const tagMatches = text.match(/#(\w+)/g);
            if (tagMatches) {
                tagMatches.forEach(tag => tags.push(tag.substring(1)));
            }

            // Remove tags from text for parsing
            let cleanText = text.replace(/#\w+/g, '').trim();

            // Try to extract fee (e.g., "$75", "$100 fee", "fee: $50")
            const feeMatches = cleanText.match(/\$(\d+)/i);
            if (feeMatches) {
                applicationFee = parseInt(feeMatches[1], 10);
                cleanText = cleanText.replace(/\$\d+/i, '').trim();
            }

            // Split by commas or common separators
            const parts = cleanText.split(/[,|]/).map(p => p.trim()).filter(Boolean);
            
            if (parts.length === 0) return;
            
            universityName = parts[0];

            // Parse remaining parts
            for (let i = 1; i < parts.length; i++) {
                const part = parts[i];
                const lowerPart = part.toLowerCase();

                // Check for program type
                if (lowerPart.includes('phd') || lowerPart.includes('doctorate') || lowerPart.includes('ph.d')) {
                    programType = ProgramType.PhD;
                } else if (lowerPart.includes('ms') || lowerPart.includes('m.s') || lowerPart.includes('master')) {
                    programType = ProgramType.Masters;
                } else if (lowerPart.includes('bachelor') || lowerPart.includes('bs') || lowerPart.includes('b.s')) {
                    programType = ProgramType.Bachelors;
                } else if (lowerPart.includes('postdoc') || lowerPart.includes('post-doc')) {
                    programType = ProgramType.Postdoc;
                }

                // Check for department/program (e.g., "in CS", "CS", "Computer Science")
                if (lowerPart.startsWith('in ')) {
                    const dept = part.substring(3);
                    programName = dept;
                    department = dept;
                } else if (part.length > 0 && !part.match(/\d/) && !lowerPart.includes('dec') && !lowerPart.includes('jan') && !lowerPart.includes('feb')) {
                    // Likely a department if it's not a date and not already set
                    if (!programName) {
                        programName = part;
                        department = part;
                    }
                }

                // Enhanced date parsing
                const isoMatch = part.match(/\b(\d{4}-\d{2}-\d{2})\b/);
                if (isoMatch) {
                    const parsed = parseLocalDate(isoMatch[1]);
                    if (parsed) {
                        deadline = toLocalDateString(parsed);
                    }
                } else {
                    const datePatterns = [
                        /\b(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|september|oct|october|nov|november|dec|december)\s+(\d{1,2})\b/i,
                        /\b(\d{1,2})\s+(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|september|oct|october|nov|november|dec|december)\b/i,
                        /\b(\d{1,2})\/(\d{1,2})\b/,
                    ];
                    const today = startOfToday();

                    for (const pattern of datePatterns) {
                        const match = part.match(pattern);
                        if (match) {
                            const dateStr = match[0];
                            // Try to parse the date in local calendar time
                            const date = new Date(`${dateStr} ${today.getFullYear()}`);
                            if (!isNaN(date.getTime())) {
                                // If date is in the past, assume next year
                                if (date < today) {
                                    date.setFullYear(date.getFullYear() + 1);
                                }
                                deadline = toLocalDateString(date);
                                break;
                            }
                        }
                    }
                }
            }

            // Try to find location
            let location = '';
            try {
                const locations = await searchLocation(universityName);
                if (locations && locations.length > 0) {
                    location = [locations[0].city, locations[0].state, locations[0].country].filter(Boolean).join(', ');
                }
            } catch (e) {
                console.error("Location lookup failed", e);
            }

            const newApp: Application = createDefaultApplication({
                id: crypto.randomUUID(),
                universityName,
                programType,
                programName: programName || 'General',
                department,
                location,
                deadline,
                applicationFee: applicationFee || 0,
                tags: tags.length > 0 ? tags : undefined,
                status: ApplicationStatus.NotStarted,
                universityRanking: '0',
                departmentRanking: '0',
            });

            suppressPersistRef.current = true;
            clearQuickCaptureDraft();
            setHasDraft(false);
            onSave(newApp);
            onClose();
        } catch (error) {
            console.error("Quick capture failed", error);
        } finally {
            setIsProcessing(false);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (showDiscardConfirm || isProcessing) return;
        if (e.key === 'Enter') {
            e.preventDefault();
            parseAndSubmit();
        }
        // Escape is handled globally by useEscapeKey.
    };

    return (
        <>
            <AnimatePresence>
                {isOpen && (
                    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
                        <motion.div
                            onClick={requestClose}
                            data-testid="quick-capture-backdrop"
                            className="fixed inset-0 liquid-glass-modal"
                            variants={backdropVariants}
                            initial="hidden"
                            animate="visible"
                            exit="exit"
                        />

                        <motion.div
                            className="relative w-full max-w-2xl"
                            variants={modalVariants}
                            initial="hidden"
                            animate="visible"
                            exit="exit"
                        >
                            <div className="liquid-glass-modal-content rounded-2xl overflow-hidden">
                                <div className="p-1 bg-gradient-to-r from-[#dc2626] via-[#b91c1c] to-[#991b1b]"></div>
                                <div className="p-6">
                                    <div className="flex items-center justify-between mb-4">
                                        <h3 className="text-lg font-semibold text-[#f4f4f5] flex items-center gap-2">
                                            <MaterialIcon name="bolt" className="text-[#dc2626]" />
                                            Quick Capture
                                        </h3>
                                        {hasDraft && (
                                            <div className="flex items-center gap-2 text-xs text-amber-200" role="status">
                                                <span>Draft restored</span>
                                                <button
                                                    type="button"
                                                    onClick={handleClearDraft}
                                                    className="rounded-full border border-amber-400/40 px-2.5 py-0.5 text-amber-100 hover:bg-amber-500/20 transition-colors"
                                                >
                                                    Clear
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    <input
                                        ref={inputRef}
                                        type="text"
                                        value={input}
                                        onChange={(e) => setInput(e.target.value)}
                                        onKeyDown={handleKeyDown}
                                        placeholder="e.g. Stanford University, PhD in CS, Dec 15"
                                        className="w-full text-xl bg-transparent border-b-2 border-[#27272a] focus:border-[#dc2626] focus:outline-none py-2 px-1 text-[#f4f4f5] placeholder:text-[#a1a1aa]/50"
                                        autoComplete="off"
                                        disabled={isProcessing}
                                        aria-label="Quick capture application details"
                                    />

                                    <div className="flex justify-between items-center mt-4 text-xs text-[#a1a1aa]">
                                        <div className="flex gap-4">
                                            <span>Hit <kbd className="font-mono bg-[#27272a] px-1 rounded border border-[#3f3f46]">Enter</kbd> to save</span>
                                            <span><kbd className="font-mono bg-[#27272a] px-1 rounded border border-[#3f3f46]">Esc</kbd> to close</span>
                                        </div>
                                        {isProcessing && (
                                            <div className="flex items-center gap-2 text-[#dc2626]">
                                                <MaterialIcon name="sync" className="text-sm animate-spin" aria-hidden />
                                                Processing...
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
            <ConfirmationModal
                isOpen={showDiscardConfirm}
                onClose={() => setShowDiscardConfirm(false)}
                onConfirm={handleConfirmDiscard}
                title="Discard quick capture?"
                message="You have unsaved text in Quick Capture. Are you sure you want to close and discard it?"
                confirmLabel="Discard"
                cancelLabel="Keep editing"
                isDanger
            />
        </>
    );
};

export default QuickCaptureModal;
