import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  FacultyContactStatus,
  ProgramType,
  TestStatus,
} from '../types';
import { ensureApplicationDefaults } from './applicationDefaults';

export const SAMPLE_DATA_TAG = 'Sample Data';

export const isSampleApplication = (app: Application): boolean =>
  Array.isArray(app.tags) && app.tags.includes(SAMPLE_DATA_TAG);

function formatFutureDate(daysFromNow: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Creates a small set of clearly tagged sample applications tailored to the
 * user's chosen default program type. Every record includes SAMPLE_DATA_TAG
 * so it can be removed cleanly without touching user-created applications.
 */
export function createSampleApplications(defaultProgramType: ProgramType): Application[] {
  const isMasters = defaultProgramType === ProgramType.Masters;
  const programLabel = isMasters ? 'M.S. in Computer Science' : 'Computer Science';
  const secondProgramLabel = isMasters ? 'M.S. in Data Science' : 'Machine Learning & Systems';
  const thirdProgramLabel = isMasters ? 'M.S. in Robotics' : 'Human-Computer Interaction';
  const admissionYear = String(new Date().getFullYear() + 1);

  const rawSamples: Application[] = [
    {
      id: crypto.randomUUID(),
      universityName: 'Stanford University',
      programName: programLabel,
      programType: defaultProgramType,
      department: 'Computer Science',
      location: 'Stanford, CA',
      isR1: true,
      universityRanking: '2',
      departmentRanking: '1',
      status: ApplicationStatus.InProgress,
      deadline: formatFutureDate(18),
      preferredDeadline: null,
      admissionTerm: 'Fall',
      admissionYear,
      applicationFee: isMasters ? 125 : 125,
      feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
      portalLink: 'https://gradadmissions.stanford.edu',
      documents: {
        cv: { required: true, status: DocumentStatus.ReadyToSubmit, submitted: null },
        statementOfPurpose: { required: true, status: DocumentStatus.Drafting, submitted: null },
        transcripts: { required: true, status: DocumentStatus.Submitted, submitted: new Date().toISOString().split('T')[0] },
        lor1: { required: true, status: DocumentStatus.Drafting, submitted: null },
        lor2: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor3: { required: !isMasters, status: DocumentStatus.NotStarted, submitted: null },
        writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      },
      facultyContacts: [
        {
          id: crypto.randomUUID(),
          name: 'Prof. Elena Vance',
          website: '',
          email: 'evance@example.edu',
          researchArea: 'Distributed Systems & ML',
          contactStatus: FacultyContactStatus.PositiveReply,
          contactDate: formatFutureDate(-10),
          interviewDate: null,
        },
      ],
      notes: 'Sample application — explore how AcademiaTrack tracks deadlines, documents, and outreach.',
      tags: [SAMPLE_DATA_TAG, 'Dream School'],
      gre: { status: TestStatus.Waived },
      englishTest: { type: 'TOEFL', status: TestStatus.NotApplicable },
    },
    {
      id: crypto.randomUUID(),
      universityName: 'University of Washington',
      programName: secondProgramLabel,
      programType: defaultProgramType,
      department: 'Paul G. Allen School',
      location: 'Seattle, WA',
      isR1: true,
      universityRanking: '18',
      departmentRanking: '6',
      status: ApplicationStatus.Pursuing,
      deadline: formatFutureDate(32),
      preferredDeadline: null,
      admissionTerm: 'Fall',
      admissionYear,
      applicationFee: 85,
      feeWaiverStatus: ApplicationFeeWaiverStatus.Requested,
      portalLink: 'https://grad.uw.edu',
      documents: {
        cv: { required: true, status: DocumentStatus.Drafting, submitted: null },
        statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        transcripts: { required: true, status: DocumentStatus.ReadyToSubmit, submitted: null },
        lor1: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor2: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor3: { required: !isMasters, status: DocumentStatus.NotStarted, submitted: null },
        writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      },
      facultyContacts: [],
      notes: 'Sample application — fee waiver requested.',
      tags: [SAMPLE_DATA_TAG, 'Target'],
      gre: { status: TestStatus.NotApplicable },
      englishTest: { type: 'TOEFL', status: TestStatus.NotApplicable },
    },
    {
      id: crypto.randomUUID(),
      universityName: 'Carnegie Mellon University',
      programName: thirdProgramLabel,
      programType: defaultProgramType,
      department: 'School of Computer Science',
      location: 'Pittsburgh, PA',
      isR1: true,
      universityRanking: '21',
      departmentRanking: '2',
      status: ApplicationStatus.NotStarted,
      deadline: formatFutureDate(45),
      preferredDeadline: null,
      admissionTerm: 'Fall',
      admissionYear,
      applicationFee: 100,
      feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
      portalLink: 'https://www.cs.cmu.edu',
      documents: {
        cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor1: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor2: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor3: { required: !isMasters, status: DocumentStatus.NotStarted, submitted: null },
        writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      },
      facultyContacts: [],
      notes: 'Sample application — remove anytime using the Sample Data banner.',
      tags: [SAMPLE_DATA_TAG, 'Reach'],
      gre: { status: TestStatus.Required },
      englishTest: { type: 'TOEFL', status: TestStatus.NotApplicable },
    },
  ];

  return rawSamples.map(ensureApplicationDefaults);
}
