import { formatClock } from "../../../lib/transcript";
import type { CaptionEntry } from "../../../lib/types";

export default function TranscriptLine({ entry, origin }: { entry: CaptionEntry; origin: number }) {
  const clock = formatClock(Math.max(0, (entry.t - origin) / 1000));
  return (
    <div className="tline py-0.5 break-words">
      <span className="tclock mr-1.5 text-[11.5px] tabular-nums text-slate-500">{clock}</span>
      {entry.speaker ? <span className="tspeaker font-semibold">{entry.speaker}：</span> : null}
      <span className="ttext">{entry.text}</span>
    </div>
  );
}
