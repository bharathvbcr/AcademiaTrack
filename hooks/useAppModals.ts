import { useCallback, useState } from 'react';
import { Application, ApplicationStatus } from '../types';

export interface OpenModalOptions {
  initialDeadline?: string | null;
  initialStatus?: ApplicationStatus | string;
}

export const useAppModals = () => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isFacultyModalOpen, setIsFacultyModalOpen] = useState(false);
  const [editingApplication, setEditingApplication] = useState<Application | null>(null);
  const [initialDeadline, setInitialDeadline] = useState<string | null>(null);
  const [initialStatus, setInitialStatus] = useState<ApplicationStatus | string | undefined>(undefined);

  const openModal = useCallback((app: Application | null, options?: OpenModalOptions) => {
    setEditingApplication(app);
    setInitialDeadline(app ? null : (options?.initialDeadline ?? null));
    setInitialStatus(app ? undefined : options?.initialStatus);
    setIsModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    setEditingApplication(null);
    setInitialDeadline(null);
    setInitialStatus(undefined);
  }, []);

  const openFacultyModal = useCallback(() => {
    setIsFacultyModalOpen(true);
  }, []);

  const closeFacultyModal = useCallback(() => {
    setIsFacultyModalOpen(false);
  }, []);

  return {
    isModalOpen,
    isFacultyModalOpen,
    editingApplication,
    initialDeadline,
    initialStatus,
    openModal,
    closeModal,
    openFacultyModal,
    closeFacultyModal,
  };
};
