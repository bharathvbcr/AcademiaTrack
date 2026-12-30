import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { MaterialIcon, formCardClass } from './ApplicationFormUI';

interface HelpModalProps {
    isOpen: boolean;
    onClose: () => void;
    onRestartOnboarding?: () => void;
}

type TabId = 'getting-started' | 'features' | 'shortcuts' | 'faq';

const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose, onRestartOnboarding }) => {
    useLockBodyScroll(isOpen);
    useEscapeKey(isOpen, onClose);
    const [activeTab, setActiveTab] = useState<TabId>('getting-started');

    const tabs: { id: TabId; label: string; icon: string }[] = [
        { id: 'getting-started', label: 'Getting Started', icon: 'rocket_launch' },
        { id: 'features', label: 'Features', icon: 'auto_awesome' },
        { id: 'shortcuts', label: 'Shortcuts', icon: 'keyboard' },
        { id: 'faq', label: 'FAQ', icon: 'help' },
    ];

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 liquid-glass-modal"
                onClick={onClose}
                aria-hidden="true"
            />
            <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="relative liquid-glass-modal-content rounded-3xl w-full max-w-4xl max-h-[85vh] overflow-hidden flex flex-col"
                role="dialog"
                aria-modal="true"
                aria-labelledby="help-modal-title"
            >
                {/* Header */}
                <div className="flex items-center justify-between p-6 border-b border-[#27272a]">
                    <h2 id="help-modal-title" className="text-2xl font-bold text-[#f4f4f5] flex items-center gap-3">
                        <MaterialIcon name="help" className="text-[#dc2626]" />
                        Help & Documentation
                    </h2>
                    <button
                        onClick={onClose}
                        aria-label="Close help modal"
                        className="p-2 text-[#a1a1aa] hover:text-[#f4f4f5] rounded-full hover:bg-[#27272a] transition-colors"
                    >
                        <MaterialIcon name="close" />
                    </button>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-[#27272a] px-6">
                    {tabs.map(tab => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id)}
                            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors ${activeTab === tab.id
                                ? 'border-[#dc2626] text-[#dc2626]'
                                : 'border-transparent text-[#a1a1aa] hover:text-[#f4f4f5]'
                                }`}
                        >
                            <MaterialIcon name={tab.icon} className="text-lg" />
                            {tab.label}
                        </button>
                    ))}
                </div>

                {/* Content */}
                <div
                    className="flex-1 overflow-y-auto p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#dc2626]"
                    tabIndex={0}
                    role="region"
                    aria-label="Help documentation content"
                >
                    <AnimatePresence mode="wait">
                        {activeTab === 'getting-started' && (
                            <GettingStartedTab
                                key="getting-started"
                                onRestartOnboarding={onRestartOnboarding ? () => {
                                    onClose();
                                    onRestartOnboarding();
                                } : undefined}
                            />
                        )}
                        {activeTab === 'features' && <FeaturesTab key="features" />}
                        {activeTab === 'shortcuts' && <ShortcutsTab key="shortcuts" />}
                        {activeTab === 'faq' && <FAQTab key="faq" />}
                    </AnimatePresence>
                </div>
            </motion.div>
        </div>
    );
};

const TabContent: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        className="space-y-6"
    >
        {children}
    </motion.div>
);

const Section: React.FC<{ title: string; icon: string; children: React.ReactNode }> = ({ title, icon, children }) => (
    <div className={`${formCardClass} p-5`}>
        <h3 className="text-lg font-semibold text-[#f4f4f5] mb-3 flex items-center gap-2">
            <MaterialIcon name={icon} className="text-[#dc2626]" />
            {title}
        </h3>
        {children}
    </div>
);

const GettingStartedTab: React.FC<{ onRestartOnboarding?: () => void }> = ({ onRestartOnboarding }) => (
    <TabContent>
        <div className="text-[#a1a1aa]">
            <div className="flex items-center justify-between gap-4 mb-4">
                <div className="flex items-center gap-3">
                    <img src="./AcademiaTrack.png" alt="AcademiaTrack" className="w-12 h-12 object-contain" />
                    <p className="text-lg">Welcome to <strong className="text-[#f4f4f5]">AcademiaTrack</strong>! This application helps you manage your graduate school applications in one place.</p>
                </div>
                {onRestartOnboarding && (
                    <button
                        type="button"
                        onClick={onRestartOnboarding}
                        className="shrink-0 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl bg-[#dc2626] text-white hover:bg-[#b91c1c] transition-colors"
                    >
                        <MaterialIcon name="rocket_launch" className="text-base" />
                        Restart Onboarding
                    </button>
                )}
            </div>
        </div>

        <Section title="Quick Start" icon="play_arrow">
            <ol className="list-decimal list-inside space-y-2 text-[#a1a1aa]">
                <li><strong className="text-[#f4f4f5]">Add your first application</strong> - Click "Add New" in the header and fill in the university details.</li>
                <li><strong className="text-[#f4f4f5]">Track progress</strong> - Update status, add deadlines, and track documents.</li>
                <li><strong className="text-[#f4f4f5]">Connect with faculty</strong> - Add faculty contacts and track your outreach.</li>
                <li><strong className="text-[#f4f4f5]">View analytics</strong> - See your application dashboard with charts and insights.</li>
                <li><strong className="text-[#f4f4f5]">Switch views</strong> - Use List, Kanban, Calendar, or Budget views.</li>
            </ol>
        </Section>

        <Section title="Views" icon="view_quilt">
            <div className="grid grid-cols-2 gap-4 text-sm">
                <div className="p-3 rounded-lg border border-[#27272a] bg-[#09090b]">
                    <span className="font-medium text-[#f4f4f5]">📋 List View</span>
                    <p className="text-[#a1a1aa] mt-1">Card-based view with detailed info.</p>
                </div>
                <div className="p-3 rounded-lg border border-[#27272a] bg-[#09090b]">
                    <span className="font-medium text-[#f4f4f5]">📊 Kanban View</span>
                    <p className="text-[#a1a1aa] mt-1">Drag-and-drop status management.</p>
                </div>
                <div className="p-3 rounded-lg border border-[#27272a] bg-[#09090b]">
                    <span className="font-medium text-[#f4f4f5]">📅 Calendar View</span>
                    <p className="text-[#a1a1aa] mt-1">See deadlines in calendar format.</p>
                </div>
                <div className="p-3 rounded-lg border border-[#27272a] bg-[#09090b]">
                    <span className="font-medium text-[#f4f4f5]">💰 Budget View</span>
                    <p className="text-[#a1a1aa] mt-1">Track costs and financial offers.</p>
                </div>
            </div>
        </Section>
    </TabContent>
);

const FeaturesTab = () => (
    <TabContent>
        <div className="grid gap-4">
            <Section title="Application Management" icon="folder_open">
                <ul className="space-y-2 text-[#a1a1aa]">
                    <li>• Track unlimited applications with detailed information</li>
                    <li>• Document status tracking (CV, SOP, Transcripts, LORs)</li>
                    <li>• Custom status workflow from "Not Started" to "Attending"</li>
                    <li>• Pin important applications to keep them at the top</li>
                </ul>
            </Section>

            <Section title="Faculty Contacts" icon="people">
                <ul className="space-y-2 text-[#a1a1aa]">
                    <li>• Track faculty members you've contacted</li>
                    <li>• Log correspondence and meeting notes</li>
                    <li>• Rate research fit on a 1-10 scale</li>
                    <li>• Schedule and prepare for interviews</li>
                </ul>
            </Section>

            <Section title="Financial Tracking" icon="payments">
                <ul className="space-y-2 text-[#a1a1aa]">
                    <li>• Track application fees and test costs</li>
                    <li>• Record financial offers and stipends</li>
                    <li>• Compare accepted offers side-by-side</li>
                    <li>• Calculate cost-per-admission-chance ROI</li>
                </ul>
            </Section>

            <Section title="Data Management" icon="backup">
                <ul className="space-y-2 text-[#a1a1aa]">
                    <li>• Automatic backups to keep your data safe</li>
                    <li>• Export to JSON or CSV format</li>
                    <li>• Import from previous exports</li>
                    <li>• Local storage - your data stays on your device</li>
                </ul>
            </Section>
        </div>
    </TabContent>
);

const ShortcutsTab = () => (
    <TabContent>
        <Section title="Keyboard Shortcuts" icon="keyboard">
            <div className="space-y-3">
                {[
                    { keys: ['Ctrl', 'K'], action: 'Open command palette (Ctrl+K / Cmd+K)' },
                    { keys: ['Ctrl', 'N'], action: 'Add new application' },
                    { keys: ['Ctrl', '1'], action: 'Switch to List view' },
                    { keys: ['Ctrl', '2'], action: 'Switch to Kanban view' },
                    { keys: ['Ctrl', '3'], action: 'Switch to Calendar view' },
                    { keys: ['Ctrl', '4'], action: 'Switch to Budget view' },
                    { keys: ['Cmd'], action: 'Use command palette mode tokens: >, @, #' },
                    { keys: ['Ctrl', 'Shift', 'Q'], action: 'Open Quick Capture' },
                    { keys: ['Escape'], action: 'Close modal / Exit selection mode' },
                ].map(({ keys, action }) => (
                    <div key={action} className="flex items-center justify-between py-2 border-b border-[#27272a] last:border-0">
                        <span className="text-[#a1a1aa]">{action}</span>
                        <div className="flex gap-1">
                            {keys.map(key => (
                                <kbd
                                    key={key}
                                    className="px-2 py-1 text-sm font-mono bg-[#27272a] text-[#f4f4f5] rounded border border-[#3f3f46]"
                                >
                                    {key}
                                </kbd>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </Section>

        <Section title="Mouse Actions" icon="mouse">
            <div className="space-y-2 text-[#a1a1aa]">
                <p>• <strong className="text-[#f4f4f5]">Click</strong> on a card to edit the application</p>
                <p>• <strong className="text-[#f4f4f5]">Right-click</strong> on a card to enter selection mode</p>
                <p>• <strong className="text-[#f4f4f5]">Hover</strong> over a card to see action buttons (edit, delete, pin)</p>
                <p>• <strong className="text-[#f4f4f5]">Drag</strong> cards in Kanban view to change status</p>
            </div>
        </Section>
    </TabContent>
);

const FAQTab = () => (
    <TabContent>
        <div className="space-y-4">
            {[
                {
                    q: 'Where is my data stored?',
                    a: 'Your data is stored locally on your computer in the app\'s data directory. No data is sent to external servers.'
                },
                {
                    q: 'How do I backup my data?',
                    a: 'The app automatically creates backups. You can also export your data to JSON from the header menu for manual backup.'
                },
                {
                    q: 'Can I import data from a previous backup?',
                    a: 'Yes! Use the Import function in the header menu to import a JSON file. This will replace your current data.'
                },
                {
                    q: 'How do I pin an application?',
                    a: 'Hover over any application card and click the pin icon. Pinned applications always appear at the top of the list.'
                },
                {
                    q: 'What do the different statuses mean?',
                    a: 'Not Started → Pursuing → In Progress → Submitted → Interview → Accepted/Rejected/Waitlisted → Attending. Use "Skipping" for universities you\'ve decided not to apply to.'
                },
                {
                    q: 'How do I add financial offer details?',
                    a: 'Open an application and go to the "Financials" tab. Toggle "Received Offer" and fill in the details.'
                },
            ].map(({ q, a }) => (
                <div key={q} className="rounded-xl border border-[#27272a] bg-[#09090b] p-4">
                    <h4 className="font-medium text-[#f4f4f5] mb-2">{q}</h4>
                    <p className="text-[#a1a1aa] text-sm">{a}</p>
                </div>
            ))}
        </div>
    </TabContent>
);

export default HelpModal;
