import React, { useState } from 'react';
import Tooltip from './Tooltip';
import { useEnhancedKeyboardShortcuts, KeyboardShortcut } from '../hooks/useEnhancedKeyboardShortcuts';
import { useViewState } from '../hooks/useViewState';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { useCustomFields } from '../hooks/useCustomFields';
import { useTemplates } from '../hooks/useTemplates';
import { useThemeCustomization } from '../hooks/useThemeCustomization';
import { BackupInfo, CustomFieldDefinition, ProgramType, TestStatus } from '../types';
import { PROGRAM_TYPE_OPTIONS, TEST_STATUS_OPTIONS } from '../constants';
import AISettingsPanel from './AISettingsPanel';
import { UseAIReturn } from '../hooks/useAI';
import {
  MaterialIcon,
  formInputClass,
  formInputSmClass,
  formPrimaryBtnClass,
  formSecondaryBtnClass,
  formCheckboxClass,
} from './ApplicationFormUI';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenKanbanConfig?: () => void;
  onOpenColumnConfig?: () => void;
  onOpenAutomationRules?: () => void;
  onOpenViewPresets?: () => void;
  initialTab?: 'shortcuts' | 'views' | 'general' | 'fields' | 'kanban' | 'automation' | 'ai';
  ai?: UseAIReturn;
  onRestartOnboarding?: () => void;
}

const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onOpenKanbanConfig,
  onOpenColumnConfig,
  onOpenAutomationRules,
  onOpenViewPresets,
  initialTab,
  ai,
  onRestartOnboarding,
}) => {
  useLockBodyScroll(isOpen);
  useEscapeKey(isOpen, onClose);
  const { shortcuts, updateShortcut, resetShortcuts, enabled, setEnabled } = useEnhancedKeyboardShortcuts({}, { listen: false });
  const {
    customThemes,
    activeThemeId,
    fontSize,
    fontFamily,
    density: viewDensity,
    setActiveThemeId,
    setFontSize,
    setFontFamily,
    setDensity: setViewDensity,
  } = useThemeCustomization();
  const { templates, createTemplate, deleteTemplate } = useTemplates();
  const [isAddingTemplate, setIsAddingTemplate] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateDescription, setNewTemplateDescription] = useState('');
  const [newTemplateProgramType, setNewTemplateProgramType] = useState<ProgramType>(ProgramType.PhD);
  const [newTemplateFee, setNewTemplateFee] = useState('75');
  const [newTemplateGreStatus, setNewTemplateGreStatus] = useState<TestStatus>(TestStatus.Required);
  const [newTemplateIsR1, setNewTemplateIsR1] = useState(false);

  const [editingShortcut, setEditingShortcut] = useState<string | null>(null);
  const [autoSaveEnabled, setAutoSaveEnabled] = useLocalStorage<boolean>('auto-save-enabled', true);
  const [deadlineNotificationsEnabled, setDeadlineNotificationsEnabled] = useLocalStorage<boolean>('deadline-notifications-enabled', true);
  /** Controls visibility of the local advanced analytics UI widget only. Does not gate any network telemetry or external data transmission. */
  const [showAdvancedAnalytics, setShowAdvancedAnalytics] = useLocalStorage<boolean>('analytics-tracking-enabled', false);
  const [fetchLogosEnabled, setFetchLogosEnabled] = useLocalStorage<boolean>('fetch-logos-enabled', false);
  const [showUniversityLogos, setShowUniversityLogos] = useLocalStorage<boolean>('showUniversityLogos', false);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [backupStatus, setBackupStatus] = useState<string>('');
  const [updateStatus, setUpdateStatus] = useState<string>('');
  const [isMaintenanceBusy, setIsMaintenanceBusy] = useState(false);

  // Custom Fields
  const { customFields, addField, updateField, deleteField, reorderFields, toggleFieldVisibility } = useCustomFields();
  const [activeTab, setActiveTab] = useState<'shortcuts' | 'views' | 'general' | 'fields' | 'kanban' | 'automation' | 'ai'>(initialTab ?? 'shortcuts');
  const [isAddingField, setIsAddingField] = useState(false);
  const [newField, setNewField] = useState<Partial<CustomFieldDefinition>>({ type: 'text', visible: true });

  React.useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const loadBackups = React.useCallback(async () => {
    if (!window.desktop) {
      setBackups([]);
      return;
    }

    const availableBackups = await window.desktop.listBackups();
    setBackups(availableBackups);
  }, []);

  React.useEffect(() => {
    if (!isOpen || activeTab !== 'general') return;

    loadBackups().catch(error => {
      console.error('Failed to load backups:', error);
      setBackupStatus('Could not load backups');
    });

    const unsubscribe = window.desktop?.onUpdateStatus?.((status) => {
      const progress = typeof status.percent === 'number' ? ` (${Math.round(status.percent)}%)` : '';
      setUpdateStatus(`${status.message || status.status}${progress}`);
    });

    return () => {
      unsubscribe?.();
    };
  }, [activeTab, isOpen, loadBackups]);

  if (!isOpen) return null;

  const handleKeyCapture = (shortcutId: string, event: React.KeyboardEvent) => {
    event.preventDefault();
    const parts: string[] = [];
    if (event.ctrlKey) parts.push('Ctrl');
    if (event.metaKey) parts.push('Cmd');
    if (event.shiftKey) parts.push('Shift');
    if (event.altKey) parts.push('Alt');
    parts.push(event.key);
    const keyString = parts.join('+');
    updateShortcut(shortcutId, keyString);
    setEditingShortcut(null);
  };

  const createBackup = async () => {
    if (!window.desktop) {
      setBackupStatus('Backups are only available in the desktop app');
      return;
    }

    setIsMaintenanceBusy(true);
    try {
      const result = await window.desktop.createBackup();
      setBackupStatus(result.success ? 'Backup created' : result.error || 'Backup failed');
      await loadBackups();
    } finally {
      setIsMaintenanceBusy(false);
    }
  };

  const restoreBackup = async (backup: BackupInfo) => {
    if (!window.desktop) return;

    setIsMaintenanceBusy(true);
    try {
      const result = await window.desktop.restoreBackup(backup.path);
      if (result.success) {
        setBackupStatus('Backup restored. Reloading data...');
        window.location.reload();
        return;
      }
      setBackupStatus(result.error || 'Restore failed');
    } finally {
      setIsMaintenanceBusy(false);
    }
  };

  const deleteBackup = async (backup: BackupInfo) => {
    if (!window.desktop) return;

    setIsMaintenanceBusy(true);
    try {
      const result = await window.desktop.deleteBackup(backup.path);
      setBackupStatus(result.success ? 'Backup deleted' : result.error || 'Delete failed');
      await loadBackups();
    } finally {
      setIsMaintenanceBusy(false);
    }
  };

  const checkForUpdates = async () => {
    if (!window.desktop) {
      setUpdateStatus('Updates are only available in the desktop app');
      return;
    }

    setIsMaintenanceBusy(true);
    try {
      const result = await window.desktop.checkForUpdates();
      if (result.error) {
        setUpdateStatus(result.error);
      } else if (result.available) {
        setUpdateStatus(`Update available: ${result.version}`);
      } else {
        setUpdateStatus('No update available');
      }
    } finally {
      setIsMaintenanceBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center liquid-glass-modal">
      <div className="liquid-glass-modal-content rounded-2xl max-w-4xl w-full mx-4 max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-6 border-b border-[#27272a]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img src="./AcademiaTrack.png" alt="AcademiaTrack" className="w-8 h-8 object-contain" />
              <h2 className="text-2xl font-bold text-[#f4f4f5]">Settings</h2>
            </div>
            <Tooltip content="Close Settings">
              <button
                onClick={onClose}
                className="p-2 hover:bg-[#27272a] rounded-lg text-[#a1a1aa]"
                aria-label="Close settings modal"
              >
                <MaterialIcon name="close" className="text-xl" />
              </button>
            </Tooltip>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[#27272a] overflow-x-auto">
          {(['shortcuts', 'views', 'general', 'fields', 'kanban', 'automation', 'ai'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-6 py-3 font-medium text-sm capitalize transition-colors ${activeTab === tab
                ? 'text-[#dc2626] border-b-2 border-[#dc2626]'
                : 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                }`}
            >
              {tab === 'ai' ? 'AI' : tab}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'shortcuts' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      className={formCheckboxClass}
                    />
                    <span>Enable Keyboard Shortcuts</span>
                  </label>
                </div>
                <button
                  onClick={resetShortcuts}
                  className="px-3 py-1.5 text-sm border border-[#27272a] rounded-lg hover:bg-[#27272a] text-[#a1a1aa] bg-[#18181b]"
                >
                  Reset to Defaults
                </button>
              </div>

              <div className="space-y-2">
                {Object.entries(
                  shortcuts.reduce((acc, s) => {
                    if (!acc[s.category]) acc[s.category] = [];
                    acc[s.category].push(s);
                    return acc;
                  }, {} as Record<string, KeyboardShortcut[]>)
                ).map(([category, categoryShortcuts]) => (
                  <div key={category} className="mb-6">
                    <h3 className="text-sm font-semibold text-[#a1a1aa] uppercase mb-2">
                      {category}
                    </h3>
                    <div className="space-y-2">
                          {categoryShortcuts.map(shortcut => (
                            <div
                              key={shortcut.id}
                              className="flex items-center justify-between p-3 bg-[#18181b] rounded-lg border border-[#27272a]"
                            >
                              <div className="flex-1">
                                <div className="font-medium">{shortcut.description}</div>
                                <div className="text-xs text-[#a1a1aa]">{shortcut.commandId}</div>
                              </div>
                          {editingShortcut === shortcut.id ? (
                            <input
                              type="text"
                              autoFocus
                              onKeyDown={(e) => handleKeyCapture(shortcut.id, e)}
                              onBlur={() => setEditingShortcut(null)}
                              className={`${formInputSmClass} w-32`}
                              placeholder="Press keys..."
                            />
                          ) : (
                            <div className="flex items-center gap-2">
                              <kbd className="px-2 py-1 text-xs font-semibold bg-[#27272a] rounded border border-[#27272a] text-[#a1a1aa]">
                                {shortcut.keys}
                              </kbd>
                              <Tooltip content="Edit Shortcut">
                                <button
                                  onClick={() => setEditingShortcut(shortcut.id)}
                                  className="p-1 hover:bg-[#27272a] rounded transition-colors"
                                  aria-label={`Edit keyboard shortcut for ${shortcut.description}`}
                                >
                                  <MaterialIcon name="edit" className="text-sm" />
                                </button>
                              </Tooltip>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'views' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-lg font-semibold text-[#f4f4f5] mb-4">View Preferences</h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-2">Theme</label>
                    <select
                      value={activeThemeId}
                      onChange={(e) => setActiveThemeId(e.target.value)}
                      className={formInputClass}
                      aria-label="Theme"
                      title="Theme"
                    >
                      {customThemes.map(theme => (
                        <option key={theme.id} value={theme.id}>{theme.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">View Density</label>
                    <select
                      value={viewDensity}
                      onChange={(e) => setViewDensity(e.target.value as any)}
                      className={formInputClass}
                      aria-label="View Density"
                      title="View Density"
                    >
                      <option value="compact">Compact</option>
                      <option value="comfortable">Comfortable</option>
                      <option value="spacious">Spacious</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">Font Size</label>
                    <select
                      value={fontSize}
                      onChange={(e) => setFontSize(e.target.value as any)}
                      className={formInputClass}
                      aria-label="Font Size"
                      title="Font Size"
                    >
                      <option value="small">Small</option>
                      <option value="medium">Medium</option>
                      <option value="large">Large</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">Font Family</label>
                    <select
                      value={fontFamily}
                      onChange={(e) => setFontFamily(e.target.value)}
                      className={formInputClass}
                      aria-label="Font Family"
                      title="Font Family"
                    >
                      <option value="system">System</option>
                      <option value="serif">Serif</option>
                      <option value="mono">Monospace</option>
                    </select>
                  </div>
                  <div>
                    <button
                      onClick={() => {
                        onClose();
                        onOpenViewPresets?.();
                      }}
                      className={formPrimaryBtnClass}
                    >
                      Manage View Presets
                    </button>
                  </div>
                  <div>
                    <button
                      onClick={() => {
                        onClose();
                        onOpenColumnConfig?.();
                      }}
                      className={formPrimaryBtnClass}
                    >
                      Configure Columns
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'general' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-semibold mb-4">General Settings</h3>
                <div className="space-y-4">
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={autoSaveEnabled}
                      onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                      className={formCheckboxClass}
                    />
                    <span>Auto-save changes</span>
                  </label>
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={deadlineNotificationsEnabled}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        setDeadlineNotificationsEnabled(enabled);
                        void window.desktop?.setDeadlineNotificationsEnabled?.(enabled)?.catch(error => {
                          console.error('Failed to sync deadline notification preference:', error);
                        });
                        window.dispatchEvent(
                          new CustomEvent('academiatrack:deadline-notifications-changed', {
                            detail: { enabled },
                          })
                        );
                      }}
                      className={formCheckboxClass}
                    />
                    <span>Show notifications for deadlines</span>
                  </label>
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={showAdvancedAnalytics}
                      onChange={(e) => setShowAdvancedAnalytics(e.target.checked)}
                      className={formCheckboxClass}
                    />
                    <span>Show advanced analytics panel</span>
                  </label>
                  <div className="space-y-2">
                    <label className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={fetchLogosEnabled && showUniversityLogos}
                        onChange={(e) => {
                          setFetchLogosEnabled(e.target.checked);
                          setShowUniversityLogos(e.target.checked);
                        }}
                        className={formCheckboxClass}
                      />
                      <span>Show university logos</span>
                    </label>
                    <p className="text-xs text-[#a1a1aa] ml-7">
                      University logos are fetched from universities.hipolabs.com and your institution's own server. Your institution names will be sent to universities.hipolabs.com when this is enabled.
                    </p>
                  </div>
                </div>
              </div>
              <div className="border-t border-[#27272a] pt-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-semibold">Backups</h3>
                    <p className="text-sm text-[#a1a1aa]">Automatic backups run after desktop saves.</p>
                  </div>
                  <button
                    onClick={createBackup}
                    disabled={isMaintenanceBusy}
                    className={`${formPrimaryBtnClass} px-3 py-1.5 text-sm`}
                  >
                    Create Backup
                  </button>
                </div>
                {backupStatus && <p className="mt-2 text-sm text-[#a1a1aa]">{backupStatus}</p>}
                <div className="mt-4 space-y-2">
                  {backups.length === 0 ? (
                    <p className="text-sm text-[#a1a1aa]">No manual backups found.</p>
                  ) : backups.map(backup => (
                    <div key={backup.path} className="flex items-center justify-between gap-3 rounded-lg border border-[#27272a] bg-[#18181b] p-3">
                      <div>
                        <div className="text-sm font-medium">{backup.filename}</div>
                        <div className="text-xs text-[#a1a1aa]">
                          {new Date(backup.timestamp).toLocaleString()} · {Math.ceil(backup.size / 1024)} KB
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => restoreBackup(backup)}
                          disabled={isMaintenanceBusy}
                          className="px-2 py-1 text-xs border border-[#27272a] rounded hover:bg-[#27272a] disabled:opacity-50"
                        >
                          Restore
                        </button>
                        <button
                          onClick={() => deleteBackup(backup)}
                          disabled={isMaintenanceBusy}
                          className="px-2 py-1 text-xs border border-red-500/40 text-red-300 rounded hover:bg-red-500/10 disabled:opacity-50"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="border-t border-[#27272a] pt-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-semibold">Updates</h3>
                    <p className="text-sm text-[#a1a1aa]">Check the desktop release channel for updates.</p>
                  </div>
                  <button
                    onClick={checkForUpdates}
                    disabled={isMaintenanceBusy}
                    className={`${formPrimaryBtnClass} px-3 py-1.5 text-sm`}
                  >
                    Check
                  </button>
                </div>
                {updateStatus && <p className="mt-2 text-sm text-[#a1a1aa]">{updateStatus}</p>}
              </div>
              <div className="border-t border-[#27272a] pt-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-semibold">Saved Searches</h3>
                    <p className="text-sm text-[#a1a1aa]">Remove all persisted search queries from local storage.</p>
                  </div>
                  <button
                    onClick={() => localStorage.removeItem('saved-searches')}
                    className="px-3 py-1.5 text-sm border border-red-500/40 text-red-300 rounded-lg hover:bg-red-500/10"
                  >
                    Clear Saved Searches
                  </button>
                </div>
              </div>
              <div className="border-t border-[#27272a] pt-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-semibold">Application Templates</h3>
                    <p className="text-sm text-[#a1a1aa]">Create reusable defaults for new applications.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAddingTemplate(prev => !prev)}
                    className={`${formPrimaryBtnClass} px-3 py-1.5 text-sm flex items-center gap-1.5`}
                  >
                    <MaterialIcon name={isAddingTemplate ? 'close' : 'add'} className="text-sm" />
                    {isAddingTemplate ? 'Cancel' : 'New Template'}
                  </button>
                </div>
                {isAddingTemplate && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmedName = newTemplateName.trim();
                      if (!trimmedName) return;
                      const parsedFee = Math.max(0, Number(newTemplateFee) || 0);
                      createTemplate(trimmedName, newTemplateDescription.trim(), {
                        programType: newTemplateProgramType,
                        applicationFee: parsedFee,
                        gre: { status: newTemplateGreStatus },
                        isR1: newTemplateIsR1,
                      });
                      setNewTemplateName('');
                      setNewTemplateDescription('');
                      setNewTemplateProgramType(ProgramType.PhD);
                      setNewTemplateFee('75');
                      setNewTemplateGreStatus(TestStatus.Required);
                      setNewTemplateIsR1(false);
                      setIsAddingTemplate(false);
                    }}
                    className="mt-4 p-4 rounded-lg border border-[#27272a] bg-[#18181b] space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="settings-template-name" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                          Template Name
                        </label>
                        <input
                          id="settings-template-name"
                          type="text"
                          required
                          value={newTemplateName}
                          onChange={(e) => setNewTemplateName(e.target.value)}
                          placeholder="e.g., Bioengineering PhD"
                          className={formInputSmClass}
                        />
                      </div>
                      <div>
                        <label htmlFor="settings-template-program-type" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                          Program Type
                        </label>
                        <select
                          id="settings-template-program-type"
                          value={newTemplateProgramType}
                          onChange={(e) => setNewTemplateProgramType(e.target.value as ProgramType)}
                          className={formInputSmClass}
                        >
                          {PROGRAM_TYPE_OPTIONS.map(option => (
                            <option key={option} value={option} className="bg-[#18181b]">{option}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="settings-template-fee" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                          Default Application Fee ($)
                        </label>
                        <input
                          id="settings-template-fee"
                          type="number"
                          min="0"
                          value={newTemplateFee}
                          onChange={(e) => setNewTemplateFee(e.target.value)}
                          className={formInputSmClass}
                        />
                      </div>
                      <div>
                        <label htmlFor="settings-template-gre" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                          GRE Requirement
                        </label>
                        <select
                          id="settings-template-gre"
                          value={newTemplateGreStatus}
                          onChange={(e) => setNewTemplateGreStatus(e.target.value as TestStatus)}
                          className={formInputSmClass}
                        >
                          {TEST_STATUS_OPTIONS.map(status => (
                            <option key={status} value={status} className="bg-[#18181b]">{status}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="settings-template-description" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                        Description (optional)
                      </label>
                      <input
                        id="settings-template-description"
                        type="text"
                        value={newTemplateDescription}
                        onChange={(e) => setNewTemplateDescription(e.target.value)}
                        placeholder="Short note about when to use this template"
                        className={formInputSmClass}
                      />
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <label className="flex items-center gap-2 text-sm text-[#f4f4f5]">
                        <input
                          type="checkbox"
                          checked={newTemplateIsR1}
                          onChange={(e) => setNewTemplateIsR1(e.target.checked)}
                          className={formCheckboxClass}
                        />
                        <span>Default to R1 Research University</span>
                      </label>
                      <button
                        type="submit"
                        disabled={!newTemplateName.trim()}
                        className={`${formPrimaryBtnClass} px-3 py-1.5 text-sm disabled:opacity-50`}
                      >
                        Save Template
                      </button>
                    </div>
                  </form>
                )}
                <div className="mt-3 space-y-2">
                  {templates.length === 0 ? (
                    <p className="text-sm text-[#a1a1aa]">No templates available.</p>
                  ) : templates.map(template => (
                    <div key={template.id} className="flex items-center justify-between gap-3 rounded-lg border border-[#27272a] bg-[#18181b] p-3">
                      <div>
                        <div className="text-sm font-medium">{template.name}</div>
                        <div className="text-xs text-[#a1a1aa]">
                          {template.programType} · used {template.useCount} time{template.useCount === 1 ? '' : 's'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteTemplate(template.id)}
                        disabled={template.id === 'phd-cs' || template.id === 'masters-funded'}
                        className="px-2 py-1 text-xs border border-red-500/40 text-red-300 rounded hover:bg-red-500/10 disabled:opacity-40"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              {onRestartOnboarding && (
                <div className="border-t border-[#27272a] pt-6">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-lg font-semibold">Workspace Setup</h3>
                      <p className="text-sm text-[#a1a1aa]">Re-run the guided onboarding wizard to configure defaults, templates, or sample data.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRestartOnboarding();
                      }}
                      className={`${formSecondaryBtnClass} px-3 py-1.5 text-sm flex items-center gap-1.5 shrink-0`}
                    >
                      <MaterialIcon name="rocket_launch" className="text-sm" />
                      Restart Onboarding
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'fields' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold">Custom Fields</h3>
                <button
                  onClick={() => setIsAddingField(true)}
                  className={`${formPrimaryBtnClass} px-3 py-1.5 text-sm flex items-center gap-2`}
                >
                  <MaterialIcon name="add" className="text-sm" />
                  Add Field
                </button>
              </div>

              {isAddingField && (
                <div className="p-4 bg-[#18181b] rounded-lg border border-[#27272a] space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Field Name</label>
                    <input
                      type="text"
                      value={newField.name || ''}
                      onChange={e => setNewField({ ...newField, name: e.target.value })}
                      className={formInputSmClass}
                      placeholder="e.g., Interview Date"
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Type</label>
                    <select
                      value={newField.type}
                      onChange={e => setNewField({ ...newField, type: e.target.value as any, calculatedFormula: e.target.value === 'calculated' ? '' : undefined })}
                      className={formInputSmClass}
                      aria-label="Field Type"
                      title="Field Type"
                    >
                      <option value="text">Text</option>
                      <option value="number">Number</option>
                      <option value="boolean">Checkbox (Yes/No)</option>
                      <option value="date">Date</option>
                      <option value="select">Select</option>
                      <option value="calculated">Calculated</option>
                    </select>
                  </div>
                  {newField.type === 'select' && (
                    <div>
                      <label className="block text-sm font-medium mb-1">Options (comma separated)</label>
                      <input
                        type="text"
                        value={newField.options?.join(', ') || ''}
                        onChange={e => setNewField({ ...newField, options: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
                        className={formInputSmClass}
                        placeholder="Option 1, Option 2"
                      />
                    </div>
                  )}
                  {newField.type === 'calculated' && (
                    <div>
                      <label className="block text-sm font-medium mb-1">Formula</label>
                      <select
                        value={newField.calculatedFormula || ''}
                        onChange={e => setNewField({ ...newField, calculatedFormula: e.target.value })}
                        className={formInputSmClass}
                        aria-label="Calculated Field Formula"
                        title="Calculated Field Formula"
                      >
                        <option value="">Select formula...</option>
                        <option value="deadline - days">Days Until Deadline</option>
                        <option value="submitted - days">Days Since Submitted</option>
                        <option value="fee * 0.1">10% of Application Fee</option>
                        <option value="total cost">Total Cost (Fee + Tests)</option>
                      </select>
                      <p className="text-xs text-[#a1a1aa] mt-1">Calculated fields are read-only and update automatically</p>
                    </div>
                  )}
                  <div>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={newField.required || false}
                        onChange={e => setNewField({ ...newField, required: e.target.checked })}
                        className={formCheckboxClass}
                      />
                      <span className="text-sm">Required field</span>
                    </label>
                  </div>
                  <div className="flex gap-2 justify-end">
                    <button
                      onClick={() => setIsAddingField(false)}
                      className="px-3 py-1.5 text-sm border border-[#27272a] rounded-lg hover:bg-[#27272a] text-[#f4f4f5] transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => {
                        if (newField.name) {
                          addField(newField as CustomFieldDefinition);
                          setNewField({ type: 'text' });
                          setIsAddingField(false);
                        }
                      }}
                      className={`${formPrimaryBtnClass} px-3 py-1.5 text-sm`}
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {customFields.length === 0 && !isAddingField && (
                  <p className="text-center text-[#a1a1aa] py-8">No custom fields defined.</p>
                )}
                {customFields
                  .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
                  .map((field, index) => (
                    <div key={field.id} className="flex items-center justify-between p-3 bg-[#09090b] border border-[#27272a] rounded-lg">
                      <div className="flex items-center gap-3 flex-1">
                        <div className="flex flex-col gap-1">
                          <Tooltip content="Move Up">
                            <button
                              onClick={() => {
                                const newOrder = [...customFields].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
                                if (index > 0) {
                                  [newOrder[index], newOrder[index - 1]] = [newOrder[index - 1], newOrder[index]];
                                  reorderFields(newOrder.map(f => f.id));
                                }
                              }}
                              disabled={index === 0}
                              className="p-1 text-[#a1a1aa] hover:text-[#f4f4f5] disabled:opacity-30 transition-colors"
                              aria-label="Move up"
                            >
                              <MaterialIcon name="arrow_upward" className="text-sm" />
                            </button>
                          </Tooltip>
                          <Tooltip content="Move Down">
                            <button
                              onClick={() => {
                                const newOrder = [...customFields].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
                                if (index < newOrder.length - 1) {
                                  [newOrder[index], newOrder[index + 1]] = [newOrder[index + 1], newOrder[index]];
                                  reorderFields(newOrder.map(f => f.id));
                                }
                              }}
                              disabled={index === customFields.length - 1}
                              className="p-1 text-[#a1a1aa] hover:text-[#f4f4f5] disabled:opacity-30 transition-colors"
                              aria-label="Move down"
                            >
                              <MaterialIcon name="arrow_downward" className="text-sm" />
                            </button>
                          </Tooltip>
                        </div>
                        <div className="flex-1">
                          <div className="font-medium flex items-center gap-2">
                            {field.name}
                            {field.type === 'calculated' && (
                              <span className="text-xs text-blue-400">(Calculated)</span>
                            )}
                            {field.required && <span className="text-red-500 text-xs">*</span>}
                          </div>
                          <div className="text-xs text-[#a1a1aa] capitalize">{field.type}</div>
                        </div>
                        <Tooltip content={field.visible !== false ? 'Hide Field' : 'Show Field'}>
                          <button
                            onClick={() => toggleFieldVisibility(field.id)}
                            className={`p-2 rounded transition-colors ${field.visible !== false ? 'text-green-400 hover:bg-green-500/10' : 'text-[#a1a1aa] hover:bg-[#27272a]'}`}
                          >
                            <MaterialIcon name={field.visible !== false ? 'visibility' : 'visibility_off'} className="text-lg" />
                          </button>
                        </Tooltip>
                      </div>
                      <Tooltip content="Delete Field">
                        <button
                          onClick={() => deleteField(field.id)}
                          className="p-1 text-red-400 hover:bg-red-500/10 rounded ml-2"
                          aria-label="Delete field"
                        >
                          <MaterialIcon name="delete" className="text-lg" />
                        </button>
                      </Tooltip>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {activeTab === 'kanban' && (
            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-[#f4f4f5]">Kanban Configuration</h3>
              <p className="text-sm text-[#a1a1aa]">
                Customize your Kanban board columns and statuses.
              </p>
              <button
                onClick={() => {
                  onClose();
                  onOpenKanbanConfig?.();
                }}
                className={formPrimaryBtnClass}
              >
                Configure Kanban Board
              </button>
            </div>
          )}

          {activeTab === 'automation' && (
            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-[#f4f4f5]">Workflow Automation</h3>
              <p className="text-sm text-[#a1a1aa]">
                Create rules to automate actions based on triggers.
              </p>
              <button
                onClick={() => {
                  onClose();
                  onOpenAutomationRules?.();
                }}
                className={formPrimaryBtnClass}
              >
                Manage Automation Rules
              </button>
            </div>
          )}

          {activeTab === 'ai' && (
            ai ? (
              <AISettingsPanel ai={ai} />
            ) : (
              <p className="text-sm text-[#a1a1aa]">AI settings are unavailable.</p>
            )
          )}

        </div>

        {/* Footer */}
        <div className="p-6 border-t border-[#27272a] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;
