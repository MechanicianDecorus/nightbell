import { useEffect, useRef, useState } from 'react';
import type { Checkpoint } from '../types/session';
import type { CheckpointAnswer } from '../lib/storage';

interface Props {
  cp: Checkpoint;
  answered: CheckpointAnswer | undefined;
  onAnswer: (selected: number | null, note: string) => void;
  onClose: () => void;
}

/** Pass-3 lesson hook: pauses replay, asks a question, reveals the explanation. */
export function CheckpointModal({ cp, answered, onAnswer, onClose }: Props) {
  const [sel, setSel] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialogRef.current?.focus();
  }, [cp.id]);
  const hasOptions = !!cp.options && cp.options.length > 0;
  const done = !!answered;
  return (
    <div className="modal-backdrop">
      <div className="modal checkpoint" role="dialog" aria-modal="true" aria-labelledby="cp-title" tabIndex={-1} ref={dialogRef}>
        <div className="cp-kicker">
          Checkpoint · replay paused{cp.lock_trading_until_answered && !done ? ' · trading locked until you answer' : ''}
        </div>
        <h2 id="cp-title">{cp.title}</h2>
        <p className="cp-prompt">{cp.prompt}</p>
        {hasOptions && (
          <ol className="cp-options">
            {cp.options!.map((o, i) => {
              const isCorrect = done && cp.correct_option === i;
              const isWrongPick = done && answered.selectedOption === i && cp.correct_option !== undefined && cp.correct_option !== i;
              return (
                <li key={i}>
                  <label className={`cp-option ${sel === i || answered?.selectedOption === i ? 'picked' : ''} ${isCorrect ? 'correct' : ''} ${isWrongPick ? 'wrong' : ''}`}>
                    <input type="radio" name="cp" disabled={done} checked={(done ? answered.selectedOption : sel) === i} onChange={() => setSel(i)} />
                    <span>{o}</span>
                  </label>
                </li>
              );
            })}
          </ol>
        )}
        {!done && (
          <label className="field">
            <span>{hasOptions ? 'Your reasoning (optional, goes in the debrief)' : 'Your answer'}</span>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        )}
        {done && (
          <div className={`cp-result ${answered.correct === false ? 'wrong' : 'right'}`}>
            {answered.correct === true && <strong>Correct. </strong>}
            {answered.correct === false && <strong>Not quite. </strong>}
            <span>{cp.explanation}</span>
          </div>
        )}
        <div className="modal-actions">
          {!done ? (
            <button type="button" className="btn primary" disabled={hasOptions && sel === null} onClick={() => onAnswer(sel, note)}>
              Submit answer
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={onClose}>
              Continue replay
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
