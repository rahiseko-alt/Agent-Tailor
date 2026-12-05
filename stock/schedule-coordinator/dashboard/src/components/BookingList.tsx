import type { BookingDto, BookingStatus } from '../lib/api.js';

export interface BookingListProps {
  bookings: BookingDto[];
  onChangeStatus: (id: string, status: BookingStatus) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const statusLabel: Record<BookingStatus, string> = {
  cancelled: 'キャンセル',
  confirmed: '確定',
  declined: '辞退',
  tentative: '仮押さえ',
};

export function BookingList({ bookings, onChangeStatus, onDelete }: BookingListProps) {
  const visible = bookings.filter((b) => b.status === 'tentative' || b.status === 'confirmed');
  const closed = bookings.filter((b) => b.status === 'declined' || b.status === 'cancelled');
  return (
    <div className="rounded border bg-white p-3">
      <div className="font-bold">予定の一覧</div>
      {visible.length === 0 && <div className="mt-2 text-sm text-gray-400">進行中の予定はありません</div>}
      <div className="mt-2 space-y-2">
        {visible.map((b) => (
          <div key={b.id} className="rounded border p-2 text-sm">
            <div>
              {b.date} {b.startTime}〜{b.endTime}「{b.title}」 {b.counterpartName}
              <span className="ml-2 rounded bg-gray-100 px-1">{statusLabel[b.status]}</span>
            </div>
            <div className="mt-1 space-x-2">
              {b.status === 'tentative' && (
                <button type="button" className="rounded bg-green-600 px-2 py-0.5 text-white" onClick={() => void onChangeStatus(b.id, 'confirmed')}>確定する</button>
              )}
              {b.status === 'tentative' && (
                <button type="button" className="rounded bg-gray-500 px-2 py-0.5 text-white" onClick={() => { if (window.confirm('このリクエストを辞退にしますか？')) void onChangeStatus(b.id, 'declined'); }}>辞退</button>
              )}
              {b.status === 'confirmed' && (
                <button type="button" className="rounded bg-gray-500 px-2 py-0.5 text-white" onClick={() => { if (window.confirm('この予定をキャンセルにしますか？')) void onChangeStatus(b.id, 'cancelled'); }}>キャンセル</button>
              )}
              <button type="button" className="text-red-600 underline" onClick={() => { if (window.confirm('この予定を削除しますか？元に戻せません。')) void onDelete(b.id); }}>削除</button>
            </div>
          </div>
        ))}
      </div>
      {closed.length > 0 && (
        <div className="mt-3 text-xs text-gray-500">
          終了分: {closed.map((b) => `${b.date}「${b.title}」(${statusLabel[b.status]})`).join('、')}
        </div>
      )}
    </div>
  );
}
