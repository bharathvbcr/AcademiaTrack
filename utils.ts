import { Application } from './types';
import { getFieldLabel, getFieldValue } from './utils/exportFields';
import {
  autoMapHeaders,
  mapRowsToApplicationsSync,
  parseDelimitedText,
} from './utils/importIngestion';

// Helper function to escape CSV cell content
const escapeCsvCell = (cell: string | number | boolean | null | undefined): string => {
  const cellStr = String(cell === null || cell === undefined ? '' : cell);
  // If the string contains a comma, double quote, or newline, wrap it in double quotes.
  if (/[",\n]/.test(cellStr)) {
    // Also, double up any existing double quotes within the string.
    return `"${cellStr.replace(/"/g, '""')}"`;
  }
  return cellStr;
};

export const exportToCSV = (applications: Application[], selectedFields?: string[]) => {
  // Use selected fields or default to all common fields
  const fields = selectedFields || [
    'universityName', 'programName', 'programType', 'department', 'location',
    'status', 'deadline', 'preferredDeadline', 'applicationFee', 'feeWaiverStatus',
    'portalLink', 'universityRanking', 'departmentRanking', 'isR1',
    'cv', 'statementOfPurpose', 'transcripts', 'lor1', 'lor2', 'lor3', 'writingSample',
    'greStatus', 'englishTestType', 'englishTestStatus',
    'facultyContacts', 'preferredFaculty', 'notes'
  ];

  const headers = fields.map(fieldId => getFieldLabel(fieldId));
  const rows = applications.map(app => 
    fields.map(fieldId => {
      const value = getFieldValue(app, fieldId);
      return escapeCsvCell(value);
    })
  );

  const csvContent = [
    headers.join(','),
    ...rows.map(row => row.join(','))
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  if (link.href) {
    URL.revokeObjectURL(link.href);
  }
  link.href = URL.createObjectURL(blob);
  link.setAttribute('download', 'applications.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const chunk = <T>(arr: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(arr.length / size) }, (v, i) =>
    arr.slice(i * size, i * size + size)
  );

export const sanitizeURL = (url: string): string => {
  if (!url) return '';
  const trimmedUrl = url.trim();
  if (/^javascript:/i.test(trimmedUrl) || /^data:/i.test(trimmedUrl)) return '';
  if (trimmedUrl.startsWith('http://') || trimmedUrl.startsWith('https://') || trimmedUrl.startsWith('mailto:')) {
    return trimmedUrl;
  }
  return `https://${trimmedUrl}`;
};

export const parseCSV = (csvText: string): Partial<Application>[] => {
  const rows = parseDelimitedText(csvText);
  if (rows.length < 2) return [];

  const [headers, ...dataRows] = rows;
  const columnMapping = autoMapHeaders(headers);
  const { valid } = mapRowsToApplicationsSync(dataRows, columnMapping);
  return valid.map(entry => entry.application);
};
