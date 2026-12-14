import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import DataValidationPanel from '../DataValidationPanel';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeApplicationWithIssue = (): Application => ({
  id: 'app-1',
  universityName: 'Test University',
  programName: '',
  programType: ProgramType.PhD,
  department: 'Computer Science',
  location: 'Test City',
  isR1: false,
  universityRanking: '',
  departmentRanking: '',
  status: ApplicationStatus.NotStarted,
  deadline: null,
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 75,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: 'not-a-url',
  documents: {
    cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
  },
  gre: { status: TestStatus.NotApplicable },
  englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  facultyContacts: [],
  recommenders: [],
  reminders: [],
  notes: '',
  tags: [],
  customFields: {},
});

describe('DataValidationPanel', () => {
  it('derives toggle button accessible name from visible text starting with Data Validation without icon ligature text', () => {
    render(<DataValidationPanel applications={[makeApplicationWithIssue()]} />);

    const toggle = screen.getByRole('button', { name: /^Data Validation\b/i });
    expect(toggle).not.toHaveAttribute('aria-label');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'validation-panel-content');

    // Decorative MaterialIcon ligatures must be hidden from assistive technologies
    const ruleIcon = screen.getByText('rule');
    expect(ruleIcon).toHaveAttribute('aria-hidden', 'true');
    const expandIcon = screen.getByText('expand_more');
    expect(expandIcon).toHaveAttribute('aria-hidden', 'true');

    // Accessible name must not include the raw "rule" icon ligature
    expect(screen.queryByRole('button', { name: /\brule\b/i })).not.toBeInTheDocument();
  });

  it('toggles validation details and updates aria-expanded on click', () => {
    render(<DataValidationPanel applications={[makeApplicationWithIssue()]} />);

    const toggle = screen.getByRole('button', { name: /^Data Validation\b/i });
    expect(screen.queryByText('Program name is required')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Program name is required')).toBeInTheDocument();
    expect(screen.getByText('expand_less')).toHaveAttribute('aria-hidden', 'true');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Program name is required')).not.toBeInTheDocument();
  });
});
