import type { Gap } from "@content-planner/shared";

export function GapPanel({ gaps }: { gaps: Gap[] }) {
  if (gaps.length === 0) return null;
  return (
    <section className="rounded border border-amber-300 bg-amber-50 p-4">
      <h2 className="mb-2 font-bold text-amber-900">要確認（{gaps.length}件）</h2>
      <ul className="list-inside list-disc text-sm text-amber-900">
        {gaps.map((g, i) => (
          <li key={`${g.code}-${i}`}>{g.message}</li>
        ))}
      </ul>
    </section>
  );
}
