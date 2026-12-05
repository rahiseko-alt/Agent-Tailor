import type { FC } from 'react';

export interface StatusBadgeProps { status: string; overdueDays?: number; }

const labels: Record<string, string> = {
  UNSENT: '未送付', SENT: '送付済み', DUE_TODAY: '期限当日', OVERDUE: '期限超過', PAID: '入金済み', PARTIAL: '部分入金',
};
const colors: Record<string, string> = {
  UNSENT: 'bg-gray-200 text-gray-800', SENT: 'bg-blue-100 text-blue-800', DUE_TODAY: 'bg-yellow-100 text-yellow-800',
  OVERDUE: 'bg-red-100 text-red-800', PAID: 'bg-green-100 text-green-800', PARTIAL: 'bg-orange-100 text-orange-800',
};

export const StatusBadge: FC<StatusBadgeProps> = ({ status, overdueDays }) => (
  <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${colors[status] ?? colors.UNSENT}`}>
    {labels[status] ?? status}{status === 'OVERDUE' && overdueDays ? ` ${overdueDays}日` : ''}
  </span>
);
