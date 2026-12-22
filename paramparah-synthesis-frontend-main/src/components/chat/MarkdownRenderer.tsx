import { type JSX, type FC, memo, useMemo } from "react";
import { MessageSquare, ArrowRight } from "lucide-react";
import MarkdownTable, { renderInlineMarkdown } from "./MarkdownTable";

interface MarkdownRendererProps {
  content: string;
  showCursor?: boolean;
  setMessage: (message: string) => void;
  onFollowUpClick?: () => void;
  suppressMobileFollowUp?: boolean;
  onCitationClick?: (stepId: string) => void;
  onSourceCitationClick?: (citationId: string) => void;
}

const MarkdownRenderer: FC<MarkdownRendererProps> = ({
  content,
  showCursor = false,
  setMessage,
  onFollowUpClick,
  onCitationClick,
  onSourceCitationClick,
}) => {
  const handleFollowUpClick = (question: string) => {
    if (setMessage) setMessage(question);
    if (onFollowUpClick) setTimeout(() => onFollowUpClick(), 0);
  };

  // Renders every block in the order it actually appears in the source text —
  // previously blocks were bucketed by type (summary/table/list/etc.) and each
  // bucket given a fixed CSS `order`, which could visually reorder content
  // relative to how the backend actually sent it. The one deliberate exception
  // is the follow-up section, which is always meant to trail the message.
  const rendered = useMemo(() => {
    const lines = content.split("\n");
    const elements: JSX.Element[] = [];
    let followUpSection: JSX.Element | null = null;

    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // ── Follow-up section ──
      // Only pull this out into the pinned, clickable trailing block once the
      // message has actually finished streaming (`!showCursor`). While still
      // streaming, a "both"-source answer can have a follow-up-shaped heading
      // mid-message (end of the structured half, before the document section
      // starts) — pinning it to the bottom prematurely made later content pop in
      // *above* it instead of continuing to stream at the bottom, and made the
      // message look finished when it wasn't. Mid-stream it just renders as
      // ordinary text/list below; it "upgrades" to the pinned button treatment
      // once the message completes and re-renders.
      const isFollowUpHeader = !showCursor && line
        .trim()
        .match(/(?:might also want to explore|follow.?up|related questions?|suggested follow.?ups?)/i);

      if (isFollowUpHeader) {
        i++;
        const followUpItems: JSX.Element[] = [];

        while (i < lines.length) {
          const currentLine = lines[i];
          if (currentLine.trim() === "") { i++; continue; }
          const followUpMatch = currentLine.trim().match(/^(?:[•\-*]|\d+\.)\s+(.+)$/);
          if (!followUpMatch) break;
          const questionText = followUpMatch[1].trim();
          if (questionText) {
            followUpItems.push(
              <li key={`followup-${i}`} className="list-none">
                <button
                  onClick={(e) => { e.preventDefault(); handleFollowUpClick(questionText); }}
                  className="cursor-pointer flex items-center gap-3 px-4 py-2.5 bg-card hover:bg-edge-1 border border-edge-3 hover:border-black-30 rounded-lg text-left transition-colors duration-150 text-fg-primary group w-full"
                >
                  <MessageSquare className="w-4 h-4 text-fg-muted flex-shrink-0" />
                  <span className="flex-1 text-sm">{questionText}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-fg-muted flex-shrink-0 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150" />
                </button>
              </li>
            );
          }
          i++;
        }

        if (followUpItems.length > 0) {
          followUpSection = (
            <div key="followup-section" className="mt-6">
              <h4 className="text-lg font-semibold text-fg-primary flex items-center gap-2 mb-3">
                <MessageSquare className="w-5 h-5 text-fg-muted" />
                <span className="hidden sm:inline">You might also want to explore:</span>
                <span className="inline sm:hidden">Suggested follow-ups:</span>
              </h4>
              <ul className="space-y-2 mb-4">{followUpItems}</ul>
            </div>
          );
        }
        continue;
      }

      // ── Tables ──
      if (line.includes("|") && line.trim().startsWith("|")) {
        const tableLines: string[] = [];
        while (i < lines.length && lines[i].includes("|")) {
          tableLines.push(lines[i]);
          i++;
        }
        if (tableLines.length >= 2) {
          elements.push(
            <div key={`table-${i}`} className="my-4">
              <div className="hidden md:block">
                <MarkdownTable tableLines={tableLines} />
              </div>
              <div className="block md:hidden">
                <div className="w-full overflow-x-auto bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 pt-0 shadow-sm">
                  <MarkdownTable tableLines={tableLines} />
                </div>
              </div>
            </div>
          );
        }
        continue;
      }

      // ── Blockquote ──
      if (line.trim().startsWith(">")) {
        const bqLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          bqLines.push(lines[i].replace(/^>\s?/, ""));
          i++;
        }
        elements.push(
          <blockquote key={`blockquote-${i}`} className="my-4 pl-4 border-l-4 border-cogitx-purple-500 bg-gray-50 dark:bg-gray-800 py-2 rounded-r">
            <div className="text-gray-800 dark:text-gray-200 italic space-y-2">
              {bqLines.map((bqLine, idx) => (
                <div key={idx}>{renderInlineMarkdown(bqLine, onCitationClick, onSourceCitationClick)}</div>
              ))}
            </div>
          </blockquote>
        );
        continue;
      }

      // ── List ──
      const olMatch = line.trim().match(/^(\d+)\.\s/);
      const ulMatch = line.trim().match(/^\s*[-*+•]\s/);

      if (olMatch || ulMatch) {
        const listType = olMatch ? "ol" : "ul";
        const listItems: JSX.Element[] = [];
        const start = olMatch ? parseInt(olMatch[1], 10) : undefined;

        while (i < lines.length) {
          const currentLine = lines[i];
          const currentOlMatch = currentLine.trim().match(/^(\d+)\.\s/);
          const currentUlMatch = currentLine.trim().match(/^\s*[-*+•]\s/);

          if (
            (listType === "ol" && !currentOlMatch) ||
            (listType === "ul" && !currentUlMatch)
          ) {
            break;
          }

          const indentSpaces = currentLine.match(/^\s*/)?.[0].length || 0;
          const indentLevel = Math.floor(indentSpaces / 2);
          const itemStyle = { paddingLeft: `${indentLevel * 1.5}rem` };

          if (currentLine.trim().match(/^[-*+•]\s+\[[ x]\]\s/)) {
            const isChecked = currentLine.includes("[x]");
            const text = currentLine.replace(/^[-*+•]\s+\[[ x]\]\s*/, "");
            listItems.push(
              <li key={`li-${i}`} className="flex items-start gap-3" style={itemStyle}>
                <div className={`w-4 h-4 border-2 rounded mt-1 flex-shrink-0 flex items-center justify-center ${isChecked ? "bg-cogitx-purple-600 border-cogitx-purple-600" : "border-gray-400 bg-white dark:bg-gray-800"}`}>
                  {isChecked && <span className="text-white text-xs font-bold">✓</span>}
                </div>
                <span className={`text-gray-800 dark:text-gray-200 ${isChecked ? "line-through opacity-70" : ""}`}>
                  {renderInlineMarkdown(text, onCitationClick, onSourceCitationClick)}
                </span>
              </li>
            );
          } else {
            const text = currentLine.replace(/^\s*\d+\.\s*|\s*[-*+•]\s*/, "");
            listItems.push(
              <li key={`li-${i}`} style={itemStyle}>
                {renderInlineMarkdown(text, onCitationClick, onSourceCitationClick)}
              </li>
            );
          }
          i++;
        }

        const ListTag = listType;
        const listClasses = listType === "ol" ? "list-decimal" : "list-disc";
        elements.push(
          <ListTag
            key={`list-${i}`}
            start={start}
            className={`my-4 space-y-2 ${listClasses} list-inside text-gray-800 dark:text-gray-200`}
          >
            {listItems}
          </ListTag>
        );
        continue;
      }

      // ── Horizontal rule ──
      if (line.trim().match(/^[-*_]{3,}$/)) {
        elements.push(<hr key={`hr-${i}`} className="my-6 border-t border-gray-300 dark:border-gray-700" />);
        i++;
        continue;
      }

      // ── Headers ──
      if (line.startsWith("#")) {
        const level = line.match(/^#+/)?.[0].length || 1;
        const text = line.replace(/^#+\s*/, "");
        const Tag = `h${level}` as keyof JSX.IntrinsicElements;
        const headerClasses: Record<number, string> = {
          1: "text-3xl font-bold text-gray-900 dark:text-gray-100 mb-4 mt-6 border-b border-gray-300 dark:border-gray-700 pb-2",
          2: "text-2xl font-semibold text-gray-900 dark:text-gray-100 mb-3 mt-5",
          3: "text-xl font-medium text-gray-800 dark:text-gray-200 mb-2 mt-4",
          4: "text-lg font-medium text-gray-800 dark:text-gray-200 mb-2 mt-3",
          5: "text-base font-medium text-gray-700 dark:text-gray-300 mb-1 mt-2",
          6: "text-sm font-medium text-gray-700 dark:text-gray-300 mb-1 mt-2",
        };
        elements.push(
          <Tag key={`header-${i}`} className={headerClasses[level] || headerClasses[6]}>
            {renderInlineMarkdown(text, onCitationClick, onSourceCitationClick)}
          </Tag>
        );
        i++;
        continue;
      }

      // ── Paragraph ──
      if (line.trim() !== "") {
        const isLastLine = i === lines.length - 1;
        const shouldShowCursor = showCursor && isLastLine;

        elements.push(
          <p key={`p-${i}`} className="text-gray-800 dark:text-gray-200 leading-relaxed">
            {renderInlineMarkdown(line, onCitationClick, onSourceCitationClick)}
            {shouldShowCursor && (
              <span className="inline-block w-0.5 h-5 ml-1 bg-cogitx-purple-500 animate-pulse align-text-top"></span>
            )}
          </p>
        );
      }

      i++;
    }

    return (
      <div className="flex flex-col">
        {elements}
        {followUpSection}
      </div>
    );
  }, [content, showCursor, onCitationClick, onSourceCitationClick, setMessage, onFollowUpClick]);

  return <div className="text-base">{rendered}</div>;
};

export default memo(MarkdownRenderer, (prevProps, nextProps) => {
  return (
    prevProps.content === nextProps.content &&
    prevProps.showCursor === nextProps.showCursor &&
    prevProps.suppressMobileFollowUp === nextProps.suppressMobileFollowUp &&
    prevProps.onCitationClick === nextProps.onCitationClick &&
    prevProps.onSourceCitationClick === nextProps.onSourceCitationClick
  );
});
