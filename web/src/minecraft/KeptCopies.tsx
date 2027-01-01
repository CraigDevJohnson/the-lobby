import { useId, useRef, useState } from "react";
import { Confirm } from "../Confirm";
import { copyName, lostAccess, releaseCopy, releaseOutcome, releaseQuestion, type KeptCopy, type Lost, type Release, type World, type WorldArchives } from "./adminTools";
import type { RetryResult } from "./failedReads";
import { focusAction, register, useFocusNext } from "./focusNext";
import { BackupName } from "./RestoreRecord";

const IDLE: Release = { step: "idle" };

// A World's one release at a time. read is the read of its backups, done
// again before a release is over, so the copy's row leaves in the commit that
// says what happened to it. onAsk: a release's question is about to open.
export function useRelease({ world, read, onAsk, onLost, say }: {
  world: World;
  read: () => Promise<RetryResult>;
  onAsk: () => void;
  onLost: (code: Lost) => void;
  say: (text: string) => void;
}) {
  const [release, setRelease] = useState<Release>(IDLE);
  const question = useRef<HTMLParagraphElement>(null);
  const refusal = useRef<HTMLParagraphElement>(null);
  const result = useRef<HTMLParagraphElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useFocusNext();

  const ask = (copy: KeptCopy) => {
    onAsk();
    setRelease({ step: "asking", copy });
    focusNext(() => question.current, focusAction);
  };

  const keep = (copy: KeptCopy) => {
    setRelease(IDLE);
    focusNext(() => buttons.current.get(copy.name), focusAction);
  };

  const confirm = async (copy: KeptCopy) => {
    setRelease({ step: "releasing", copy });
    const answer = await releaseCopy(world.id, copy.name);
    // The section has gone, and what this would say with it.
    if (!result.current) return;
    if (lostAccess(answer)) {
      setRelease(IDLE);
      return onLost(answer);
    }
    if (answer === "no_newer_archive" || answer === "restore_in_progress" || answer === "unknown_world") {
      setRelease({ step: "refused", copy, why: answer });
      return focusNext(() => (document.activeElement === document.body ? refusal.current : null), focusAction);
    }
    const reread = (await read()) === "loaded";
    setRelease({ step: "done", copy, result: answer });
    focusNext(() => {
      if (document.activeElement === document.body) return result.current;
      say(releaseOutcome(world.name, copy, answer, reread));
    }, focusAction);
  };

  return { release, releasing: release.step === "releasing", clear: () => setRelease(IDLE), ask, keep, confirm, question, refusal, result, buttons };
}

// A World's kept copies, all of them, and how its last release ended. lists:
// its backups, or null while none are shown. held: a restore is being checked
// or sent.
export function KeptCopies({ world, lists, held, releases }: {
  world: World;
  lists: WorldArchives | null;
  held: boolean;
  releases: ReturnType<typeof useRelease>;
}) {
  const title = useId();
  const { release, releasing } = releases;
  const off = held || releasing;
  return (
    <>
      {lists && lists.kept.length > 0 && (
        <>
          <h4 id={title} className="mcx-kept">
            Kept before an upgrade<span className="visually-hidden"> of {world.name}</span>
          </h4>
          <ul className="mcx-list" role="list" aria-labelledby={title}>
            {lists.kept.map((copy) => {
              const step = release.step !== "idle" && release.copy.name === copy.name ? release.step : "idle";
              return (
                <li key={copy.name} className="mcx-item mcx-backup">
                  <BackupName archive={copy} />
                  {!copy.hasNewer ? (
                    <p className="mcx-kept-wait">This copy can be released once {world.name} has a newer backup.</p>
                  ) : step === "asking" || step === "releasing" ? (
                    <Confirm
                      className="mcx-confirm mcx-restore"
                      question={<ReleaseQuestion world={world.name} copy={copy} />}
                      keep="Keep the copy"
                      confirm="Yes, release"
                      waiting="Releasing…"
                      pending={releasing}
                      onKeep={() => releases.keep(copy)}
                      onConfirm={() => void releases.confirm(copy)}
                      questionRef={releases.question}
                    />
                  ) : (
                    <button
                      ref={register(releases.buttons.current, copy.name)}
                      className="quiet-button"
                      type="button"
                      aria-disabled={off || undefined}
                      onClick={off ? undefined : () => releases.ask(copy)}
                    >
                      Release<span className="visually-hidden"> {copyName(world.name, copy)}</span>
                    </button>
                  )}
                  {/* There from the question on, empty, so a refusal arrives in a status that already exists. */}
                  {step !== "idle" && (
                    <p ref={releases.refusal} className="mcx-said" role="status" tabIndex={-1}>
                      {release.step === "refused" && releaseOutcome(world.name, copy, release.why)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p ref={releases.result} className="mcx-said" tabIndex={-1}>
        {release.step === "done" && releaseOutcome(world.name, release.copy, release.result, lists !== null)}
      </p>
    </>
  );
}

function ReleaseQuestion({ world, copy }: { world: string; copy: KeptCopy }) {
  const { ask, consequence } = releaseQuestion(world, copy);
  return (
    <>
      {ask}
      <span className="mcx-restore-note"> {consequence}</span>
    </>
  );
}
