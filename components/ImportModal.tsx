import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { backdropVariants, modalVariants } from '../hooks/useAnimations';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { Application } from '../types';
import {
  buildApplicationsFromTable,
  ColumnMapping,
  Delimiter,
  detectDuplicates,
  DuplicateStrategy,
  extractSampleValues,
  IMPORTABLE_FIELDS,
  ImportMode,
  ImportTargetField,
  MAX_IMPORT_BYTES,
  parseDelimitedText,
  parseJsonImport,
  suggestColumnMapping,
} from '../utils/importParser';
import {
  MaterialIcon,
  formCardMutedClass,
  formIconBtnClass,
  formInputSmClass,
  formMutedTextClass,
  formPrimaryBtnClass,
  formSecondaryBtnClass,
} from './ApplicationFormUI';

export interface ImportConfirmPayload {
  applications: Application[];
  mode: ImportMode;
  duplicateStrategy: DuplicateStrategy;
  sourceFormat: 'tabular' | 'json';
  mappedFields?: Set<ImportTargetField>;
  skippedRows: number;
}

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingApplications: Application[];
  onConfirmImport: (payload: ImportConfirmPayload) => void;
}

type WizardStep = 'source' | 'mapping' | 'preview';
type SourceTab = 'file' | 'paste';

const DELIMITER_LABELS: Record<Delimiter, string> = {
  ',': 'Comma (,)',
  '\t': 'Tab (TSV)',
  ';': 'Semicolon (;)',
};

const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  onClose,
  existingApplications,
  onConfirmImport,
}) => {
  useLockBodyScroll(isOpen);
  useEscapeKey(isOpen, onClose);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<WizardStep>('source');
  const [sourceTab, setSourceTab] = useState<SourceTab>('file');
  const [isDragging, setIsDragging] = useState(false);
  const [sourceName, setSourceName] = useState<string>('');
  const [sourceFormat, setSourceFormat] = useState<'tabular' | 'json'>('tabular');
  const [rawText, setRawText] = useState<string>('');
  const [pastedText, setPastedText] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  // Tabular state
  const [delimiter, setDelimiter] = useState<Delimiter>(',');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({});

  // JSON parsed state
  const [jsonApps, setJsonApps] = useState<Application[]>([]);
  const [jsonSkippedRows, setJsonSkippedRows] = useState<number>(0);

  // Preview / confirmation options
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>('skip');

  const fieldsByCategory = useMemo(() => {
    const groups: Record<string, typeof IMPORTABLE_FIELDS> = {};
    for (const field of IMPORTABLE_FIELDS) {
      if (!groups[field.category]) {
        groups[field.category] = [];
      }
      groups[field.category].push(field);
    }
    return groups;
  }, []);

  const resetState = () => {
    setStep('source');
    setSourceTab('file');
    setIsDragging(false);
    setSourceName('');
    setSourceFormat('tabular');
    setRawText('');
    setPastedText('');
    setError(null);
    setDelimiter(',');
    setHeaders([]);
    setRows([]);
    setColumnMapping({});
    setJsonApps([]);
    setJsonSkippedRows(0);
    setImportMode('merge');
    setDuplicateStrategy('skip');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const processRawContent = (text: string, filename: string, hintFormat?: 'json' | 'tabular') => {
    setError(null);

    const byteSize = new Blob([text]).size;
    if (byteSize > MAX_IMPORT_BYTES) {
      setError(
        `Input is too large. Maximum size is 10MB. Your input is ${(byteSize / 1024 / 1024).toFixed(2)}MB.`
      );
      return;
    }

    const trimmed = text.trim();
    if (!trimmed) {
      setError('Input is empty. Please upload a file or paste CSV, TSV, or JSON data.');
      return;
    }

    const isJson =
      hintFormat === 'json' ||
      filename.toLowerCase().endsWith('.json') ||
      (!hintFormat && (trimmed.startsWith('[') || trimmed.startsWith('{')));

    if (isJson) {
      try {
        const { applications, skippedRows } = parseJsonImport(text);
        setSourceFormat('json');
        setSourceName(filename || 'Pasted JSON');
        setRawText(text);
        setJsonApps(applications);
        setJsonSkippedRows(skippedRows);
        setImportMode('merge');
        setDuplicateStrategy('skip');
        setStep('preview');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to parse JSON input.');
      }
      return;
    }

    // Tabular (CSV / TSV)
    const explicitDelim: Delimiter | undefined = filename.toLowerCase().endsWith('.tsv')
      ? '\t'
      : undefined;
    const parsed = parseDelimitedText(text, explicitDelim);

    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      setError('No data rows found. Make sure your input includes a header row and at least one data row.');
      return;
    }

    setSourceFormat('tabular');
    setSourceName(filename || 'Pasted table');
    setRawText(text);
    setDelimiter(parsed.delimiter);
    setHeaders(parsed.headers);
    setRows(parsed.rows);
    setColumnMapping(suggestColumnMapping(parsed.headers));
    setImportMode('merge');
    setDuplicateStrategy('skip');
    setStep('mapping');
  };

  const handleFileSelected = (file: File) => {
    setError(null);
    if (file.size > MAX_IMPORT_BYTES) {
      setError(
        `File is too large. Maximum size is 10MB. Your file is ${(file.size / 1024 / 1024).toFixed(2)}MB.`
      );
      return;
    }

    const lowerName = file.name.toLowerCase();
    const hintFormat = lowerName.endsWith('.json')
      ? 'json'
      : lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')
        ? 'tabular'
        : undefined;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = typeof event.target?.result === 'string' ? event.target.result : '';
      processRawContent(content, file.name, hintFormat);
    };
    reader.onerror = () => {
      setError('Failed to read file. Please try again.');
    };
    reader.readAsText(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileSelected(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFileSelected(file);
    }
  };

  const handleDelimiterChange = (nextDelimiter: Delimiter) => {
    const parsed = parseDelimitedText(rawText, nextDelimiter);
    setDelimiter(nextDelimiter);
    setHeaders(parsed.headers);
    setRows(parsed.rows);
    setColumnMapping(suggestColumnMapping(parsed.headers));
  };

  const handleColumnMappingChange = (colIndex: number, target: ImportTargetField | '') => {
    setColumnMapping(prev => ({
      ...prev,
      [colIndex]: target,
    }));
  };

  const hasUniversityMapping = useMemo(
    () => Object.values(columnMapping).includes('universityName'),
    [columnMapping]
  );

  const mappedFieldSet = useMemo(() => {
    const set = new Set<ImportTargetField>();
    Object.values(columnMapping).forEach(v => {
      if (v) set.add(v);
    });
    return set;
  }, [columnMapping]);

  const tabularBuild = useMemo(() => {
    if (sourceFormat !== 'tabular' || rows.length === 0) {
      return { applications: [] as Application[], skippedRows: 0 };
    }
    return buildApplicationsFromTable(rows, columnMapping);
  }, [sourceFormat, rows, columnMapping]);

  const previewApplications = sourceFormat === 'json' ? jsonApps : tabularBuild.applications;
  const skippedRowCount = sourceFormat === 'json' ? jsonSkippedRows : tabularBuild.skippedRows;

  const duplicateAnalysis = useMemo(
    () => detectDuplicates(previewApplications, existingApplications, sourceFormat === 'json'),
    [previewApplications, existingApplications, sourceFormat]
  );

  const effectiveImportCount = useMemo(() => {
    if (importMode === 'replace') return previewApplications.length;
    if (duplicateStrategy === 'skip') return duplicateAnalysis.uniqueCount;
    return previewApplications.length;
  }, [importMode, duplicateStrategy, previewApplications.length, duplicateAnalysis.uniqueCount]);

  const handleConfirm = () => {
    if (previewApplications.length === 0) return;
    onConfirmImport({
      applications: previewApplications,
      mode: importMode,
      duplicateStrategy,
      sourceFormat,
      mappedFields: sourceFormat === 'tabular' ? mappedFieldSet : undefined,
      skippedRows: skippedRowCount,
    });
    handleClose();
  };

  if (!isOpen) return null;

  const steps: Array<{ id: WizardStep; label: string; number: number }> = [
    { id: 'source', label: 'Upload / Paste', number: 1 },
    { id: 'mapping', label: 'Map Columns', number: 2 },
    { id: 'preview', label: 'Preview & Confirm', number: 3 },
  ];

  const stepIndex = steps.findIndex(s => s.id === step);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="import-modal-title">
        <motion.div
          onClick={handleClose}
          className="fixed inset-0 liquid-glass-modal"
          variants={backdropVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
        />

        <motion.div
          className="relative liquid-glass-modal-content rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col"
          variants={modalVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="p-6 border-b border-[#27272a]">
            <div className="flex items-center justify-between">
              <div>
                <h2 id="import-modal-title" className="text-2xl font-bold text-[#f4f4f5]">
                  Import Applications
                </h2>
                <p className={`text-sm ${formMutedTextClass} mt-1`}>
                  Migrate from spreadsheets (CSV, TSV) or restore a JSON backup
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                className={formIconBtnClass}
                aria-label="Close import modal"
                title="Close"
              >
                <MaterialIcon name="close" className="text-xl" />
              </button>
            </div>

            {/* Stepper */}
            <div className="flex items-center gap-2 mt-4">
              {steps.map((s, idx) => {
                const isSkipped = s.id === 'mapping' && sourceFormat === 'json' && step === 'preview';
                const isActive = s.id === step;
                const isDone = idx < stepIndex && !isSkipped;

                return (
                  <React.Fragment key={s.id}>
                    <div
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        isActive
                          ? 'bg-[#dc2626]/15 text-[#fca5a5] border border-[#dc2626]/40'
                          : isDone
                            ? 'bg-[#27272a] text-[#f4f4f5]'
                            : 'text-text-muted'
                      }`}
                    >
                      <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#27272a] text-[10px]">
                        {isDone ? '✓' : s.number}
                      </span>
                      <span>{s.label}</span>
                      {isSkipped && <span className="text-[10px] text-text-muted">(Auto)</span>}
                    </div>
                    {idx < steps.length - 1 && (
                      <div className="flex-1 h-px bg-[#27272a]" />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {error && (
              <div
                role="alert"
                className="p-4 rounded-xl border border-red-500/40 bg-red-950/30 text-sm text-red-200 flex items-start gap-3"
              >
                <MaterialIcon name="error" className="text-lg text-red-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* STEP 1: SOURCE */}
            {step === 'source' && (
              <div className="space-y-4">
                <div className="inline-flex rounded-lg border border-[#27272a] bg-[#09090b] p-1">
                  <button
                    type="button"
                    onClick={() => { setSourceTab('file'); setError(null); }}
                    className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                      sourceTab === 'file'
                        ? 'bg-[#27272a] text-[#f4f4f5]'
                        : 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                    }`}
                  >
                    Upload File
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSourceTab('paste'); setError(null); }}
                    className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                      sourceTab === 'paste'
                        ? 'bg-[#27272a] text-[#f4f4f5]'
                        : 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                    }`}
                  >
                    Paste Text
                  </button>
                </div>

                {sourceTab === 'file' ? (
                  <div
                    onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`border-2 border-dashed rounded-2xl p-10 text-center transition-colors ${
                      isDragging
                        ? 'border-[#dc2626] bg-[#dc2626]/10'
                        : 'border-[#27272a] bg-[#09090b]/60 hover:border-[#3f3f46]'
                    }`}
                  >
                    <div className="w-14 h-14 rounded-full bg-[#18181b] border border-[#27272a] flex items-center justify-center mx-auto mb-4">
                      <MaterialIcon name="upload_file" className="text-3xl text-accent-text" />
                    </div>
                    <h3 className="text-base font-semibold text-[#f4f4f5] mb-1">
                      Drop your CSV, TSV, or JSON file here
                    </h3>
                    <p className="text-sm text-[#a1a1aa] mb-5">
                      Supports custom spreadsheet headers, quoted multiline notes, and JSON backups up to 10 MB.
                    </p>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className={formPrimaryBtnClass}
                    >
                      Choose File
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.tsv,.json,text/csv,text/tab-separated-values,application/json"
                      onChange={handleFileInputChange}
                      className="hidden"
                      aria-label="Choose import file"
                    />
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label htmlFor="import-paste-textarea" className="block text-sm font-medium text-[#a1a1aa]">
                      Paste CSV, TSV (copied from Google Sheets / Excel / Notion), or JSON backup data
                    </label>
                    <textarea
                      id="import-paste-textarea"
                      rows={10}
                      value={pastedText}
                      onChange={(e) => setPastedText(e.target.value)}
                      placeholder={'School,Due,Status,Notes\nMIT,2026-12-15,Not Started,"Interested in AI lab\nFollow up with Prof. Smith"'}
                      className="w-full px-3 py-2.5 text-sm font-mono bg-[#09090b] border border-[#27272a] rounded-xl text-[#f4f4f5] placeholder:text-[#52525b] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => processRawContent(pastedText, 'Pasted data')}
                        disabled={!pastedText.trim()}
                        className={formPrimaryBtnClass}
                      >
                        Parse Pasted Data
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* STEP 2: COLUMN MAPPING (CSV/TSV) */}
            {step === 'mapping' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-[#27272a] bg-[#09090b]">
                  <div className="text-sm text-[#f4f4f5]">
                    <span className="font-semibold">{sourceName}</span>
                    <span className="text-[#a1a1aa] ml-2">
                      · {headers.length} column{headers.length === 1 ? '' : 's'} · {rows.length} row{rows.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="import-delimiter-select" className="text-xs font-medium text-[#a1a1aa]">
                      Delimiter:
                    </label>
                    <select
                      id="import-delimiter-select"
                      value={delimiter}
                      onChange={(e) => handleDelimiterChange(e.target.value as Delimiter)}
                      className="px-2.5 py-1 text-xs bg-[#18181b] border border-[#27272a] rounded-lg text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                    >
                      {(['comma', 'tab', 'semicolon'] as const).map((key) => {
                        const val: Delimiter = key === 'comma' ? ',' : key === 'tab' ? '\t' : ';';
                        return (
                          <option key={key} value={val} className="bg-[#18181b]">
                            {DELIMITER_LABELS[val]}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>

                {!hasUniversityMapping && (
                  <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-950/20 text-sm text-amber-200 flex items-center gap-2">
                    <MaterialIcon name="warning" className="text-lg text-amber-400" />
                    <span>Map at least one column to <strong>University Name</strong> to continue. Program Name is optional and will default cleanly.</span>
                  </div>
                )}

                <div className="border border-[#27272a] rounded-xl overflow-hidden">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#09090b] border-b border-[#27272a] text-xs uppercase tracking-wider text-[#a1a1aa]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Source Column</th>
                        <th className="px-4 py-3 font-semibold">Sample Values</th>
                        <th className="px-4 py-3 font-semibold w-64">Map to Field</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#27272a]">
                      {headers.map((header, colIndex) => {
                        const samples = extractSampleValues(rows, colIndex, 3);
                        const currentTarget = columnMapping[colIndex] ?? '';
                        const displayHeader = header || `Column ${colIndex + 1}`;

                        return (
                          <tr key={`${colIndex}-${header}`} className="bg-[#18181b]/40 hover:bg-[#27272a]/30">
                            <td className="px-4 py-3 font-medium text-[#f4f4f5] align-top">
                              {displayHeader}
                            </td>
                            <td className="px-4 py-3 text-xs text-[#a1a1aa] align-top">
                              {samples.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {samples.map((sample, sIdx) => (
                                    <span
                                      key={sIdx}
                                      title={sample}
                                      className="inline-block max-w-[200px] truncate px-2 py-0.5 rounded bg-[#09090b] border border-[#27272a] text-[#d4d4d8]"
                                    >
                                      {sample.replace(/\r?\n/g, ' ↵ ')}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="italic text-[#52525b]">No non-empty values</span>
                              )}
                            </td>
                            <td className="px-4 py-3 align-top">
                              <select
                                aria-label={`Map column ${displayHeader}`}
                                value={currentTarget}
                                onChange={(e) =>
                                  handleColumnMappingChange(colIndex, e.target.value as ImportTargetField | '')
                                }
                                className={formInputSmClass}
                              >
                                <option value="" className="bg-[#18181b]">
                                  — Ignore column —
                                </option>
                                {Object.entries(fieldsByCategory).map(([category, fields]) => (
                                  <optgroup key={category} label={category} className="bg-[#18181b]">
                                    {fields.map(field => (
                                      <option key={field.id} value={field.id} className="bg-[#18181b]">
                                        {field.label}{field.required ? ' *' : ''}
                                      </option>
                                    ))}
                                  </optgroup>
                                ))}
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* STEP 3: PREVIEW & CONFIRM */}
            {step === 'preview' && (
              <div className="space-y-5">
                {/* Import Mode Selector */}
                <div>
                  <label className="block text-sm font-semibold text-[#a1a1aa] mb-2">
                    Import Mode
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setImportMode('merge')}
                      className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                        importMode === 'merge'
                          ? 'border-[#dc2626] bg-[#dc2626]/10'
                          : 'border-[#27272a] bg-[#09090b]/60 hover:border-[#3f3f46]'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold text-sm text-[#f4f4f5]">
                        <MaterialIcon name="merge" className="text-lg text-accent-text" />
                        <span>Merge with existing</span>
                      </div>
                      <p className="text-xs text-[#a1a1aa] mt-1">
                        Keep your {existingApplications.length} existing application{existingApplications.length === 1 ? '' : 's'} and resolve duplicates.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setImportMode('replace')}
                      className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                        importMode === 'replace'
                          ? 'border-[#dc2626] bg-[#dc2626]/10'
                          : 'border-[#27272a] bg-[#09090b]/60 hover:border-[#3f3f46]'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold text-sm text-[#f4f4f5]">
                        <MaterialIcon name="swap_horiz" className="text-lg text-accent-text" />
                        <span>Replace all</span>
                      </div>
                      <p className="text-xs text-[#a1a1aa] mt-1">
                        Replace all existing data with these {previewApplications.length} application{previewApplications.length === 1 ? '' : 's'} (Undoable with Ctrl+Z).
                      </p>
                    </button>
                  </div>
                </div>

                {/* Replace All Warning */}
                {importMode === 'replace' && existingApplications.length > 0 && (
                  <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-950/20 text-sm text-amber-200 flex items-start gap-2.5">
                    <MaterialIcon name="warning" className="text-lg text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      This will replace your current {existingApplications.length} application{existingApplications.length === 1 ? '' : 's'}. You can undo the entire import in one step with <strong>Ctrl+Z</strong>.
                    </span>
                  </div>
                )}

                {/* Duplicate Detection & Resolution (Merge mode) */}
                {importMode === 'merge' && existingApplications.length > 0 && (
                  <div className={`${formCardMutedClass} p-4 space-y-3`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <MaterialIcon
                          name={duplicateAnalysis.duplicateCount > 0 ? 'content_copy' : 'check_circle'}
                          className={`text-lg ${
                            duplicateAnalysis.duplicateCount > 0 ? 'text-amber-400' : 'text-emerald-400'
                          }`}
                        />
                        <span className="text-sm font-semibold text-[#f4f4f5]">
                          {duplicateAnalysis.duplicateCount > 0
                            ? `${duplicateAnalysis.duplicateCount} duplicate${duplicateAnalysis.duplicateCount === 1 ? '' : 's'} detected (${duplicateAnalysis.uniqueCount} new)`
                            : `No duplicates detected — all ${previewApplications.length} row${previewApplications.length === 1 ? '' : 's'} are new`}
                        </span>
                      </div>
                    </div>

                    {duplicateAnalysis.duplicateCount > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {(
                          [
                            {
                              id: 'skip',
                              label: 'Skip duplicates',
                              desc: `Import ${duplicateAnalysis.uniqueCount} new, skip ${duplicateAnalysis.duplicateCount}`,
                            },
                            {
                              id: 'update',
                              label: 'Update existing',
                              desc: `Update ${duplicateAnalysis.duplicateCount}, add ${duplicateAnalysis.uniqueCount} new`,
                            },
                            {
                              id: 'keep',
                              label: 'Keep both',
                              desc: `Import all ${previewApplications.length} as separate rows`,
                            },
                          ] as const
                        ).map(opt => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setDuplicateStrategy(opt.id)}
                            className={`p-3 rounded-lg border text-left transition-all ${
                              duplicateStrategy === opt.id
                                ? 'border-[#dc2626] bg-[#dc2626]/15 text-[#f4f4f5]'
                                : 'border-[#27272a] bg-[#18181b] text-[#a1a1aa] hover:border-[#3f3f46]'
                            }`}
                          >
                            <div className="text-xs font-semibold text-[#f4f4f5]">{opt.label}</div>
                            <div className="text-[11px] text-[#a1a1aa] mt-0.5">{opt.desc}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Skipped rows notice */}
                {skippedRowCount > 0 && (
                  <p className="text-xs text-amber-300">
                    {skippedRowCount} row{skippedRowCount === 1 ? '' : 's'} without a university name will be skipped.
                  </p>
                )}

                {/* Preview Table */}
                <div className="border border-[#27272a] rounded-xl overflow-hidden">
                  <div className="overflow-x-auto max-h-72">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#09090b] border-b border-[#27272a] text-[#a1a1aa] uppercase tracking-wider sticky top-0">
                        <tr>
                          <th className="px-3 py-2.5 font-semibold">#</th>
                          <th className="px-3 py-2.5 font-semibold">University</th>
                          <th className="px-3 py-2.5 font-semibold">Program</th>
                          <th className="px-3 py-2.5 font-semibold">Status</th>
                          <th className="px-3 py-2.5 font-semibold">Deadline</th>
                          <th className="px-3 py-2.5 font-semibold">Notes</th>
                          {importMode === 'merge' && (
                            <th className="px-3 py-2.5 font-semibold">Match</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#27272a]">
                        {previewApplications.slice(0, 50).map((app, idx) => {
                          const dupMatch = duplicateAnalysis.matchesByIndex.get(idx);
                          const isDup = importMode === 'merge' && Boolean(dupMatch);

                          return (
                            <tr
                              key={`${app.id}-${idx}`}
                              className={isDup ? 'bg-amber-950/15' : 'bg-[#18181b]/40'}
                            >
                              <td className="px-3 py-2 text-text-muted">{idx + 1}</td>
                              <td className="px-3 py-2 font-medium text-[#f4f4f5]">{app.universityName}</td>
                              <td className="px-3 py-2 text-[#d4d4d8]">{app.programName}</td>
                              <td className="px-3 py-2 text-[#d4d4d8]">{app.status}</td>
                              <td className="px-3 py-2 text-[#a1a1aa]">{app.deadline || '—'}</td>
                              <td className="px-3 py-2 text-[#a1a1aa] max-w-[180px] truncate" title={app.notes}>
                                {app.notes ? app.notes.replace(/\r?\n/g, ' ↵ ') : '—'}
                              </td>
                              {importMode === 'merge' && (
                                <td className="px-3 py-2">
                                  {dupMatch ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                      Duplicate
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                      New
                                    </span>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {previewApplications.length > 50 && (
                    <div className="px-3 py-2 bg-[#09090b] border-t border-[#27272a] text-xs text-[#a1a1aa]">
                      Showing first 50 of {previewApplications.length} applications
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="p-6 border-t border-[#27272a] flex items-center justify-between gap-2">
            <div>
              {step === 'mapping' && (
                <button
                  type="button"
                  onClick={() => { setStep('source'); setError(null); }}
                  className={formSecondaryBtnClass}
                >
                  Back
                </button>
              )}
              {step === 'preview' && (
                <button
                  type="button"
                  onClick={() => {
                    setStep(sourceFormat === 'tabular' ? 'mapping' : 'source');
                    setError(null);
                  }}
                  className={formSecondaryBtnClass}
                >
                  Back
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                className={formSecondaryBtnClass}
              >
                Cancel
              </button>

              {step === 'mapping' && (
                <button
                  type="button"
                  onClick={() => setStep('preview')}
                  disabled={!hasUniversityMapping || tabularBuild.applications.length === 0}
                  className={formPrimaryBtnClass}
                >
                  Next: Preview ({tabularBuild.applications.length})
                </button>
              )}

              {step === 'preview' && (
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={effectiveImportCount === 0}
                  className={formPrimaryBtnClass}
                >
                  {importMode === 'replace'
                    ? `Replace All (${previewApplications.length})`
                    : effectiveImportCount === 0
                      ? 'All Duplicates Skipped'
                      : `Import ${effectiveImportCount} Application${effectiveImportCount === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default ImportModal;
