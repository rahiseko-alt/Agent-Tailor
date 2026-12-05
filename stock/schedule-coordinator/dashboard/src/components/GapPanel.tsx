import type { GapDto } from '../lib/api.js';

export interface GapPanelProps {
  gaps: GapDto[];
}

export function GapPanel({ gaps }: GapPanelProps) {
  if (gaps.length === 0) return null;
  return (
    <div className="rounded border border-amber-300 bg-amber-50 p-3">
      <div className="font-bold">警告・要確認（{gaps.length}件）</div>
      <ul className="mt-1 list-disc pl-5 text-sm">
        {gaps.map((g, i) => (
          <li key={`${g.type}-${i}`}>{g.message}</li>
        ))}
      </ul>
    </div>
  );
}
