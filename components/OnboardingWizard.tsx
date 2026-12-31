import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Application,
  ApplicationStatus,
  ProgramType,
} from '../types';
import { PROGRAM_TYPE_OPTIONS } from '../constants';
import { useTemplates, ApplicationTemplate } from '../hooks/useTemplates';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { ensureApplicationDefaults } from '../utils/applicationDefaults';
import { isSampleApplication } from '../utils/sampleApplications';
import { ViewMode } from '../hooks/useViewState';
import { MaterialIcon, formInputSmClass } from './ApplicationFormUI';

interface OnboardingWizardProps {
  defaultProgramType: ProgramType;
  onSetDefaultProgramType: (type: ProgramType) => void;
  applications: Application[];
  initialViewMode: ViewMode;
  onAddApplication: (app: Application) => void;
  onOpenQuickCapture: () => void;
  onTriggerImport: () => void;
  onLoadSampleData: () => void;
  onRemoveSampleData: () => void;
  onSkip: () => void;
  onComplete: (preferredView: 'list' | 'kanban') => void;
  hasOpenChildModal?: boolean;
}

type WizardStep = 1 | 2 | 3;

const STEPS: { step: WizardStep; label: string; title: string }[] = [
  { step: 1, label: 'Defaults & Template', title: 'Configure your workspace defaults' },
  { step: 2, label: 'First Program', title: 'Add your first application' },
  { step: 3, label: 'Review & Launch', title: 'Review setup and choose your view' },
];

const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  defaultProgramType,
  onSetDefaultProgramType,
  applications,
  initialViewMode,
  onAddApplication,
  onOpenQuickCapture,
  onTriggerImport,
  onLoadSampleData,
  onRemoveSampleData,
  onSkip,
  onComplete,
  hasOpenChildModal = false,
}) => {
  const { templates, createTemplate } = useTemplates();
  const [step, setStep] = useState<WizardStep>(1);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const didMountRef = useRef(false);

  // Step 1 state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(() => {
    const match = templates.find(t => t.programType === defaultProgramType);
    return match ? match.id : '';
  });
  const [isCreatingTemplate, setIsCreatingTemplate] = useState(false);
  const [customTemplateName, setCustomTemplateName] = useState('');
  const [customTemplateFee, setCustomTemplateFee] = useState('75');
  const [customTemplateDescription, setCustomTemplateDescription] = useState('');

  // Step 2 4-field quick form state
  const selectedTemplate: ApplicationTemplate | undefined = useMemo(
    () => templates.find(t => t.id === selectedTemplateId),
    [templates, selectedTemplateId],
  );

  const [universityName, setUniversityName] = useState('');
  const [programName, setProgramName] = useState('');
  const [deadline, setDeadline] = useState('');
  const [applicationFee, setApplicationFee] = useState<string>(() =>
    selectedTemplate?.defaultValues.applicationFee !== undefined
      ? String(selectedTemplate.defaultValues.applicationFee)
      : '75'
  );
  const [formFeedback, setFormFeedback] = useState<string | null>(null);

  // Step 3 state
  const [preferredView, setPreferredView] = useState<'list' | 'kanban'>(
    initialViewMode === 'kanban' ? 'kanban' : 'list'
  );

  // Sync fee prefill when selected template changes
  useEffect(() => {
    if (selectedTemplate?.defaultValues.applicationFee !== undefined) {
      setApplicationFee(String(selectedTemplate.defaultValues.applicationFee));
    }
  }, [selectedTemplate]);

  // Move focus to step heading when navigating steps for screen-reader announcement
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  // Allow Escape to skip setup unless a child modal (Quick Capture, Confirmation, etc.) is open
  useEscapeKey(!hasOpenChildModal, onSkip);

  const hasSampleApps = useMemo(
    () => applications.some(isSampleApplication),
    [applications],
  );

  const currentStepMeta = STEPS[step - 1];

  const handleProgramTypeChange = (type: ProgramType) => {
    onSetDefaultProgramType(type);
    const matchingTemplate = templates.find(t => t.programType === type);
    if (matchingTemplate) {
      setSelectedTemplateId(matchingTemplate.id);
    }
  };

  const handleCreateCustomTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = customTemplateName.trim();
    if (!trimmedName) return;
    const fee = Math.max(0, Number(customTemplateFee) || 0);
    const newId = createTemplate(trimmedName, customTemplateDescription.trim(), {
      programType: defaultProgramType,
      applicationFee: fee,
    });
    setSelectedTemplateId(newId);
    setCustomTemplateName('');
    setCustomTemplateFee('75');
    setCustomTemplateDescription('');
    setIsCreatingTemplate(false);
  };

  const handleQuickFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const uni = universityName.trim();
    const prog = programName.trim();
    if (!uni || !prog) return;

    const fee = Math.max(0, Number(applicationFee) || 0);
    const templateDefaults = selectedTemplate?.defaultValues ?? {};

    const newApp = ensureApplicationDefaults({
      ...templateDefaults,
      id: crypto.randomUUID(),
      universityName: uni,
      programName: prog,
      programType: selectedTemplate?.programType ?? defaultProgramType,
      status: ApplicationStatus.NotStarted,
      deadline: deadline || null,
      applicationFee: fee,
    } as Application);

    onAddApplication(newApp);
    setUniversityName('');
    setProgramName('');
    setDeadline('');
    setFormFeedback(`Added ${uni} — ${prog}`);
  };

  return (
    <section
      aria-label="Workspace setup wizard"
      className="max-w-4xl mx-auto mt-2"
    >
      {/* Screen reader live announcement for step changes */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        Step {step} of 3: {currentStepMeta.title}
      </div>

      <div className="liquid-glass-card rounded-2xl border border-[#27272a] bg-[#18181b]/90 p-5 sm:p-6 shadow-xl">
        {/* Top bar: Progress indicator + Skip Setup */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#27272a]">
          <ol className="flex items-center gap-2 sm:gap-4" aria-label="Setup progress">
            {STEPS.map((item) => {
              const isCurrent = item.step === step;
              const isCompleted = item.step < step;
              return (
                <li
                  key={item.step}
                  aria-current={isCurrent ? 'step' : undefined}
                  className="flex items-center gap-2"
                >
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center transition-colors ${
                      isCurrent
                        ? 'bg-[#dc2626] text-white'
                        : isCompleted
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-[#27272a] text-[#a1a1aa]'
                    }`}
                  >
                    {isCompleted ? (
                      <MaterialIcon name="check" className="text-sm" />
                    ) : (
                      item.step
                    )}
                  </span>
                  <span
                    className={`text-xs sm:text-sm font-medium ${
                      isCurrent ? 'text-[#f4f4f5]' : 'text-[#a1a1aa]'
                    }`}
                  >
                    {item.label}
                  </span>
                </li>
              );
            })}
          </ol>

          <button
            type="button"
            onClick={onSkip}
            className="text-xs sm:text-sm font-medium text-[#a1a1aa] hover:text-[#f4f4f5] px-3 py-1.5 rounded-lg border border-transparent hover:border-[#27272a] hover:bg-[#27272a]/50 transition-colors"
          >
            Skip Setup
          </button>
        </div>

        {/* Step Heading */}
        <div className="mt-4 mb-4">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-xl font-bold text-[#f4f4f5] focus:outline-none"
          >
            {currentStepMeta.title}
          </h2>
          <p className="text-sm text-[#a1a1aa] mt-0.5">
            {step === 1 && 'Set your default degree level and pick or create a reusable application template.'}
            {step === 2 && 'Choose the fastest way to get started—you can always add or edit details later.'}
            {step === 3 && 'Everything is saved locally on your device. Pick how you want to view your applications.'}
          </p>
        </div>

        {/* Step 1: Default Program Type & Starter Template */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-[#a1a1aa] mb-2">
                Default Program Type
              </span>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Default Program Type">
                {PROGRAM_TYPE_OPTIONS.map((type) => {
                  const selected = defaultProgramType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => handleProgramTypeChange(type)}
                      className={`px-3.5 py-2 rounded-xl text-sm font-medium border transition-colors ${
                        selected
                          ? 'bg-[#dc2626] border-[#dc2626] text-white'
                          : 'bg-[#09090b] border-[#27272a] text-[#d4d4d8] hover:bg-[#27272a]'
                      }`}
                    >
                      {type}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="block text-xs font-semibold uppercase tracking-wider text-[#a1a1aa]">
                  Starter Template
                </span>
                <button
                  type="button"
                  onClick={() => setIsCreatingTemplate(prev => !prev)}
                  className="text-xs font-medium text-[#fca5a5] hover:text-white inline-flex items-center gap-1"
                >
                  <MaterialIcon name={isCreatingTemplate ? 'close' : 'add'} className="text-sm" />
                  {isCreatingTemplate ? 'Back to templates' : 'Create Custom Template'}
                </button>
              </div>

              {isCreatingTemplate ? (
                <form
                  onSubmit={handleCreateCustomTemplate}
                  className="p-4 rounded-xl border border-[#27272a] bg-[#09090b] space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="wizard-template-name" className="block text-xs text-[#a1a1aa] mb-1">
                        Template Name
                      </label>
                      <input
                        id="wizard-template-name"
                        type="text"
                        required
                        value={customTemplateName}
                        onChange={(e) => setCustomTemplateName(e.target.value)}
                        placeholder={`e.g., ${defaultProgramType} Research Track`}
                        className={formInputSmClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="wizard-template-fee" className="block text-xs text-[#a1a1aa] mb-1">
                        Default Fee ($)
                      </label>
                      <input
                        id="wizard-template-fee"
                        type="number"
                        min="0"
                        value={customTemplateFee}
                        onChange={(e) => setCustomTemplateFee(e.target.value)}
                        className={formInputSmClass}
                      />
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                    <div className="flex-1">
                      <label htmlFor="wizard-template-desc" className="block text-xs text-[#a1a1aa] mb-1">
                        Description (optional)
                      </label>
                      <input
                        id="wizard-template-desc"
                        type="text"
                        value={customTemplateDescription}
                        onChange={(e) => setCustomTemplateDescription(e.target.value)}
                        placeholder="Short note for this template"
                        className={formInputSmClass}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!customTemplateName.trim()}
                      className="px-4 py-2 bg-[#dc2626] text-white text-sm font-medium rounded-lg hover:bg-[#b91c1c] disabled:opacity-50 transition-colors"
                    >
                      Save Template
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {templates.map((template) => {
                    const isSelected = selectedTemplateId === template.id;
                    return (
                      <button
                        key={template.id}
                        type="button"
                        onClick={() => setSelectedTemplateId(template.id)}
                        aria-pressed={isSelected}
                        className={`text-left p-3 rounded-xl border transition-colors ${
                          isSelected
                            ? 'border-[#dc2626] bg-[#dc2626]/10'
                            : 'border-[#27272a] bg-[#09090b] hover:border-[#3f3f46]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[#f4f4f5] truncate">{template.name}</span>
                          {isSelected && <MaterialIcon name="check_circle" className="text-base text-accent-text shrink-0" />}
                        </div>
                        <p className="text-xs text-[#a1a1aa] mt-1 line-clamp-1">
                          {template.programType}
                          {template.defaultValues.applicationFee !== undefined ? ` · $${template.defaultValues.applicationFee} fee` : ''}
                        </p>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setSelectedTemplateId('')}
                    aria-pressed={selectedTemplateId === ''}
                    className={`text-left p-3 rounded-xl border transition-colors ${
                      selectedTemplateId === ''
                        ? 'border-[#dc2626] bg-[#dc2626]/10'
                        : 'border-[#27272a] bg-[#09090b] hover:border-[#3f3f46]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#f4f4f5]">Start Blank</span>
                      {selectedTemplateId === '' && <MaterialIcon name="check_circle" className="text-base text-accent-text shrink-0" />}
                    </div>
                    <p className="text-xs text-[#a1a1aa] mt-1">Use {defaultProgramType} without a template</p>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Step 2: 4 Entry Paths */}
        {step === 2 && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              {/* Path 1: Compact 4-field form */}
              <form
                onSubmit={handleQuickFormSubmit}
                className="md:col-span-7 p-4 rounded-xl border border-[#27272a] bg-[#09090b] space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#f4f4f5] flex items-center gap-1.5">
                    <MaterialIcon name="edit_note" className="text-base text-accent-text" />
                    Quick 4-Field Form
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-[#27272a] text-[#d4d4d8]">
                    {selectedTemplate ? selectedTemplate.name : defaultProgramType}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="wizard-university" className="block text-xs text-[#a1a1aa] mb-1">
                      University Name
                    </label>
                    <input
                      id="wizard-university"
                      type="text"
                      required
                      value={universityName}
                      onChange={(e) => setUniversityName(e.target.value)}
                      placeholder="e.g., Stanford University"
                      className={formInputSmClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="wizard-program" className="block text-xs text-[#a1a1aa] mb-1">
                      Program Name
                    </label>
                    <input
                      id="wizard-program"
                      type="text"
                      required
                      value={programName}
                      onChange={(e) => setProgramName(e.target.value)}
                      placeholder="e.g., Computer Science"
                      className={formInputSmClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="wizard-deadline" className="block text-xs text-[#a1a1aa] mb-1">
                      Deadline (optional)
                    </label>
                    <input
                      id="wizard-deadline"
                      type="date"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                      className={formInputSmClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="wizard-fee" className="block text-xs text-[#a1a1aa] mb-1">
                      Application Fee ($)
                    </label>
                    <input
                      id="wizard-fee"
                      type="number"
                      min="0"
                      value={applicationFee}
                      onChange={(e) => setApplicationFee(e.target.value)}
                      className={formInputSmClass}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-emerald-400 truncate">
                    {formFeedback || ''}
                  </span>
                  <button
                    type="submit"
                    disabled={!universityName.trim() || !programName.trim()}
                    className="px-4 py-1.5 bg-[#dc2626] text-white text-sm font-medium rounded-lg hover:bg-[#b91c1c] disabled:opacity-50 transition-colors"
                  >
                    Add Program
                  </button>
                </div>
              </form>

              {/* Paths 2, 3, 4 */}
              <div className="md:col-span-5 flex flex-col gap-2.5 justify-between">
                <button
                  type="button"
                  onClick={onOpenQuickCapture}
                  className="text-left p-3 rounded-xl border border-[#27272a] bg-[#09090b] hover:border-[#3f3f46] hover:bg-[#18181b] transition-colors flex items-center gap-3"
                >
                  <div className="w-9 h-9 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                    <MaterialIcon name="bolt" className="text-lg" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#f4f4f5]">Quick Capture</div>
                    <div className="text-xs text-[#a1a1aa] truncate">Paste a line like "MIT, PhD CS, Dec 15"</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={onTriggerImport}
                  className="text-left p-3 rounded-xl border border-[#27272a] bg-[#09090b] hover:border-[#3f3f46] hover:bg-[#18181b] transition-colors flex items-center gap-3"
                >
                  <div className="w-9 h-9 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0">
                    <MaterialIcon name="upload_file" className="text-lg" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#f4f4f5]">Import CSV or JSON</div>
                    <div className="text-xs text-[#a1a1aa] truncate">Import from a spreadsheet or backup</div>
                  </div>
                </button>

                <div className="p-3 rounded-xl border border-[#27272a] bg-[#09090b] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0">
                      <MaterialIcon name="science" className="text-lg" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#f4f4f5]">Sample Workspace</div>
                      <div className="text-xs text-[#a1a1aa] truncate">
                        {hasSampleApps ? '3 tagged sample programs loaded' : 'Try 3 removable sample programs'}
                      </div>
                    </div>
                  </div>
                  {hasSampleApps ? (
                    <button
                      type="button"
                      onClick={onRemoveSampleData}
                      className="shrink-0 px-2.5 py-1 text-xs font-medium rounded-lg border border-red-500/40 text-red-300 hover:bg-red-500/10"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onLoadSampleData}
                      className="shrink-0 px-2.5 py-1 text-xs font-medium rounded-lg border border-[#3f3f46] text-[#f4f4f5] hover:bg-[#27272a]"
                    >
                      Load Sample
                    </button>
                  )}
                </div>
              </div>
            </div>

            {applications.length > 0 && (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200">
                <span className="truncate">
                  <strong>{applications.length}</strong> application{applications.length === 1 ? '' : 's'} ready:{' '}
                  {applications.slice(0, 3).map(a => a.universityName).join(', ')}
                  {applications.length > 3 ? ` +${applications.length - 3} more` : ''}
                </span>
                <MaterialIcon name="check_circle" className="text-base text-emerald-400 shrink-0" />
              </div>
            )}
          </div>
        )}

        {/* Step 3: Summary & Starting View */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl border border-[#27272a] bg-[#09090b]">
                <div className="text-xs text-[#a1a1aa]">Default Program</div>
                <div className="text-sm font-semibold text-[#f4f4f5] mt-1">{defaultProgramType}</div>
              </div>
              <div className="p-3.5 rounded-xl border border-[#27272a] bg-[#09090b]">
                <div className="text-xs text-[#a1a1aa]">Starter Template</div>
                <div className="text-sm font-semibold text-[#f4f4f5] mt-1 truncate">
                  {selectedTemplate ? selectedTemplate.name : 'Start Blank'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-[#27272a] bg-[#09090b]">
                <div className="text-xs text-[#a1a1aa]">Applications Ready</div>
                <div className="text-sm font-semibold text-[#f4f4f5] mt-1">
                  {applications.length === 0
                    ? '0 (empty workspace)'
                    : `${applications.length} application${applications.length === 1 ? '' : 's'}`}
                </div>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-[#a1a1aa] mb-2">
                Choose Your Starting View
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Starting view">
                <button
                  type="button"
                  role="radio"
                  aria-checked={preferredView === 'list'}
                  onClick={() => setPreferredView('list')}
                  className={`text-left p-4 rounded-xl border transition-colors flex items-start gap-3 ${
                    preferredView === 'list'
                      ? 'border-[#dc2626] bg-[#dc2626]/10'
                      : 'border-[#27272a] bg-[#09090b] hover:border-[#3f3f46]'
                  }`}
                >
                  <MaterialIcon name="list" className="text-2xl text-accent-text shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-[#f4f4f5]">List View</div>
                    <p className="text-xs text-[#a1a1aa] mt-0.5">
                      Card grid with deadlines, progress bars, and dashboard summary.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={preferredView === 'kanban'}
                  onClick={() => setPreferredView('kanban')}
                  className={`text-left p-4 rounded-xl border transition-colors flex items-start gap-3 ${
                    preferredView === 'kanban'
                      ? 'border-[#dc2626] bg-[#dc2626]/10'
                      : 'border-[#27272a] bg-[#09090b] hover:border-[#3f3f46]'
                  }`}
                >
                  <MaterialIcon name="view_kanban" className="text-2xl text-accent-text shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-[#f4f4f5]">Kanban Board</div>
                    <p className="text-xs text-[#a1a1aa] mt-0.5">
                      Drag-and-drop columns grouped by application status.
                    </p>
                  </div>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Footer Navigation */}
        <div className="flex items-center justify-between pt-4 mt-5 border-t border-[#27272a]">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep(prev => (prev > 1 ? ((prev - 1) as WizardStep) : prev))}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-xl border border-[#27272a] text-[#f4f4f5] hover:bg-[#27272a] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <MaterialIcon name="arrow_back" className="text-base" />
            Back
          </button>

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep(prev => (prev < 3 ? ((prev + 1) as WizardStep) : prev))}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium rounded-xl bg-[#dc2626] text-white hover:bg-[#b91c1c] transition-colors"
            >
              Next
              <MaterialIcon name="arrow_forward" className="text-base" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onComplete(preferredView)}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium rounded-xl bg-[#dc2626] text-white hover:bg-[#b91c1c] transition-colors"
            >
              Open Workspace
              <MaterialIcon name="rocket_launch" className="text-base" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

export default OnboardingWizard;
