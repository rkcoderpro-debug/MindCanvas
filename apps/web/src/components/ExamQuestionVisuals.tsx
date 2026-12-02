import { useState } from "react";
import type { ExamVisual } from "../lib/examOnline";
import FormulaText from "./FormulaText";

export default function ExamQuestionVisuals({ visuals }: { visuals?: ExamVisual[] }) {
  return visuals?.map((visual, index) => <QuestionVisual visual={visual} key={index}/>);
}

function QuestionVisual({ visual }: { visual: ExamVisual }) {
  const [expanded, setExpanded] = useState(false);
  return <figure className="exam-question-visual" data-expanded={expanded || undefined}>
    <figcaption><FormulaText text={visual.caption}/></figcaption>
    {visual.kind === "table" ? <div className="exam-visual-table" tabIndex={0} aria-label={visual.caption}><table>
      <thead><tr>{visual.headers.map((cell, column) => <th scope="col" key={column}><FormulaText text={cell}/></th>)}</tr></thead>
      <tbody>{visual.rows.map((row, line) => <tr key={line}>{row.map((cell, column) => <td key={column}><FormulaText text={cell}/></td>)}</tr>)}</tbody>
    </table></div> : visual.kind === "image" ? <img src={visual.dataUrl} alt={visual.alt} loading="lazy"/> : <svg viewBox="-8 -8 116 116" role="img" aria-label={visual.alt}>
      {visual.segments.map((segment, i) => <line key={i} x1={segment.from[0]} y1={segment.from[1]} x2={segment.to[0]} y2={segment.to[1]}
        stroke="currentColor" strokeWidth=".7" strokeDasharray={segment.dashed ? "2 2" : undefined}/>)}
      {visual.labels.map((label, i) => <text key={i} x={label.at[0]} y={label.at[1]} fill="currentColor" fontSize="4">{label.text}</text>)}
    </svg>}
    {visual.kind !== "table" && <button type="button" className="text-button" aria-pressed={expanded}
      onClick={() => setExpanded(value => !value)}>{expanded ? "Thu nhỏ hình" : "Phóng to hình"}</button>}
  </figure>;
}
