import { describe, expect, it } from 'vitest';
import { parseCSV } from '../../utils';

describe('parseCSV round-trip fidelity', () => {
  it('maps the primary Status column and is not overwritten by document/test status columns', () => {
    // Column order mirrors exportToCSV: the "Status" column precedes the
    // per-document "* Status" columns. The bug was that `header.includes('status')`
    // let "CV Status" overwrite the application status.
    const csv = [
      'University Name,Program Type,Status,CV Status,GRE Status',
      'MIT,Masters,Submitted,In Progress,Taken',
    ].join('\n');

    const [app] = parseCSV(csv);

    expect(app.universityName).toBe('MIT');
    expect(app.status).toBe('Submitted'); // not "In Progress" from CV Status
    expect(app.programType).toBe('Masters'); // not hardcoded "PhD"
    expect(app.documents?.cv.status).toBe('In Progress');
    expect(app.gre?.status).toBe('Taken');
  });

  it('preserves document statuses for every document column', () => {
    const csv = [
      'University Name,Status,CV Status,SOP Status,Transcripts Status,LOR 1 Status,Writing Sample Status',
      'Stanford,Accepted,Submitted,Completed,Submitted,Not Started,In Progress',
    ].join('\n');

    const [app] = parseCSV(csv);

    expect(app.status).toBe('Accepted');
    expect(app.documents?.cv.status).toBe('Submitted');
    expect(app.documents?.statementOfPurpose.status).toBe('Completed');
    expect(app.documents?.transcripts.status).toBe('Submitted');
    expect(app.documents?.lor1.status).toBe('Not Started');
    expect(app.documents?.writingSample.status).toBe('In Progress');
  });

  it('parses preferred deadline separately from the main deadline', () => {
    const csv = [
      'University Name,Deadline,Preferred Deadline',
      'Berkeley,2026-12-01,2026-11-15',
    ].join('\n');

    const [app] = parseCSV(csv);

    expect(app.deadline).toBe('2026-12-01');
    expect(app.preferredDeadline).toBe('2026-11-15');
  });

  it('handles RFC 4180 multiline quoted notes and escaped quotes without splitting rows', () => {
    const csv = [
      'University Name,Program Name,Status,Notes',
      'MIT,"Computer Science, PhD",Not Started,"Line 1\nLine 2 with ""quoted"" text\r\nLine 3"',
      'Stanford,Electrical Engineering,Interview,"Met with Prof. Smith"',
    ].join('\n');

    const apps = parseCSV(csv);

    expect(apps).toHaveLength(2);
    expect(apps[0].universityName).toBe('MIT');
    expect(apps[0].programName).toBe('Computer Science, PhD');
    expect(apps[0].status).toBe('Not Started');
    expect(apps[0].notes).toBe('Line 1\nLine 2 with "quoted" text\r\nLine 3');
    expect(apps[1].universityName).toBe('Stanford');
    expect(apps[1].status).toBe('Interview');
  });

  it('maps every canonical ApplicationStatus without inverting Not Started or dropping Interview/Withdrawn', () => {
    const statuses = [
      'Not Started',
      'Pursuing',
      'In Progress',
      'Submitted',
      'Interview',
      'Accepted',
      'Rejected',
      'Waitlisted',
      'Withdrawn',
      'Skipping',
      'Attending',
    ];
    const csv = [
      'University Name,Program Name,Status',
      ...statuses.map((s, idx) => `Uni ${idx},Prog ${idx},${s}`),
    ].join('\n');

    const apps = parseCSV(csv);
    expect(apps.map(a => a.status)).toEqual(statuses);
  });

  it('supports CLI camelCase headers from store.rs without programType overwriting programName', () => {
    const cliCsv = [
      'id,universityName,programName,programType,department,location,status,deadline,preferredDeadline,admissionTerm,admissionYear,applicationFee,portalLink,notes',
      'cli-123,Carnegie Mellon University,Machine Learning,PhD,MLD,"Pittsburgh, PA",Pursuing,2026-12-10,2026-12-01,Fall,2027,85,apply.cmu.edu/ml,"Top choice"',
    ].join('\n');

    const [app] = parseCSV(cliCsv);
    expect(app.id).toBe('cli-123');
    expect(app.universityName).toBe('Carnegie Mellon University');
    expect(app.programName).toBe('Machine Learning');
    expect(app.programType).toBe('PhD');
    expect(app.department).toBe('MLD');
    expect(app.location).toBe('Pittsburgh, PA');
    expect(app.status).toBe('Pursuing');
    expect(app.admissionTerm).toBe('Fall');
    expect(app.admissionYear).toBe('2027');
    expect(app.applicationFee).toBe(85);
    expect(app.portalLink).toBe('https://apply.cmu.edu/ml');
    expect(app.notes).toBe('Top choice');
  });

  it('reads back all exportFields.ts columns including University Ranking, Is R1, Faculty Contacts, and Recommenders', () => {
    const csv = [
      'University Name,Program Name,University Ranking,Department Ranking,Is R1,Admission Chance,Decision Deadline,Faculty Contacts,Recommenders,Preferred Faculty,Tags',
      'ETH Zurich,Computer Science,#7,#4,Yes,65,2027-04-15,"Prof. Alice; Prof. Bob","Dr. Carol; Dr. Dan",Prof. Alice,"Reach, Europe"',
    ].join('\n');

    const [app] = parseCSV(csv);
    expect(app.universityRanking).toBe('#7');
    expect(app.departmentRanking).toBe('#4');
    expect(app.isR1).toBe(true);
    expect(app.admissionChance).toBe(65);
    expect(app.decisionDeadline).toBe('2027-04-15');
    expect(app.facultyContacts?.map(f => f.name)).toEqual(['Prof. Alice', 'Prof. Bob']);
    expect(app.recommenders?.map(r => r.name)).toEqual(['Dr. Carol', 'Dr. Dan']);
    expect(app.preferredFaculty).toBe('Prof. Alice');
    expect(app.tags).toEqual(['Reach', 'Europe']);
  });

  it('auto-detects and parses TSV (tab-separated) files', () => {
    const tsv = [
      'University Name\tProgram Name\tStatus\tApplication Fee',
      'Cornell University\tInformation Science\tWithdrawn\t$105',
    ].join('\n');

    const [app] = parseCSV(tsv);
    expect(app.universityName).toBe('Cornell University');
    expect(app.programName).toBe('Information Science');
    expect(app.status).toBe('Withdrawn');
    expect(app.applicationFee).toBe(105);
  });
});
