import { useCallback, useState } from 'react';
import { Application, ApplicationStatus } from '../types';

export const useAppModals = () => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isFacultyModalOpen, setIsFacultyModalOpen] = useState(false);
  const [editingApplication, setEditingApplication] = useState<Application | null>(null);
  const [initialStatus, setInitialStatus] = useState<ApplicationStatus | string | undefined>(undefined);

  const openModal = useCallback((app: Application | null, options?: { initialStatus?: ApplicationStatus | string }) => {
    setEditingApplication(app);
    setInitialStatus(app ? undefined : options?.initialStatus);
    setIsModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    setEditingApplication(null);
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
    initialStatus,
    openModal,
    closeModal,
    openFacultyModal,
    closeFacultyModal,
  };
};
