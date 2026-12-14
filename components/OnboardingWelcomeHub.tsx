import React from 'react';
import { motion } from 'framer-motion';
import { useTemplates, ApplicationTemplate } from '../hooks/useTemplates';
import { MaterialIcon } from './ApplicationFormUI';

interface OnboardingWelcomeHubProps {
  onAddFirst: () => void;
  onImport: () => void;
  onSelectTemplate: (templateId: string) => void;
  onLoadSampleData: () => void;
}

const getTemplateSummary = (template: ApplicationTemplate): string[] => {
  const details: string[] = [];
  const fee = template.defaultValues.applicationFee;
  if (typeof fee === 'number' && fee > 0) {
    details.push(`$${fee} fee`);
  }
  const docs = template.defaultValues.documents;
  if (docs) {
    const requiredCount = Object.values(docs).filter((d) => d?.required).length;
    if (requiredCount > 0) {
      details.push(`${requiredCount} required doc${requiredCount === 1 ? '' : 's'}`);
    }
  }
  const greStatus = template.defaultValues.gre?.status;
  if (greStatus && greStatus !== 'Not Applicable') {
    details.push(`GRE: ${greStatus}`);
  }
  return details;
};

const OnboardingWelcomeHub: React.FC<OnboardingWelcomeHubProps> = ({
  onAddFirst,
  onImport,
  onSelectTemplate,
  onLoadSampleData,
}) => {
  const { templates } = useTemplates();

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      aria-labelledby="welcome-hub-heading"
      className="liquid-glass-card rounded-3xl border border-[#27272a] p-6 sm:p-8 lg:p-10"
    >
      {/* Hero */}
      <div className="max-w-2xl mx-auto text-center">
        <div className="liquid-glass h-16 w-16 rounded-2xl flex items-center justify-center mx-auto mb-5 border border-[#dc2626]/20 bg-[#dc2626]/10">
          <MaterialIcon name="school" className="text-3xl text-[#dc2626]" aria-hidden="true" />
        </div>
        <h2
          id="welcome-hub-heading"
          className="text-2xl sm:text-3xl font-bold text-[#f4f4f5] tracking-tight"
        >
          Welcome to AcademiaTrack
        </h2>
        <p className="mt-2 text-sm sm:text-base text-[#a1a1aa]">
          Track applications, deadlines, faculty outreach, recommenders, and funding in one local-first workspace. Choose how you want to get started.
        </p>

        {/* Primary Action Buttons */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onAddFirst}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#dc2626] text-white rounded-xl text-sm font-semibold hover:bg-[#b91c1c] transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b]"
          >
            <MaterialIcon name="add" className="text-lg" aria-hidden="true" />
            Add Your First Application
          </button>

          <button
            type="button"
            onClick={onImport}
            className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#27272a] bg-[#18181b] text-[#f4f4f5] rounded-xl text-sm font-medium hover:bg-[#27272a] hover:border-[#3f3f46] transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b]"
          >
            <MaterialIcon name="upload_file" className="text-lg text-[#a1a1aa]" aria-hidden="true" />
            Import CSV or JSON
          </button>

          <button
            type="button"
            onClick={onLoadSampleData}
            className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#27272a] bg-[#18181b] text-[#f4f4f5] rounded-xl text-sm font-medium hover:bg-[#27272a] hover:border-[#3f3f46] transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b]"
          >
            <MaterialIcon name="auto_awesome" className="text-lg text-amber-400" aria-hidden="true" />
            Load Sample Data
          </button>
        </div>
      </div>

      {/* Starter Templates Gallery */}
      {templates.length > 0 && (
        <div className="mt-8 pt-8 border-t border-[#27272a]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 mb-4">
            <div>
              <h3 className="text-base font-semibold text-[#f4f4f5]">
                Start from a Template
              </h3>
              <p className="text-xs sm:text-sm text-[#a1a1aa]">
                Pre-fill program type, application fee, tests, and required document checklists in one click.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {templates.map((template) => {
              const summaryParts = getTemplateSummary(template);
              return (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => onSelectTemplate(template.id)}
                  aria-label={`Start application from ${template.name} template`}
                  className="group text-left p-4 rounded-2xl border border-[#27272a] bg-[#18181b]/90 hover:border-[#dc2626]/60 hover:bg-[#1f1f23] transition-all focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b] flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-[#f4f4f5] group-hover:text-white">
                        {template.name}
                      </span>
                      <span className="shrink-0 px-2 py-0.5 text-[11px] font-medium rounded-full bg-[#27272a] text-[#a1a1aa]">
                        {template.programType}
                      </span>
                    </div>
                    {template.description && (
                      <p className="mt-1.5 text-xs text-[#a1a1aa] line-clamp-2">
                        {template.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#27272a]/80">
                    <span className="text-xs text-[#a1a1aa] truncate">
                      {summaryParts.length > 0 ? summaryParts.join(' · ') : 'Custom defaults'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#dc2626] shrink-0">
                      Use
                      <MaterialIcon name="arrow_forward" className="text-sm" aria-hidden="true" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Keyboard shortcut hint */}
      <div className="mt-6 pt-5 border-t border-[#27272a]/60 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-[#a1a1aa]">
        <span className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-[#27272a] text-[#f4f4f5] font-mono text-[11px]">Ctrl+K</kbd>
          Command Palette
        </span>
        <span className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-[#27272a] text-[#f4f4f5] font-mono text-[11px]">Ctrl+Shift+C</kbd>
          Quick Capture
        </span>
        <span className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-[#27272a] text-[#f4f4f5] font-mono text-[11px]">Ctrl+Z</kbd>
          Undo Sample Data
        </span>
      </div>
    </motion.section>
  );
};

export default OnboardingWelcomeHub;
