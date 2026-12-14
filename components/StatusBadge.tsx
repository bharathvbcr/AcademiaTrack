import React from 'react';
import { ApplicationStatus } from '../types';
import { useStatusRegistryContext } from '../contexts/StatusRegistryContext';

interface StatusBadgeProps {
  status: ApplicationStatus | string;
  className?: string;
}

const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className = '' }) => {
  const { getStatusColor, getStatusLabel } = useStatusRegistryContext();
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusColor(status)} ${className}`}>
      {getStatusLabel(status)}
    </span>
  );
};

export default StatusBadge;
