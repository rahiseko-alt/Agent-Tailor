import type { FC } from 'react';

export interface StatusBadgeProps {
  status: string;
  daysLeft: number | null;
}

const styles: Record<string, string> = {
  DRAFT: 'bg-gray-200 text-gray-700',
  SENT: 'bg-blue-100 text-blue-800',
  ACCEPTED: 'bg-green-100 text-green-800',
  DECLINED: 'bg-red-100 text-red-800',
  EXPIRED: 'bg-orange-100 text-orange-800',
};

const labels: Record<string, string> = {
  DRAFT: '下書き',
  SENT: '送付済み',
  ACCEPTED: '承諾',
  DECLINED: '辞退',
  EXPIRED: '期限切れ',
};

export const StatusBadge: FC<StatusBadgeProps> = ({ status, daysLeft }) => (
  <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${styles[status] ?? styles.DRAFT}`}>
    {labels[status] ?? status}
    {(status === 'SENT' || status === 'DRAFT') && daysLeft !== null && `（あと${daysLeft}日）`}
    {status === 'EXPIRED' && daysLeft !== null && `（${-daysLeft}日超過）`}
  </span>
);
