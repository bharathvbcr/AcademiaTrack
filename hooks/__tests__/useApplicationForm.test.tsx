import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  useApplicationForm,
  emptyApplication,
  getApplicationDraftKey,
  clearApplicationDraft,
} from '../useApplicationForm';
import { Application, ProgramType } from '../../types';

const makeApp = (overrides: Partial<Application> = {}): Application => ({
  ...emptyApplication,
  id: 'app-123',
  universityName: 'MIT',
  programName: 'Computer Science',
  programType: ProgramType.PhD,
  ...overrides,
});

describe('useApplicationForm', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('starts clean and marks form dirty when a field changes', () => {
    const { result } = renderHook(() => useApplicationForm(true));

    expect(result.current.isDirty).toBe(false);
    expect(result.current.hasDraft).toBe(false);

    act(() => {
      result.current.handleChange({
        target: { name: 'universityName', value: 'Stanford University' },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDirty).toBe(true);
    const saved = window.sessionStorage.getItem(getApplicationDraftKey());
    expect(saved).not.toBeNull();
    expect(JSON.parse(saved!).universityName).toBe('Stanford University');

    // Reverting to initial value makes the form clean and clears the draft
    act(() => {
      result.current.handleChange({
        target: { name: 'universityName', value: '' },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDirty).toBe(false);
    expect(window.sessionStorage.getItem(getApplicationDraftKey())).toBeNull();
  });

  it('scopes drafts by application id and restores them on reopen', () => {
    const app = makeApp();
    const key = getApplicationDraftKey(app.id);

    const { result, rerender } = renderHook(
      ({ isOpen, applicationToEdit }) => useApplicationForm(isOpen, applicationToEdit),
      { initialProps: { isOpen: true, applicationToEdit: app } }
    );

    expect(result.current.isDirty).toBe(false);

    act(() => {
      result.current.handleChange({
        target: { name: 'department', value: 'EECS' },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDirty).toBe(true);
    expect(window.sessionStorage.getItem(key)).toContain('EECS');
    expect(window.sessionStorage.getItem(getApplicationDraftKey())).toBeNull();

    // Close and reopen the same application
    rerender({ isOpen: false, applicationToEdit: app });
    rerender({ isOpen: true, applicationToEdit: app });

    expect(result.current.hasDraft).toBe(true);
    expect(result.current.isDirty).toBe(true);
    expect(result.current.appData.department).toBe('EECS');
  });

  it('discardDraft restores baseline values and removes stored draft', () => {
    const app = makeApp({ department: 'CS' });
    const key = getApplicationDraftKey(app.id);

    const { result } = renderHook(() => useApplicationForm(true, app));

    act(() => {
      result.current.handleChange({
        target: { name: 'department', value: 'Physics' },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDirty).toBe(true);
    expect(window.sessionStorage.getItem(key)).not.toBeNull();

    act(() => {
      result.current.discardDraft();
    });

    expect(result.current.isDirty).toBe(false);
    expect(result.current.hasDraft).toBe(false);
    expect(result.current.appData.department).toBe('CS');
    expect(window.sessionStorage.getItem(key)).toBeNull();
  });

  it('clearDraft removes stored draft and prevents immediate re-persistence', () => {
    const key = getApplicationDraftKey();
    const { result } = renderHook(() => useApplicationForm(true));

    act(() => {
      result.current.handleChange({
        target: { name: 'universityName', value: 'Harvard' },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    expect(window.sessionStorage.getItem(key)).not.toBeNull();

    act(() => {
      result.current.clearDraft();
    });

    expect(result.current.hasDraft).toBe(false);
    expect(window.sessionStorage.getItem(key)).toBeNull();
  });

  it('clearApplicationDraft removes draft for a specific application id', () => {
    const key = getApplicationDraftKey('app-999');
    window.sessionStorage.setItem(key, JSON.stringify({ universityName: 'Draft' }));

    clearApplicationDraft('app-999');
    expect(window.sessionStorage.getItem(key)).toBeNull();
  });

  it('tolerates sessionStorage quota and security errors without breaking editing', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    try {
      const { result } = renderHook(() => useApplicationForm(true));
      act(() => {
        result.current.handleChange({
          target: { name: 'universityName', value: 'Caltech' },
        } as React.ChangeEvent<HTMLInputElement>);
      });

      expect(result.current.appData.universityName).toBe('Caltech');
      expect(result.current.isDirty).toBe(true);
    } finally {
      setItemSpy.mockRestore();
      getItemSpy.mockRestore();
    }
  });
});
