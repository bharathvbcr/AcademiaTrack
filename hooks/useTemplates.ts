import { useCallback, useEffect, useRef, useState } from 'react';
import { Application, ProgramType, DocumentStatus, TestStatus, ApplicationFeeWaiverStatus } from '../types';
import { readJsonFromStorage, writeJsonToStorageOrThrow } from '../utils/browserStorage';

const TEMPLATES_STORAGE_KEY = 'application-templates';
type TemplateListener = (next: ApplicationTemplate[]) => void;
const templateListeners = new Set<TemplateListener>();

export interface ApplicationTemplate {
  id: string;
  name: string;
  description?: string;
  programType: ProgramType;
  defaultValues: Partial<Application>;
  createdAt: string;
  lastUsed?: string;
  useCount: number;
}

const defaultTemplates: ApplicationTemplate[] = [
  {
    id: 'phd-cs',
    name: 'PhD in Computer Science',
    description: 'Template for PhD applications in Computer Science',
    programType: ProgramType.PhD,
    defaultValues: {
      programType: ProgramType.PhD,
      applicationFee: 75,
      feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
      gre: { status: TestStatus.Required },
      englishTest: { type: 'TOEFL', status: TestStatus.Required },
      documents: {
        cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor1: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor2: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor3: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      },
      isR1: true,
    },
    createdAt: new Date().toISOString(),
    useCount: 0,
  },
  {
    id: 'masters-funded',
    name: 'Master\'s with Funding',
    description: 'Template for Master\'s programs with funding opportunities',
    programType: ProgramType.Masters,
    defaultValues: {
      programType: ProgramType.Masters,
      applicationFee: 60,
      feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
      gre: { status: TestStatus.Required },
      englishTest: { type: 'TOEFL', status: TestStatus.Required },
      documents: {
        cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor1: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor2: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
        writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      },
    },
    createdAt: new Date().toISOString(),
    useCount: 0,
  },
];

export const useTemplates = () => {
  const [templates, setTemplatesState] = useState<ApplicationTemplate[]>(() => {
    const stored = readJsonFromStorage<ApplicationTemplate[]>(TEMPLATES_STORAGE_KEY);
    return stored ?? defaultTemplates;
  });
  const templatesRef = useRef<ApplicationTemplate[]>(templates);
  templatesRef.current = templates;

  useEffect(() => {
    const listener: TemplateListener = (next) => {
      templatesRef.current = next;
      setTemplatesState(next);
    };
    templateListeners.add(listener);
    return () => {
      templateListeners.delete(listener);
    };
  }, []);

  const setTemplates = useCallback((updater: React.SetStateAction<ApplicationTemplate[]>) => {
    const next = updater instanceof Function ? updater(templatesRef.current) : updater;
    writeJsonToStorageOrThrow(TEMPLATES_STORAGE_KEY, next);
    templatesRef.current = next;
    templateListeners.forEach(listener => listener(next));
  }, []);

  const createTemplate = useCallback((name: string, description: string, defaultValues: Partial<Application>) => {
    const newTemplate: ApplicationTemplate = {
      id: crypto.randomUUID(),
      name,
      description,
      programType: defaultValues.programType || ProgramType.PhD,
      defaultValues,
      createdAt: new Date().toISOString(),
      useCount: 0,
    };
    setTemplates(prev => [...prev, newTemplate]);
    return newTemplate.id;
  }, [setTemplates]);

  const updateTemplate = useCallback((id: string, updates: Partial<ApplicationTemplate>) => {
    setTemplates(prev => prev.map(t => t.id === id ? { ...t, ...updates } : t));
  }, [setTemplates]);

  const deleteTemplate = useCallback((id: string) => {
    setTemplates(prev => prev.filter(t => t.id !== id));
  }, [setTemplates]);

  const useTemplate = useCallback((id: string): Partial<Application> | null => {
    const template = templates.find(t => t.id === id);
    if (template) {
      setTemplates(prev => prev.map(t => 
        t.id === id 
          ? { ...t, lastUsed: new Date().toISOString(), useCount: t.useCount + 1 }
          : t
      ));
      return template.defaultValues;
    }
    return null;
  }, [templates, setTemplates]);

  const createFromApplication = useCallback((name: string, application: Application) => {
    const defaultValues: Partial<Application> = {
      programType: application.programType,
      feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
      gre: { status: application.gre.status },
      englishTest: { type: application.englishTest.type, status: application.englishTest.status },
      documents: Object.fromEntries(Object.entries(application.documents).map(([k, v]) => [k, { required: (v as { required: boolean }).required, status: DocumentStatus.NotStarted, submitted: null }])) as Application['documents'],
      isR1: application.isR1,
      department: application.department,
    };
    return createTemplate(name, `Template created from ${application.universityName}`, defaultValues);
  }, [createTemplate]);

  return {
    templates,
    createTemplate,
    updateTemplate,
    deleteTemplate,
    useTemplate,
    createFromApplication,
  };
};
