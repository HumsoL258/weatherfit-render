"use client";

import { memo, useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import "./chat-turn.css";

type ChatTurnProps = {
  question: string;
  answer: string;
  source: string;
  context?: string;
  thinking?: boolean;
  stop?: () => void;
  submitted?: number;
};

const splitText =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("zh", { granularity: "grapheme" })
    : null;

// Lay out the entire answer once. The stagger changes opacity only, so
// punctuation, line wrapping and the position of the outfit stay stable.
const RevealedText = memo(function RevealedText({ text }: { text: string }) {
  const characters = splitText
    ? Array.from(splitText.segment(text), (g) => g.segment)
    : Array.from(text);
  const delay = Math.min(33, 1900 / characters.length);
  return (
    <span className="reply-text">
      {characters.map((char, i) => (
        <span
          key={i}
          className="reply-glyph"
          style={{ animationDelay: Math.round(i * delay) + "ms" }}
        >
          {char}
        </span>
      ))}
    </span>
  );
});

export function ChatTurn({
  question,
  answer,
  source,
  context,
  thinking = false,
  stop,
  submitted = 0,
}: ChatTurnProps) {
  // The caller keys each submission separately, including repeated questions.
  // A fast local response gets one short beat. Revisiting a turn is instant.
  const [animated] = useState(
    () =>
      submitted > 0 &&
      Date.now() - submitted < 1000 &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [intro, setIntro] = useState(animated);
  useEffect(() => {
    if (!animated) return;
    const timer = window.setTimeout(
      () => setIntro(false),
      Math.max(0, submitted + 460 - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [animated, submitted]);
  const waiting = thinking || intro;
  return (
    <div className="chat-turn" data-entering={animated}>
      {question && (
        <div className="chat-question consult-query" dir="auto">
          {question}
        </div>
      )}
      <div className="chat-response">
        <span className="chat-avatar" aria-hidden="true">
          <Sparkles size={17} strokeWidth={1.75} />
        </span>
        <div className="chat-content">
          <div
            className="chat-answer"
            data-thinking={waiting}
            role="status"
            aria-atomic="true"
          >
            {waiting ? (
              <>
                <span className="chat-announcement">正在思考</span>
                <span className="thinking-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              </>
            ) : animated ? (
              <RevealedText text={answer} />
            ) : (
              <span className="reply-text">{answer}</span>
            )}
          </div>
          {!waiting && (
            <div className="chat-caption">
              <span>{source}</span>
              {context && <span>{context}</span>}
            </div>
          )}
        </div>
        {thinking && stop && (
          <button
            className="text-button chat-local"
            onClick={() => {
              setIntro(false);
              stop();
            }}
          >
            使用本地建议
          </button>
        )}
      </div>
    </div>
  );
}
