import { useCallback, useMemo } from 'react';
import { useLocalStorage } from './useLocalStorage';
import { Application } from '../types';
import { AutomationRule, AutomationExecutionLog, AutomationCondition, TriggerData } from '../types/automation';
import { parseLocalDate, startOfToday, todayLocalDateString, toLocalDateString } from '../utils/dateUtils';

export const useAutomation = () => {
  const [rules, setRules] = useLocalStorage<AutomationRule[]>('automation-rules', []);
  const [executionLogs, setExecutionLogs] = useLocalStorage<AutomationExecutionLog[]>('automation-logs', []);

  const enabledRules = useMemo(() => rules.filter(r => r.enabled), [rules]);

  const addRule = useCallback((rule: Omit<AutomationRule, 'id' | 'createdAt' | 'updatedAt' | 'executionCount'>) => {
    const newRule: AutomationRule = {
      ...rule,
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      executionCount: 0,
    };
    setRules(prev => [...prev, newRule]);
    return newRule.id;
  }, [setRules]);

  const updateRule = useCallback((id: string, updates: Partial<AutomationRule>) => {
    setRules(prev => prev.map(r => 
      r.id === id ? { ...r, ...updates, updatedAt: Date.now() } : r
    ));
  }, [setRules]);

  const deleteRule = useCallback((id: string) => {
    setRules(prev => prev.filter(r => r.id !== id));
  }, [setRules]);

  const toggleRule = useCallback((id: string) => {
    setRules(prev => prev.map(r => 
      r.id === id ? { ...r, enabled: !r.enabled, updatedAt: Date.now() } : r
    ));
  }, [setRules]);

  // Check if conditions match
  const checkConditions = useCallback((app: Application, conditions?: AutomationCondition[]): boolean => {
    if (!conditions || conditions.length === 0) return true;

    return conditions.every(condition => {
      const fieldValue = app[condition.field];
      
      switch (condition.operator) {
        case 'equals':
          return fieldValue === condition.value;
        case 'not_equals':
          return fieldValue !== condition.value;
        case 'contains':
          return String(fieldValue || '').toLowerCase().includes(String(condition.value || '').toLowerCase());
        case 'greater_than':
          return Number(fieldValue) > Number(condition.value);
        case 'less_than':
          return Number(fieldValue) < Number(condition.value);
        case 'is_empty':
          return !fieldValue || fieldValue === '';
        case 'is_not_empty':
          return fieldValue !== null && fieldValue !== undefined && fieldValue !== '';
        default:
          return true;
      }
    });
  }, []);

  // Execute actions on an application
  const executeActions = useCallback((app: Application, actions: AutomationRule['actions']): Partial<Application> => {
    const updates: Partial<Application> = {};

    actions.forEach(action => {
      switch (action.type) {
        case 'create_reminder': {
          let reminderDateStr: string;
          if (action.params.date) {
            const parsed = parseLocalDate(action.params.date);
            reminderDateStr = parsed ? toLocalDateString(parsed) : todayLocalDateString();
          } else {
            const reminderDate = startOfToday();
            if (action.params.daysOffset) {
              reminderDate.setDate(reminderDate.getDate() + action.params.daysOffset);
            }
            reminderDateStr = toLocalDateString(reminderDate);
          }
          // Accumulate onto already-applied updates so multiple reminder actions
          // (within or across rules) all take effect instead of overwriting.
          updates.reminders = [
            ...(updates.reminders ?? app.reminders ?? []),
            {
              id: crypto.randomUUID(),
              text: action.params.text || 'Reminder',
              date: reminderDateStr,
              completed: false,
            },
          ];
          break;
        }

        case 'update_status':
          if (action.params.status) {
            updates.status = action.params.status;
          }
          break;

        case 'update_field':
          if (action.params.field && action.params.value !== undefined) {
            (updates as Record<string, unknown>)[action.params.field as string] = action.params.value;
          }
          break;

        case 'add_tag':
          if (action.params.tag) {
            // Build on accumulated tags so prior add/remove actions are kept,
            // and avoid adding a duplicate tag.
            const current = updates.tags ?? app.tags ?? [];
            updates.tags = current.includes(action.params.tag)
              ? current
              : [...current, action.params.tag];
          }
          break;

        case 'remove_tag':
          if (action.params.tag) {
            updates.tags = (updates.tags ?? app.tags ?? []).filter(t => t !== action.params.tag);
          }
          break;
      }
    });

    return updates;
  }, []);

  // Execute rules for an application
  const executeRules = useCallback((
    app: Application,
    trigger: AutomationRule['trigger'],
    triggerData?: TriggerData
  ): Partial<Application> | null => {
    const applicableRules = enabledRules.filter(rule => {
      if (rule.trigger !== trigger) return false;

      // Check trigger-specific conditions
      if (trigger === 'status_changed' && rule.triggerParams?.status) {
        if (triggerData?.newStatus !== rule.triggerParams.status) return false;
      }

      if (trigger === 'field_updated' && rule.triggerParams?.field) {
        if (triggerData?.field !== rule.triggerParams.field) return false;
      }

      return checkConditions(app, rule.conditions);
    });

    if (applicableRules.length === 0) return null;

    // Combine all actions from applicable rules
    const allActions = applicableRules.flatMap(rule => rule.actions);
    const updates = executeActions(app, allActions);

    // Log execution
    applicableRules.forEach(rule => {
      const log: AutomationExecutionLog = {
        id: crypto.randomUUID(),
        ruleId: rule.id,
        ruleName: rule.name,
        applicationId: app.id,
        timestamp: Date.now(),
        success: true,
        actionsExecuted: rule.actions.map(a => a.type),
      };
      setExecutionLogs(prev => [...prev.slice(-99), log]); // Keep last 100 logs
      setRules(prev => prev.map(r =>
        r.id === rule.id
          ? { ...r, executionCount: r.executionCount + 1, lastExecuted: Date.now(), updatedAt: Date.now() }
          : r
      ));
    });

    return updates;
  }, [enabledRules, checkConditions, executeActions, setExecutionLogs, setRules]);

  const clearLogs = useCallback(() => {
    setExecutionLogs([]);
  }, [setExecutionLogs]);

  return {
    rules,
    enabledRules,
    executionLogs,
    addRule,
    updateRule,
    deleteRule,
    toggleRule,
    executeRules,
    clearLogs,
  };
};
