"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { answerNotes, practiceSummary, WORDS_ONLY_LINE, type FreeQuestion } from "@/lib/freePractice";
import { getUserSettings, readMasterCV } from "@/lib/cvStore";
import { normalizePreferences } from "@/lib/preferences";
import { cardsToPoolText } from "@/lib/projectPool";

type Props = {
  questions: FreeQuestion[];
  company?: string;
  onDone: () => void;
  /** The result screen's one tap opens the first question, not a second start button. */
  startImmediately?: boolean;
};

function formatTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function notesOn(q: FreeQuestion, answer: string, cvText: string | null) {
  return answerNotes({ answer, question: q.text, cvText, story: q.suggestedStory });
}

function roughTime(seconds: number): string {
  return seconds < 120 ? `${seconds} seconds` : `${Math.round(seconds / 30) / 2} minutes`;
}

export default function FreePractice({ questions, company, onDone, startImmediately = false }: Props) {
  const [started, setStarted] = useState(startImmediately);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<string[]>(() => Array(questions.length).fill(""));
  const [checked, setChecked] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [done, setDone] = useState(false);
  const [listening, setListening] = useState(false);
  // The CV and project list, so a number that is in neither can be pointed
  // out. Null (nothing is said about numbers) until both are read.
  const [cvText, setCvText] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);

  const question = questions[index];

  useEffect(() => {
    let active = true;
    void Promise.all([readMasterCV(), getUserSettings()]).then(([cv, settings]) => {
      if (!active || !cv.data || settings.readFailed) return;
      const cards = normalizePreferences(settings.preferences).projectCards;
      setCvText(`${cv.data.text}\n${cards.length ? cardsToPoolText(cards) : cv.data.projectsPool ?? ""}`);
    });
    return () => { active = false; };
  }, []);

  // Count-up timer, reset on each new question
  useEffect(() => {
    if (!started || done) return;
    setElapsed(0);
    timerRef.current = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, done, index]);

  // Detect browser speech support (client only)
  const hasSpeech =
    typeof window !== "undefined" &&
    ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

  function startListening() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!SR) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rec = new SR() as any;
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = "en-GB";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (e: any) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const transcript = Array.from(e.results as any[]).slice(e.resultIndex) // the rest was already added
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((r: any) => r[0].transcript)
        .join(" ");
      setAnswers((prev) => {
        const next = [...prev];
        next[index] = (next[index] + " " + transcript).trim();
        return next;
      });
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
    recognitionRef.current = rec;
    setListening(true);
  }

  function stopListening() {
    recognitionRef.current?.stop();
    setListening(false);
  }

  function toggleSpeech() {
    if (listening) stopListening();
    else startListening();
  }

  // Kept until the answer changes: the timer redraws this screen every second.
  const answer = answers[index];
  const checkedNotes = useMemo(
    () => (checked ? notesOn(question, answer, cvText) : null),
    [checked, question, answer, cvText]
  );

  function handleCheck() {
    stopListening();
    setChecked(true);
  }

  function handleNext() {
    stopListening();
    if (index < questions.length - 1) {
      setIndex((i) => i + 1);
      setChecked(false);
      setTimeout(() => textareaRef.current?.focus(), 50);
    } else {
      setDone(true);
    }
  }

  // ── Summary screen ──────────────────────────────────────────────────────────

  if (done) {
    const summary = practiceSummary(questions.flatMap((q, i) => notesOn(q, answers[i], cvText).notes.map((n) => n.kind)));
    return (
      <div className="freePractice">
        <div className="freePractice__header">
          <span className="label">Practice complete</span>
        </div>
        <p className="freePractice__question">
          {summary.count ? `What came up most: ${summary.note}` : summary.note}
        </p>
        <p className="freePractice__next">Try next time: {summary.next}</p>
        <div className="freePractice__actions">
          <Button onClick={onDone}>Close</Button>
        </div>
      </div>
    );
  }

  // ── Pre-start overview ──────────────────────────────────────────────────────

  if (!started) {
    const companyPart = company ? ` at ${company}` : "";
    return (
      <div className="freePractice">
        <div className="freePractice__header">
          <span className="label">Free practice · {questions.length} questions</span>
        </div>
        <p className="freePractice__copy">
          {WORDS_ONLY_LINE}
          {companyPart ? ` Practice for your interview${companyPart}.` : ""}
        </p>
        <ol className="freePractice__preview" aria-label="Questions">
          {questions.map((q) => (
            <li key={q.id}>{q.intent}</li>
          ))}
        </ol>
        <div className="freePractice__actions">
          <Button
            onClick={() => {
              setStarted(true);
              setTimeout(() => textareaRef.current?.focus(), 50);
            }}
          >
            Start practice
          </Button>
        </div>
      </div>
    );
  }

  // ── Per-question screen ─────────────────────────────────────────────────────

  return (
    <div className="freePractice">
      <div className="freePractice__header">
        <span className="label">
          Question {index + 1} of {questions.length}
        </span>
        <span
          className="freePractice__timer"
          role="timer"
          aria-label={`Time elapsed: ${formatTime(elapsed)}`}
          aria-live="off"
        >
          {formatTime(elapsed)}
        </span>
      </div>

      <p className="freePractice__question" aria-live="polite">
        {question.text}
      </p>

      {question.suggestedStory && (
        <details className="freePractice__hint">
          <summary>Suggested story from your CV</summary>
          <p className="freePractice__hintText">{question.suggestedStory}</p>
        </details>
      )}

      <label className="label" htmlFor="free-answer">
        Your answer
      </label>
      <textarea
        id="free-answer"
        ref={textareaRef}
        className="textInput freePractice__textarea"
        rows={6}
        value={answers[index]}
        onChange={(e) => {
          const val = e.target.value;
          setAnswers((prev) => {
            const next = [...prev];
            next[index] = val;
            return next;
          });
          if (checked) setChecked(false);
        }}
        placeholder="Type or speak your answer…"
        aria-label="Your answer"
      />

      <div className="freePractice__row">
        {hasSpeech && (
          <Button variant="ghost" onClick={toggleSpeech} aria-pressed={listening}>
            {listening ? "Stop listening" : "Speak my answer"}
          </Button>
        )}
      </div>

      {checkedNotes && (
        <div className="freePractice__checklist" role="status" aria-live="polite">
          <p className="freePractice__copy">
            {checkedNotes.words} words, about {roughTime(checkedNotes.seconds)} out loud.
          </p>
          <ul className="freePractice__notes" aria-label="Notes on your answer">
            {checkedNotes.notes.map((n) => (
              <li key={n.kind}>
                {n.text}
                <q className="freePractice__quote">{n.sentence}</q>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="freePractice__actions">
        {checked ? (
          <Button onClick={handleNext}>
            {index < questions.length - 1 ? "Next question →" : "Finish practice"}
          </Button>
        ) : (
          <Button onClick={handleCheck} disabled={!answers[index].trim()}>Check my answer</Button>
        )}
        {index > 0 && (
          <Button
            variant="ghost"
            onClick={() => {
              stopListening();
              setIndex((i) => i - 1);
              setChecked(true); // an answer is only left once it is checked
            }}
          >
            ← Back
          </Button>
        )}
      </div>

      <p className="freePractice__copy" style={{ marginTop: "0.75rem" }}>
        {WORDS_ONLY_LINE}
      </p>
    </div>
  );
}
