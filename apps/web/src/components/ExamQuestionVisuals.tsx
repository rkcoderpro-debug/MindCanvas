import { useState } from "react";
import type { ExamVisual } from "../lib/examOnline";
import FormulaText from "./FormulaText";

export default function ExamQuestionVisuals({ visuals }: { visuals?: ExamVisual[] }) {
  return visuals?.map((visual, index) => <QuestionVisual visual={visual} key={index}/>);
}

function QuestionVisual({ visual }: { visual: ExamVisual }) {
  const [expanded, setExpanded] = useState(false);
  return <figure className="exam-question-visual" data-kind={visual.kind} data-expanded={expanded || undefined}>
    <figcaption><FormulaText text={visual.caption}/></figcaption>
    {visual.kind === "table" ? <div className="exam-visual-table" tabIndex={0} aria-label={visual.caption}><table>
      <thead><tr>{visual.headers.map((cell, column) => <th scope="col" key={column}><FormulaText text={cell}/></th>)}</tr></thead>
      <tbody>{visual.rows.map((row, line) => <tr key={line}>{row.map((cell, column) => <td key={column}><FormulaText text={cell}/></td>)}</tr>)}</tbody>
    </table></div> : visual.kind === "image" ? <img src={visual.dataUrl} alt={visual.alt} loading="lazy"/> : visual.kind === "wave" ? <WavePlot visual={visual}/> : <svg viewBox="-8 -8 116 116" role="img" aria-label={visual.alt}>
      {visual.segments.map((segment, i) => <line key={i} x1={segment.from[0]} y1={segment.from[1]} x2={segment.to[0]} y2={segment.to[1]}
        stroke="currentColor" strokeWidth=".7" strokeDasharray={segment.dashed ? "2 2" : undefined}/>)}
      {visual.labels.map((label, i) => <text key={i} x={label.at[0]} y={label.at[1]} fill="currentColor" fontSize="4">{label.text}</text>)}
    </svg>}
    {visual.kind !== "table" && <button type="button" className="text-button" aria-pressed={expanded}
      onClick={() => setExpanded(value => !value)}>{expanded ? "Thu nhỏ hình" : "Phóng to hình"}</button>}
  </figure>;
}

function WavePlot({ visual }: { visual: Extract<ExamVisual, { kind: "wave" }> }) {
  const plotX = (x: number) => 34 + 380 * x;
  const plotY = (x: number) => 96 - 47 * Math.sin(2 * Math.PI * (visual.cycles * x + visual.phase));
  const curve = Array.from({ length: 241 }, (_, i) => {
    const x = i / 240;
    return [plotX(x).toFixed(2), plotY(x).toFixed(2)].join(",");
  }).join(" ");
  return <svg viewBox="0 0 450 178" role="img" aria-label={visual.alt}>
    <g stroke="currentColor" opacity=".55" strokeWidth="1.3" fill="none">
      <path d="M 34 154 V 23 m -4 6 l 4 -6 l 4 6 M 24 96 H 427 m -6 -4 l 6 4 l -6 4"/>
    </g>
    <g fill="currentColor" fontSize="12">
      <text x="31" y="17" textAnchor="middle">{visual.yLabel}</text>
      <text x="430" y="113" textAnchor="end">{visual.xLabel}</text>
      <text x="26" y="111" textAnchor="end">0</text>
    </g>
    <polyline points={curve} fill="none" stroke="var(--accent, #1f5b8b)" strokeWidth="2.6" strokeLinejoin="round"/>
    {visual.markers.map(({ x, label }) => {
      const y = plotY(x);
      return <g key={label}><circle cx={plotX(x)} cy={y} r="3.6" fill="var(--accent, #1f5b8b)"/>
        <text x={plotX(x)} y={y < 82 ? y - 9 : y + 16} textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">{label}</text>
      </g>;
    })}
  </svg>;
}
