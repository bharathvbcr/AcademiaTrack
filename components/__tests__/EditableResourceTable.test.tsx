import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FacultyView from '../FacultyView';
import RecommendersView from '../RecommendersView';
import { ensureApplicationDefaults } from '../../utils/applicationDefaults';
import { Application, FacultyContactStatus, RecommenderStatus } from '../../types';

const makeApp = (overrides: Partial<Application>): Application =>
  ensureApplicationDefaults({
    id: overrides.id || 'app-1',
    universityName: overrides.universityName || 'CMU',
    programName: overrides.programName || 'Robotics PhD',
    ...overrides,
  } as Application);

describe('EditableResourceTable in FacultyView and RecommendersView', () => {
  it('supports inline editing and header/empty-state Add Faculty CTAs in FacultyView', () => {
    const appWithFaculty = makeApp({
      id: 'cmu',
      facultyContacts: [
        {
          id: 'fac-1',
          name: 'Dr. Alice',
          website: '',
          email: 'alice@cmu.edu',
          researchArea: 'Vision',
          contactStatus: FacultyContactStatus.Emailed,
          contactDate: '2025-10-01',
          interviewDate: null,
          interviewNotes: '',
          questions: '',
          answers: '',
        },
      ],
    });

    const updateApplication = vi.fn();
    const onAddFaculty = vi.fn();

    render(
      <FacultyView
        applications={[appWithFaculty]}
        updateApplication={updateApplication}
        openModal={vi.fn()}
        onAddFaculty={onAddFaculty}
      />
    );

    // Header Add Faculty trigger works
    fireEvent.click(screen.getByRole('button', { name: /Add Faculty/i }));
    expect(onAddFaculty).toHaveBeenCalledTimes(1);

    // Inline edit row
    fireEvent.click(screen.getByRole('button', { name: 'Edit Dr. Alice' }));
    const nameInput = screen.getByLabelText('Faculty name');
    fireEvent.change(nameInput, { target: { value: 'Prof. Alice Smith' } });
    fireEvent.change(screen.getByLabelText('Research area'), { target: { value: '3D Vision' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Dr. Alice' }));

    expect(updateApplication).toHaveBeenCalledTimes(1);
    const updated = updateApplication.mock.calls[0][0] as Application;
    expect(updated.facultyContacts[0].name).toBe('Prof. Alice Smith');
    expect(updated.facultyContacts[0].researchArea).toBe('3D Vision');
  });

  it('supports inline editing and inline Add Recommender CTA in RecommendersView', () => {
    const emptyApp = makeApp({ id: 'mit', universityName: 'MIT', recommenders: [] });
    const updateApplication = vi.fn();

    const { rerender } = render(
      <RecommendersView
        applications={[emptyApp]}
        updateApplication={updateApplication}
        openModal={vi.fn()}
      />
    );

    // Empty state renders an actionable Add Recommender CTA
    const addButtons = screen.getAllByRole('button', { name: /Add Recommender/i });
    expect(addButtons.length).toBeGreaterThanOrEqual(2); // header + empty state

    fireEvent.click(addButtons[0]);
    fireEvent.change(screen.getByLabelText('New recommender name'), { target: { value: 'Prof. Turing' } });
    fireEvent.change(screen.getByLabelText('New recommender email'), { target: { value: 'turing@mit.edu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Recommender' }));

    expect(updateApplication).toHaveBeenCalledTimes(1);
    const addedApp = updateApplication.mock.calls[0][0] as Application;
    expect(addedApp.recommenders).toHaveLength(1);
    expect(addedApp.recommenders?.[0].name).toBe('Prof. Turing');

    // Rerender with the added recommender and test inline editing
    rerender(
      <RecommendersView
        applications={[addedApp]}
        updateApplication={updateApplication}
        openModal={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit Prof. Turing' }));
    fireEvent.change(screen.getByLabelText('Recommender title'), { target: { value: 'Department Chair' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Prof. Turing' }));

    expect(updateApplication).toHaveBeenCalledTimes(2);
    const editedApp = updateApplication.mock.calls[1][0] as Application;
    expect(editedApp.recommenders?.[0].title).toBe('Department Chair');
  });
});
