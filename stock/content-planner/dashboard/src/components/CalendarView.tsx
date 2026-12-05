import { useEffect, useState } from "react";
import type { StateData } from "../lib/api";
import { api, type CalendarWeekData } from "../lib/api";

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${`${d.getUTCMonth() + 1}`.padStart(2, "0")}`;
}

export function CalendarView({ state, reloadKey }: { state: StateData; reloadKey: number }) {
  const [month, setMonth] = useState(state.month);
  const [weeks, setWeeks] = useState<CalendarWeekData[]>(state.calendar);

  useEffect(() => {
    if (month === state.month) {
      setWeeks(state.calendar);
      return;
    }
    api.getCalendar(month).then((r) => setWeeks(r.weeks)).catch(() => setWeeks([]));
  }, [month, state, reloadKey]);

  const idleCount = weeks.filter((w) => w.idle).length;

  return (
    <section className="rounded border bg-white p-4">
      <div className="mb-3 flex items-center gap-3">
        <h2 className="font-bold">投稿カレンダー</h2>
        <button
          type="button"
          className="rounded border px-2 py-0.5 text-sm"
          onClick={() => setMonth(shiftMonth(month, -1))}
        >
          前の月
        </button>
        <span className="text-sm font-semibold">{month}</span>
        <button
          type="button"
          className="rounded border px-2 py-0.5 text-sm"
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          次の月
        </button>
        {idleCount > 0 && (
          <span className="text-sm text-red-700">
            発信が止まっている週が {idleCount} 件あります
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead>
            <tr>
              {["月", "火", "水", "木", "金", "土", "日"].map((d) => (
                <th key={d} className="border bg-gray-50 px-2 py-1 text-left">
                  {d}
                </th>
              ))}
              <th className="border bg-gray-50 px-2 py-1 text-left">週の状態</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.start} className={w.idle ? "bg-red-50" : ""}>
                {w.days.map((d) => (
                  <td
                    key={d.date}
                    className={`border px-2 py-1 align-top ${d.inMonth ? "" : "text-gray-300"}`}
                  >
                    <div>{d.date.slice(8)}</div>
                    {d.drafts.map((dr) => (
                      <div
                        key={dr.id}
                        className={`mt-1 break-all rounded px-1 py-0.5 ${
                          dr.status === "used" ? "bg-green-100" : "bg-blue-100"
                        }`}
                      >
                        {dr.title}
                      </div>
                    ))}
                  </td>
                ))}
                <td className="border px-2 py-1 align-top">
                  {w.idle ? (
                    <span className="font-semibold text-red-700">止まっています（要確認）</span>
                  ) : (
                    <span className="text-green-700">下書きあり</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
