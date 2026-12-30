import { useCallback, useState } from 'react';
import { Application } from '../types';

export interface OpenModalOptions {
  initialDeadline?: string | null;
}

export const useAppModals = () => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isFacultyModalOpen, setIsFacultyModalOpen] = useState(false);
  const [editingApplication, setEditingApplication] = useState<Application | null>(null);
  const [initialDeadline, setInitialDeadline] = useState<string | null>(null);

  const openModal = useCallback((app: Application | null, options?: OpenModalOptions) => {
    setEditingApplication(app);
    setInitialDeadline(app ? null : (options?.initialDeadline ?? null));
    setIsModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    setEditingApplication(null);
    setInitialDeadline(null);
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
    openModal,
    closeModal,
    openFacultyModal,
    closeFacultyModal,
  };
};
