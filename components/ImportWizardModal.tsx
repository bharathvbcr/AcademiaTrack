import React, { useState, useMemo, useRef, useCallback } from 'react';
import {
  Application,
  ApplicationStatus,
  ProgramType,
} from '../types';
import { PROGRAM_TYPE_OPTIONS, STATUS_OPTIONS } from '../constants';
import { MaterialIcon } from './ApplicationFormUI';
import { useEscapeKey } from '../hooks/useEscapeKey';
import {
  applyMappingPreset,
  autoMapHeaders,
  buildImportCommitPlan,
  ColumnMapping,
  ColumnMappingPreset,
  deleteMappingPreset,
  detectDuplicates,
  downloadErrorReportCSV,
  DuplicateResolution,
  IMPORT_FIELD_OPTIONS,
  ImportCommitPlan,
  ImportErrorRow,
  ImportFieldId,
  ImportMode,
  loadMappingPresets,
  loadSpreadsheetWorkbook,
  mapRowsToApplicationsAsync,
  parseJsonBackup,
  ReviewImportRow,
  saveMappingPreset,
  validateImportFile,
} from '../utils/importIngestion';
import { parsePortalUrls } from '../utils/portalUrlImporter';
import { sanitizeURL } from '../utils';
import type { ParsedWorkbookSheet } from '../utils/xlsParser';

export interface ImportWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingApplications: Application[];
  onCommitImport: (plan: ImportCommitPlan) => void;
}

type SourceTab = 'file' | 'urls';
type WizardStep = 'source' | 'sheet' | 'mapping' | 'review';

const FIELD_GROUPS = ['Core', 'Timeline & Fees', 'Rankings & Meta', 'Documents', 'Tests', 'People'] as const;

const ImportWizardModal: React.FC<ImportWizardModalProps> = ({
  isOpen,
  onClose,
  existingApplications,
  onCommitImport,
}) => {
  const [sourceTab, setSourceTab] = useState<SourceTab>('file');
  const [step, setStep] = useState<WizardStep>('source');

  // File / workbook state
  const [fileName, setFileName] = useState<string>('');
  const [sheets, setSheets] = useState<ParsedWorkbookSheet[]>([]);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState<number>(0);
  const [headers, setHeaders] = useState<string[]>([]);
  const [dataRows, setDataRows] = useState<string[][]>([]);
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({});

  // Mapping presets
  const [presets, setPresets] = useState<ColumnMappingPreset[]>(() => loadMappingPresets());
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [newPresetName, setNewPresetName] = useState<string>('');

  // Portal URLs state
  const [urlInput, setUrlInput] = useState<string>('');

  // Review state
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [reviewRows, setReviewRows] = useState<ReviewImportRow[]>([]);
  const [errorRows, setErrorRows] = useState<ImportErrorRow[]>([]);
  const [detectedJsonVersion, setDetectedJsonVersion] = useState<number | null>(null);

  // UI feedback
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [progressText, setProgressText] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const resetWizard = useCallback(() => {
    setStep('source');
    setFileName('');
    setSheets([]);
    setSelectedSheetIndex(0);
    setHeaders([]);
    setDataRows([]);
    setColumnMapping({});
    setSelectedPresetId('');
    setNewPresetName('');
    setUrlInput('');
    setImportMode('merge');
    setReviewRows([]);
    setErrorRows([]);
    setDetectedJsonVersion(null);
    setIsLoading(false);
    setProgressText('');
    setErrorMessage(null);
    setIsDragging(false);
  }, []);

  const handleClose = useCallback(() => {
    resetWizard();
    onClose();
  }, [onClose, resetWizard]);

  useEscapeKey(isOpen, handleClose);

  const prepareSheetForMapping = useCallback((sheet: ParsedWorkbookSheet) => {
    if (sheet.rows.length < 2) {
      setErrorMessage(`Sheet "${sheet.name}" needs a header row and at least one data row.`);
      return;
    }
    const [headerRow, ...bodyRows] = sheet.rows;
    setHeaders(headerRow);
    setDataRows(bodyRows);
    setColumnMapping(autoMapHeaders(headerRow));
    setSelectedPresetId('');
    setErrorMessage(null);
    setStep('mapping');
  }, []);

  const processSelectedFile = useCallback(async (file: File) => {
    setErrorMessage(null);
    const validation = validateImportFile(file);
    if (!validation.valid) {
      setErrorMessage(validation.error || 'Unsupported file.');
      return;
    }

    setFileName(file.name);
    setIsLoading(true);
    setProgressText(`Reading ${file.name}...`);

    try {
      if (validation.extension === '.json') {
        const text = await file.text();
        const result = parseJsonBackup(text);
        if (result.valid.length === 0 && result.skipped.length === 0) {
          throw new Error('This JSON backup contains no applications.');
        }
        const detected = detectDuplicates(result.valid, existingApplications);
        setDetectedJsonVersion(result.detectedVersion);
        setReviewRows(detected);
        setErrorRows(result.skipped);
        setImportMode('merge');
        setStep('review');
      } else {
        const parsedSheets = await loadSpreadsheetWorkbook(file, file.name);
        const nonEmptySheets = parsedSheets.filter(s => s.rows.length > 0);
        if (nonEmptySheets.length === 0) {
          throw new Error('No data rows were found in this file.');
        }

        setSheets(nonEmptySheets);
        setSelectedSheetIndex(0);
        setDetectedJsonVersion(null);

        if (nonEmptySheets.length > 1) {
          setStep('sheet');
        } else {
          prepareSheetForMapping(nonEmptySheets[0]);
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to parse file.');
    } finally {
      setIsLoading(false);
      setProgressText('');
    }
  }, [existingApplications, prepareSheetForMapping]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
  };

  const handleParsePortalUrls = async () => {
    setErrorMessage(null);
    if (!urlInput.trim()) {
      setErrorMessage('Paste at least one admissions portal URL (one per line).');
      return;
    }

    setIsLoading(true);
    setProgressText('Parsing portal URLs offline...');
    try {
      const { drafts, skipped } = await parsePortalUrls(urlInput);
      if (drafts.length === 0 && skipped.length === 0) {
        setErrorMessage('No URLs found. Paste one URL per line.');
        return;
      }

      const mapped = drafts.map(d => ({
        rowNumber: d.lineNumber,
        application: d.application,
        mappedFields: [] as ImportFieldId[],
        warnings: d.warnings,
        rawData: d.rawUrl,
      }));

      const errors: ImportErrorRow[] = skipped.map(s => ({
        rowNumber: s.lineNumber,
        severity: 'warning',
        reason: s.reason,
        rawData: s.rawUrl,
      }));

      setFileName('Portal URLs');
      setDetectedJsonVersion(null);
      setReviewRows(detectDuplicates(mapped, existingApplications));
      setErrorRows(errors);
      setImportMode('merge');
      setStep('review');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to parse portal URLs.');
    } finally {
      setIsLoading(false);
      setProgressText('');
    }
  };

  const handleContinueFromMapping = async () => {
    const hasUniversity = Object.values(columnMapping).includes('universityName');
    if (!hasUniversity) {
      setErrorMessage('Please map at least one column to "University Name" before continuing.');
      return;
    }

    setErrorMessage(null);
    setIsLoading(true);
    setProgressText(`Mapping ${dataRows.length} rows...`);

    try {
      const { valid, skipped } = await mapRowsToApplicationsAsync(
        dataRows,
        columnMapping,
        250,
        (processed, total) => setProgressText(`Mapping rows (${processed}/${total})...`)
      );
      setReviewRows(detectDuplicates(valid, existingApplications));
      setErrorRows(skipped);
      setStep('review');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to map rows.');
    } finally {
      setIsLoading(false);
      setProgressText('');
    }
  };

  const handleSavePreset = () => {
    if (!newPresetName.trim()) return;
    const updated = saveMappingPreset(newPresetName, headers, columnMapping);
    setPresets(updated);
    setNewPresetName('');
  };

  const handleLoadPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const preset = presets.find(p => p.id === presetId);
    if (preset) {
      setColumnMapping(applyMappingPreset(headers, preset));
    }
  };

  const handleDeletePreset = (presetId: string) => {
    const updated = deleteMappingPreset(presetId);
    setPresets(updated);
    if (selectedPresetId === presetId) setSelectedPresetId('');
  };

  const updateRowField = <K extends keyof Application>(
    rowIndex: number,
    field: K,
    value: Application[K]
  ) => {
    setReviewRows(prev =>
      prev.map((row, idx) =>
        idx === rowIndex
          ? {
              ...row,
              application: {
                ...row.application,
                [field]: value,
              },
            }
          : row
      )
    );
  };

  const updateRowResolution = (rowIndex: number, resolution: DuplicateResolution) => {
    setReviewRows(prev =>
      prev.map((row, idx) => (idx === rowIndex ? { ...row, resolution } : row))
    );
  };

  const setAllDuplicateResolutions = (resolution: DuplicateResolution) => {
    setReviewRows(prev =>
      prev.map(row => (row.duplicateOf ? { ...row, resolution } : row))
    );
  };

  const commitPlan = useMemo(
    () => buildImportCommitPlan(reviewRows, importMode, errorRows.length),
    [reviewRows, importMode, errorRows.length]
  );

  const duplicateCount = useMemo(
    () => reviewRows.filter(r => Boolean(r.duplicateOf)).length,
    [reviewRows]
  );

  const fullErrorReport = useMemo<ImportErrorRow[]>(() => {
    const list: ImportErrorRow[] = [...errorRows];
    if (importMode === 'merge') {
      reviewRows.forEach(row => {
        if (row.duplicateOf && row.resolution === 'skip') {
          list.push({
            rowNumber: row.rowNumber,
            severity: 'warning',
            reason: `Skipped duplicate of "${row.duplicateOf.universityName}${row.duplicateOf.programName ? ` — ${row.duplicateOf.programName}` : ''}"`,
            rawData: row.rawData,
          });
        }
      });
    }
    return list.sort((a, b) => a.rowNumber - b.rowNumber);
  }, [errorRows, importMode, reviewRows]);

  const handleCommit = () => {
    // Sanitize any edited portalLink values before committing
    const sanitizedPlan: ImportCommitPlan = {
      ...commitPlan,
      toInsert: commitPlan.toInsert.map(app => ({
        ...app,
        portalLink: app.portalLink ? sanitizeURL(app.portalLink) : '',
      })),
      toUpdate: commitPlan.toUpdate.map(app => ({
        ...app,
        portalLink: app.portalLink ? sanitizeURL(app.portalLink) : '',
      })),
    };
    onCommitImport(sanitizedPlan);
    handleClose();
  };

  if (!isOpen) return null;

  const canCommit =
    commitPlan.toInsert.length > 0 || commitPlan.toUpdate.length > 0;

  const stepLabels: { id: WizardStep; label: string }[] =
    sourceTab === 'urls' || detectedJsonVersion !== null
      ? [
          { id: 'source', label: '1. Source' },
          { id: 'review', label: '2. Review & Import' },
        ]
      : sheets.length > 1
        ? [
            { id: 'source', label: '1. Source' },
            { id: 'sheet', label: '2. Select Sheet' },
            { id: 'mapping', label: '3. Map Columns' },
            { id: 'review', label: '4. Review & Import' },
          ]
        : [
            { id: 'source', label: '1. Source' },
            { id: 'mapping', label: '2. Map Columns' },
            { id: 'review', label: '3. Review & Import' },
          ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center liquid-glass-modal p-4"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import Applications Wizard"
        className="liquid-glass-modal-content rounded-2xl border border-[#27272a] bg-[#09090b] text-[#f4f4f5] w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#27272a] bg-[#18181b]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#dc2626]/15 border border-[#dc2626]/30 flex items-center justify-center text-[#dc2626]">
              <MaterialIcon name="upload_file" className="text-xl" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#f4f4f5]">Import Wizard</h2>
              <p className="text-xs text-[#a1a1aa]">
                Import Excel workbooks (.xlsx, .xls), CSV/TSV, JSON backups, or batch admissions portal URLs
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close import wizard"
            className="p-2 rounded-lg text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
          >
            <MaterialIcon name="close" className="text-xl" />
          </button>
        </div>

        {/* Stepper */}
        <div className="px-6 py-3 border-b border-[#27272a] bg-[#09090b] flex items-center gap-2 overflow-x-auto">
          {stepLabels.map((item, idx) => {
            const isActive = item.id === step;
            const currentIdx = stepLabels.findIndex(s => s.id === step);
            const isDone = idx < currentIdx;
            return (
              <React.Fragment key={item.id}>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap ${
                    isActive
                      ? 'bg-[#dc2626] text-white'
                      : isDone
                        ? 'bg-[#27272a] text-[#f4f4f5]'
                        : 'text-[#a1a1aa]'
                  }`}
                >
                  {item.label}
                </span>
                {idx < stepLabels.length - 1 && (
                  <MaterialIcon name="chevron_right" className="text-sm text-[#52525b]" />
                )}
              </React.Fragment>
            );
          })}
          {fileName && step !== 'source' && (
            <span className="ml-auto text-xs text-[#a1a1aa] truncate max-w-[220px]" title={fileName}>
              Source: <strong className="text-[#f4f4f5]">{fileName}</strong>
            </span>
          )}
        </div>

        {/* Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="mx-6 mt-4 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-sm flex items-start gap-2.5"
          >
            <MaterialIcon name="error" className="text-red-400 text-lg shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Loading indicator */}
        {isLoading && (
          <div className="mx-6 mt-4 px-4 py-3 rounded-xl bg-[#18181b] border border-[#27272a] text-sm text-[#f4f4f5] flex items-center gap-3">
            <span className="inline-block w-4 h-4 border-2 border-[#dc2626] border-t-transparent rounded-full animate-spin" />
            <span>{progressText || 'Processing...'}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* STEP 1: SOURCE */}
          {step === 'source' && (
            <div className="space-y-6">
              {/* Source Tabs */}
              <div className="inline-flex rounded-xl bg-[#18181b] border border-[#27272a] p-1" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceTab === 'file'}
                  onClick={() => {
                    setSourceTab('file');
                    setErrorMessage(null);
                  }}
                  className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
                    sourceTab === 'file'
                      ? 'bg-[#27272a] text-[#f4f4f5]'
                      : 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                  }`}
                >
                  <MaterialIcon name="table_chart" className="text-base" />
                  <span>Upload File</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceTab === 'urls'}
                  onClick={() => {
                    setSourceTab('urls');
                    setErrorMessage(null);
                  }}
                  className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
                    sourceTab === 'urls'
                      ? 'bg-[#27272a] text-[#f4f4f5]'
                      : 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                  }`}
                >
                  <MaterialIcon name="link" className="text-base" />
                  <span>Portal URLs</span>
                </button>
              </div>

              {sourceTab === 'file' ? (
                <div className="space-y-4">
                  <div
                    onDragOver={e => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`border-2 border-dashed rounded-2xl p-10 text-center transition-colors ${
                      isDragging
                        ? 'border-[#dc2626] bg-[#dc2626]/10'
                        : 'border-[#27272a] bg-[#18181b]/60 hover:border-[#3f3f46]'
                    }`}
                  >
                    <div className="w-14 h-14 rounded-2xl bg-[#27272a] flex items-center justify-center mx-auto mb-4 text-[#f4f4f5]">
                      <MaterialIcon name="cloud_upload" className="text-3xl" />
                    </div>
                    <h3 className="text-base font-semibold text-[#f4f4f5] mb-1">
                      Drop your spreadsheet or backup file here
                    </h3>
                    <p className="text-sm text-[#a1a1aa] mb-5">
                      Supports Excel (.xlsx, .xls), CSV, TSV, CLI CSV exports, and versioned JSON backups
                    </p>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isLoading}
                      className="px-5 py-2.5 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white text-sm font-medium transition-colors disabled:opacity-50"
                    >
                      Choose File
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv,.tsv,.json"
                      onChange={handleFileInputChange}
                      className="hidden"
                      aria-label="Select import file"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#a1a1aa] px-1">
                    <div className="flex flex-wrap gap-2">
                      {['.xlsx', '.xls', '.csv', '.tsv', '.json'].map(ext => (
                        <span
                          key={ext}
                          className="px-2.5 py-1 rounded-md bg-[#18181b] border border-[#27272a] font-mono text-[#e4e4e7]"
                        >
                          {ext}
                        </span>
                      ))}
                    </div>
                    <span>Max 10 MB • Macro-enabled .xlsm rejected • 100% offline</span>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="portal-urls-input" className="text-sm font-medium text-[#f4f4f5]">
                      Paste admissions portal URLs (one per line)
                    </label>
                    <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full">
                      <MaterialIcon name="shield" className="text-sm" />
                      Parsed locally — no network requests
                    </span>
                  </div>
                  <textarea
                    id="portal-urls-input"
                    rows={8}
                    value={urlInput}
                    onChange={e => setUrlInput(e.target.value)}
                    placeholder={`https://apply.grad.stanford.edu/phd/computer-science\nhttps://gradadmissions.mit.edu/programs/eecs\nhttps://apply.grad.cornell.edu/ms-data-science`}
                    className="w-full rounded-xl bg-[#18181b] border border-[#27272a] p-4 text-sm text-[#f4f4f5] placeholder-[#52525b] font-mono focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                  />
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-[#a1a1aa]">
                      Domains are matched against the built-in university directory and links are sanitized automatically.
                    </p>
                    <button
                      type="button"
                      onClick={handleParsePortalUrls}
                      disabled={isLoading || !urlInput.trim()}
                      className="px-5 py-2.5 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white text-sm font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
                    >
                      <span>Parse URLs</span>
                      <MaterialIcon name="arrow_forward" className="text-base" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: SHEET SELECTOR */}
          {step === 'sheet' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-semibold text-[#f4f4f5]">
                  Select a worksheet to import
                </h3>
                <p className="text-sm text-[#a1a1aa]">
                  This workbook has {sheets.length} sheets. Choose the tab containing your application tracker.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {sheets.map((sheet, idx) => {
                  const isSelected = idx === selectedSheetIndex;
                  const dataRowCount = Math.max(0, sheet.rows.length - 1);
                  const previewHeaders = (sheet.rows[0] || []).filter(Boolean).slice(0, 5).join(', ');
                  return (
                    <button
                      key={`${sheet.name}-${idx}`}
                      type="button"
                      onClick={() => setSelectedSheetIndex(idx)}
                      className={`text-left p-4 rounded-xl border transition-colors ${
                        isSelected
                          ? 'border-[#dc2626] bg-[#dc2626]/10'
                          : 'border-[#27272a] bg-[#18181b] hover:border-[#3f3f46]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-medium text-[#f4f4f5] flex items-center gap-2">
                          <MaterialIcon name="grid_on" className="text-base text-[#a1a1aa]" />
                          {sheet.name}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-[#27272a] text-[#a1a1aa]">
                          {dataRowCount} row{dataRowCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      <p className="text-xs text-[#a1a1aa] truncate">
                        {previewHeaders || 'No header preview available'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 3: COLUMN MAPPING */}
          {step === 'mapping' && (
            <div className="space-y-5">
              {/* Presets Toolbar */}
              <div className="p-4 rounded-xl bg-[#18181b] border border-[#27272a] flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label htmlFor="mapping-preset-select" className="text-xs font-medium text-[#a1a1aa]">
                    Preset:
                  </label>
                  <select
                    id="mapping-preset-select"
                    value={selectedPresetId}
                    onChange={e => handleLoadPreset(e.target.value)}
                    className="text-xs rounded-lg bg-[#09090b] border border-[#27272a] px-2.5 py-1.5 text-[#f4f4f5]"
                  >
                    <option value="">-- Load saved preset --</option>
                    {presets.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  {selectedPresetId && (
                    <button
                      type="button"
                      onClick={() => handleDeletePreset(selectedPresetId)}
                      title="Delete selected preset"
                      aria-label="Delete selected preset"
                      className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-red-400 hover:bg-[#27272a]"
                    >
                      <MaterialIcon name="delete" className="text-base" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={e => setNewPresetName(e.target.value)}
                    placeholder="Preset name..."
                    aria-label="New mapping preset name"
                    className="text-xs rounded-lg bg-[#09090b] border border-[#27272a] px-2.5 py-1.5 text-[#f4f4f5] placeholder-[#52525b] w-36"
                  />
                  <button
                    type="button"
                    onClick={handleSavePreset}
                    disabled={!newPresetName.trim()}
                    className="px-3 py-1.5 rounded-lg bg-[#27272a] hover:bg-[#3f3f46] text-xs font-medium text-[#f4f4f5] disabled:opacity-40"
                  >
                    Save Preset
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setColumnMapping(autoMapHeaders(headers));
                      setSelectedPresetId('');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#27272a] hover:bg-[#27272a] text-xs text-[#a1a1aa] hover:text-[#f4f4f5]"
                  >
                    Auto-map
                  </button>
                </div>
              </div>

              {/* Mapping Table */}
              <div className="rounded-xl border border-[#27272a] overflow-hidden">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#18181b] border-b border-[#27272a] text-xs uppercase text-[#a1a1aa]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Source Column</th>
                      <th className="px-4 py-3 font-medium">Sample Values</th>
                      <th className="px-4 py-3 font-medium">AcademiaTrack Field</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#27272a]">
                    {headers.map((header, colIdx) => {
                      const samples = dataRows
                        .slice(0, 3)
                        .map(r => (r[colIdx] ?? '').trim())
                        .filter(Boolean)
                        .slice(0, 2);
                      return (
                        <tr key={`${header}-${colIdx}`} className="hover:bg-[#18181b]/60">
                          <td className="px-4 py-2.5 font-medium text-[#f4f4f5]">
                            {header || <span className="text-[#52525b] italic">Column {colIdx + 1}</span>}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-[#a1a1aa] max-w-xs truncate">
                            {samples.length > 0 ? samples.join(' • ') : <span className="text-[#52525b]">—</span>}
                          </td>
                          <td className="px-4 py-2.5">
                            <select
                              aria-label={`Map column ${header || colIdx + 1}`}
                              value={columnMapping[colIdx] || ''}
                              onChange={e =>
                                setColumnMapping(prev => ({
                                  ...prev,
                                  [colIdx]: e.target.value as ImportFieldId | '',
                                }))
                              }
                              className="w-full text-xs rounded-lg bg-[#18181b] border border-[#27272a] px-2.5 py-1.5 text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                            >
                              <option value="">Ignore column</option>
                              {FIELD_GROUPS.map(group => (
                                <optgroup key={group} label={group}>
                                  {IMPORT_FIELD_OPTIONS.filter(f => f.group === group).map(opt => (
                                    <option key={opt.id} value={opt.id}>
                                      {opt.label}{opt.required ? ' *' : ''}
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

          {/* STEP 4: REVIEW & RESOLVE */}
          {step === 'review' && (
            <div className="space-y-5">
              {/* Global Mode + Stats */}
              <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-[#18181b] border border-[#27272a]">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-[#a1a1aa]">Import Mode:</span>
                  <div className="inline-flex rounded-lg bg-[#09090b] border border-[#27272a] p-0.5">
                    <button
                      type="button"
                      onClick={() => setImportMode('merge')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                        importMode === 'merge'
                          ? 'bg-[#27272a] text-[#f4f4f5]'
                          : 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                      }`}
                    >
                      Merge
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode('replace')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                        importMode === 'replace'
                          ? 'bg-[#dc2626] text-white'
                          : 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                      }`}
                    >
                      Replace All
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/20">
                    +{commitPlan.toInsert.length} New
                  </span>
                  {commitPlan.toUpdate.length > 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/20">
                      {commitPlan.toUpdate.length} Updated
                    </span>
                  )}
                  {duplicateCount > 0 && importMode === 'merge' && (
                    <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/20">
                      {duplicateCount} Duplicate{duplicateCount === 1 ? '' : 's'}
                    </span>
                  )}
                  {commitPlan.skippedCount > 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-[#27272a] text-[#a1a1aa]">
                      {commitPlan.skippedCount} Skipped
                    </span>
                  )}
                </div>
              </div>

              {detectedJsonVersion !== null && (
                <div className="px-4 py-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-200 flex items-center gap-2">
                  <MaterialIcon name="info" className="text-base text-blue-400" />
                  <span>
                    Migrated JSON backup from schema v{detectedJsonVersion} to the current schema automatically.
                  </span>
                </div>
              )}

              {importMode === 'replace' && (
                <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
                  <MaterialIcon name="warning" className="text-base text-amber-400" />
                  <span>
                    Replace mode will replace your existing {existingApplications.length} application(s). You can undo the entire import in one step with Ctrl+Z.
                  </span>
                </div>
              )}

              {/* Bulk duplicate controls */}
              {importMode === 'merge' && duplicateCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs">
                  <span className="text-amber-200 font-medium">
                    {duplicateCount} row{duplicateCount === 1 ? '' : 's'} matched existing applications. Choose how to resolve conflicts:
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAllDuplicateResolutions('skip')}
                      className="px-2.5 py-1 rounded-md bg-[#18181b] hover:bg-[#27272a] text-[#f4f4f5] border border-[#27272a]"
                    >
                      Skip All
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllDuplicateResolutions('overwrite')}
                      className="px-2.5 py-1 rounded-md bg-[#18181b] hover:bg-[#27272a] text-[#f4f4f5] border border-[#27272a]"
                    >
                      Overwrite All
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllDuplicateResolutions('keep_both')}
                      className="px-2.5 py-1 rounded-md bg-[#18181b] hover:bg-[#27272a] text-[#f4f4f5] border border-[#27272a]"
                    >
                      Keep Both
                    </button>
                  </div>
                </div>
              )}

              {/* Editable Preview Table */}
              {reviewRows.length > 0 && (
                <div className="rounded-xl border border-[#27272a] overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#18181b] border-b border-[#27272a] text-[#a1a1aa] uppercase">
                      <tr>
                        <th className="px-3 py-2.5">#</th>
                        <th className="px-3 py-2.5">University</th>
                        <th className="px-3 py-2.5">Program</th>
                        <th className="px-3 py-2.5">Type</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5">Deadline</th>
                        <th className="px-3 py-2.5">Portal Link</th>
                        {importMode === 'merge' && duplicateCount > 0 && (
                          <th className="px-3 py-2.5">Conflict Action</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#27272a]">
                      {reviewRows.map((row, idx) => {
                        const isSkippedDup =
                          importMode === 'merge' && row.duplicateOf && row.resolution === 'skip';
                        return (
                          <tr
                            key={`${row.rowNumber}-${idx}`}
                            className={isSkippedDup ? 'opacity-50 bg-[#18181b]/30' : 'hover:bg-[#18181b]/50'}
                          >
                            <td className="px-3 py-2 text-[#a1a1aa] font-mono">{row.rowNumber}</td>
                            <td className="px-3 py-2 min-w-[160px]">
                              <input
                                type="text"
                                aria-label={`Row ${row.rowNumber} university name`}
                                value={row.application.universityName}
                                onChange={e => updateRowField(idx, 'universityName', e.target.value)}
                                className="w-full bg-[#18181b] border border-[#27272a] rounded px-2 py-1 text-[#f4f4f5]"
                              />
                              {row.warnings.length > 0 && (
                                <p className="text-[11px] text-amber-300 mt-1">{row.warnings[0]}</p>
                              )}
                            </td>
                            <td className="px-3 py-2 min-w-[150px]">
                              <input
                                type="text"
                                aria-label={`Row ${row.rowNumber} program name`}
                                value={row.application.programName}
                                onChange={e => updateRowField(idx, 'programName', e.target.value)}
                                className="w-full bg-[#18181b] border border-[#27272a] rounded px-2 py-1 text-[#f4f4f5]"
                              />
                            </td>
                            <td className="px-3 py-2 min-w-[110px]">
                              <select
                                aria-label={`Row ${row.rowNumber} program type`}
                                value={row.application.programType}
                                onChange={e =>
                                  updateRowField(idx, 'programType', e.target.value as ProgramType)
                                }
                                className="w-full bg-[#18181b] border border-[#27272a] rounded px-2 py-1 text-[#f4f4f5]"
                              >
                                {PROGRAM_TYPE_OPTIONS.map(pt => (
                                  <option key={pt} value={pt}>
                                    {pt}
                                  </option>
                                ))}
                                {!PROGRAM_TYPE_OPTIONS.includes(row.application.programType) && (
                                  <option value={row.application.programType}>
                                    {row.application.programType}
                                  </option>
                                )}
                              </select>
                            </td>
                            <td className="px-3 py-2 min-w-[130px]">
                              <select
                                aria-label={`Row ${row.rowNumber} status`}
                                value={row.application.status}
                                onChange={e =>
                                  updateRowField(idx, 'status', e.target.value as ApplicationStatus)
                                }
                                className="w-full bg-[#18181b] border border-[#27272a] rounded px-2 py-1 text-[#f4f4f5]"
                              >
                                {STATUS_OPTIONS.map(st => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2 min-w-[120px]">
                              <input
                                type="text"
                                aria-label={`Row ${row.rowNumber} deadline`}
                                value={row.application.deadline || ''}
                                placeholder="YYYY-MM-DD"
                                onChange={e =>
                                  updateRowField(idx, 'deadline', e.target.value || null)
                                }
                                className="w-full bg-[#18181b] border border-[#27272a] rounded px-2 py-1 text-[#f4f4f5] placeholder-[#52525b]"
                              />
                            </td>
                            <td className="px-3 py-2 min-w-[180px]">
                              <input
                                type="text"
                                aria-label={`Row ${row.rowNumber} portal link`}
                                value={row.application.portalLink || ''}
                                onChange={e => updateRowField(idx, 'portalLink', e.target.value)}
                                className="w-full bg-[#18181b] border border-[#27272a] rounded px-2 py-1 text-[#f4f4f5] font-mono text-[11px]"
                              />
                            </td>
                            {importMode === 'merge' && duplicateCount > 0 && (
                              <td className="px-3 py-2 min-w-[155px]">
                                {row.duplicateOf ? (
                                  <div className="space-y-1">
                                    <span className="inline-block text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                                      Duplicate
                                    </span>
                                    <select
                                      aria-label={`Duplicate resolution for row ${row.rowNumber}`}
                                      value={row.resolution}
                                      onChange={e =>
                                        updateRowResolution(
                                          idx,
                                          e.target.value as DuplicateResolution
                                        )
                                      }
                                      className="w-full bg-[#18181b] border border-amber-500/40 rounded px-2 py-1 text-[#f4f4f5]"
                                    >
                                      <option value="skip">Skip</option>
                                      <option value="overwrite">Overwrite Existing</option>
                                      <option value="keep_both">Keep Both</option>
                                    </select>
                                  </div>
                                ) : (
                                  <span className="text-emerald-400">New</span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Skipped / Invalid Rows Panel + Error Report Export */}
              {fullErrorReport.length > 0 && (
                <div className="rounded-xl border border-[#27272a] bg-[#18181b]/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium text-[#f4f4f5]">
                      <MaterialIcon name="report_problem" className="text-amber-400 text-lg" />
                      <span>
                        {fullErrorReport.length} Skipped / Invalid Row{fullErrorReport.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadErrorReportCSV(fullErrorReport)}
                      className="px-3 py-1.5 rounded-lg border border-[#27272a] bg-[#09090b] hover:bg-[#27272a] text-xs font-medium text-[#f4f4f5] flex items-center gap-1.5 transition-colors"
                    >
                      <MaterialIcon name="download" className="text-sm" />
                      <span>Export Error Report (.csv)</span>
                    </button>
                  </div>
                  <ul className="space-y-1.5 max-h-36 overflow-y-auto text-xs">
                    {fullErrorReport.map((err, i) => (
                      <li
                        key={`${err.rowNumber}-${i}`}
                        className="flex items-start gap-2 text-[#a1a1aa]"
                      >
                        <span className="font-mono text-[#f4f4f5] shrink-0">
                          Row {err.rowNumber}:
                        </span>
                        <span className={err.severity === 'error' ? 'text-red-300' : 'text-amber-300'}>
                          {err.reason}
                        </span>
                        {err.rawData && (
                          <span className="text-[#52525b] truncate">— {err.rawData}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#27272a] bg-[#18181b] flex items-center justify-between gap-3">
          <div>
            {step !== 'source' && (
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  if (step === 'sheet') setStep('source');
                  else if (step === 'mapping') setStep(sheets.length > 1 ? 'sheet' : 'source');
                  else if (step === 'review') {
                    if (sourceTab === 'urls' || detectedJsonVersion !== null) setStep('source');
                    else setStep('mapping');
                  }
                }}
                className="px-4 py-2 rounded-xl border border-[#27272a] text-sm text-[#f4f4f5] hover:bg-[#27272a] transition-colors flex items-center gap-1.5"
              >
                <MaterialIcon name="arrow_back" className="text-base" />
                <span>Back</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 rounded-xl border border-[#27272a] text-sm text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
            >
              Cancel
            </button>

            {step === 'sheet' && (
              <button
                type="button"
                onClick={() => prepareSheetForMapping(sheets[selectedSheetIndex])}
                className="px-5 py-2 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white text-sm font-medium transition-colors flex items-center gap-1.5"
              >
                <span>Continue to Mapping</span>
                <MaterialIcon name="arrow_forward" className="text-base" />
              </button>
            )}

            {step === 'mapping' && (
              <button
                type="button"
                onClick={handleContinueFromMapping}
                disabled={isLoading}
                className="px-5 py-2 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white text-sm font-medium transition-colors disabled:opacity-50 flex items-center gap-1.5"
              >
                <span>Preview Rows</span>
                <MaterialIcon name="arrow_forward" className="text-base" />
              </button>
            )}

            {step === 'review' && (
              <button
                type="button"
                onClick={handleCommit}
                disabled={!canCommit}
                className="px-5 py-2 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white text-sm font-medium transition-colors disabled:opacity-50 flex items-center gap-1.5"
              >
                <MaterialIcon name="check" className="text-base" />
                <span>
                  {importMode === 'replace'
                    ? `Replace with ${commitPlan.toInsert.length} Application${commitPlan.toInsert.length === 1 ? '' : 's'}`
                    : commitPlan.toUpdate.length > 0
                      ? `Import ${commitPlan.toInsert.length} New & Update ${commitPlan.toUpdate.length}`
                      : `Import ${commitPlan.toInsert.length} Application${commitPlan.toInsert.length === 1 ? '' : 's'}`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ImportWizardModal;
