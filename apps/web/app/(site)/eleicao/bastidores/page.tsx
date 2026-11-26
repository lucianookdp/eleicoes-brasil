'use client';

import { Maintenance } from '@/components/maintenance';
import { OperationsView } from '@/components/operations-view';
import { ARCHIVE } from '@/lib/archive';

export default function OperationsPage() {
  return ARCHIVE ? <Maintenance /> : <OperationsView />;
}
