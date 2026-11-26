'use client';

import { HistoryView } from '@/components/history-view';
import { Maintenance } from '@/components/maintenance';
import { ARCHIVE } from '@/lib/archive';

/** The page is about going back to any moment of the count, which the archive does not keep. */
export default function HistoryPage() {
  return ARCHIVE ? <Maintenance /> : <HistoryView />;
}
