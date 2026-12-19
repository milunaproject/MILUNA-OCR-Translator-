import { AlertCircle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { QueueItemStatus } from '../../types/miluna';

const STATUS_CONFIG: Record<
  QueueItemStatus,
  { label: string; colorClass: string; Icon: typeof Clock }
> = {
  queued: {
    label: 'Menunggu',
    colorClass: 'text-[var(--miluna-ink-muted)]',
    Icon: Clock,
  },
  processing: {
    label: 'Sedang diproses',
    colorClass: 'text-[var(--miluna-blue-text)]',
    Icon: Loader2,
  },
  done: {
    label: 'Berhasil',
    colorClass: 'text-[var(--miluna-success-text)]',
    Icon: CheckCircle2,
  },
  error: {
    label: 'Gagal',
    colorClass: 'text-[var(--miluna-error-text)]',
    Icon: AlertCircle,
  },
};

export function StatusText({ status }: { status: QueueItemStatus }) {
  const { label, colorClass, Icon } = STATUS_CONFIG[status];
  return (
    <span className={`inline-flex items-center gap-1 font-medium ${colorClass}`}>
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${status === 'processing' ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}
