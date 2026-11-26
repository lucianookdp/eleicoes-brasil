'use client';

import { CompareView } from '@/components/compare-view';
import { Maintenance } from '@/components/maintenance';
import { ARCHIVE } from '@/lib/archive';

export default function ComparePage() {
  return ARCHIVE ? <Maintenance /> : <CompareView />;
}
