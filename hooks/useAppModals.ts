import { useCallback, useState } from 'react';
import { Application } from '../types';

export const useAppModals = () => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isFacultyModalOpen, setIsFacultyModalOpen] = useState(false);
  const [editingApplication, setEditingApplication] = useState<Application | null>(null);
  const [initialTemplateId, setInitialTemplateId] = useState<string | undefined>(undefined);

  const openModal = useCallback((app: Application | null, templateId?: string) => {
    setEditingApplication(app);
    setInitialTemplateId(app ? undefined : templateId);
    setIsModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    setEditingApplication(null);
    setInitialTemplateId(undefined);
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
    initialTemplateId,
    openModal,
    closeModal,
    openFacultyModal,
    closeFacultyModal,
  };
};
