import { useLayoutEffect, useState } from "react";
import {
  communityHelpAnswerLength, communityHelpQuestionLength, communityHelpQuestionLimit, communityHelpSettingsSchema,
} from "@folkstead/contracts/community-help";
import type { CommunityHelpQuestion, CommunityHelpSettings } from "@folkstead/contracts/community-help";
import type { Community } from "@folkstead/contracts/community";
import { Button, Field, MoveControls, PageHeader } from "@folkstead/ui/controls";
import { communityPath } from "#platform/web";
import { SettingsSaveBar, useSettingsSave } from "./community-settings";

const addButtonId = "add-help-question";
const questionInputId = (id: string) => "help-question-input-" + id;
const questionRowId = (id: string) => "help-question-row-" + id;

type FocusTarget = string | { row: string; direction: -1 | 1 };

export function HelpQuestionsPage({ community, initial }: { community: Community; initial: CommunityHelpSettings }) {
  const [draft, setDraft] = useState<CommunityHelpSettings>();
  const [focus, setFocus] = useState<FocusTarget>();
  const [announcement, setAnnouncement] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const questions = draft?.questions ?? initial.questions;
  const changed = JSON.stringify(questions) !== JSON.stringify(initial.questions);
  const action = useSettingsSave(communityPath(community.id) + "/settings/help", "Help questions saved.", () => {
    setDraft(undefined);
    setShowErrors(false);
  }, communityHelpSettingsSchema, "PUT");
  const locked = action.pending || action.conflict;

  useLayoutEffect(() => {
    if (!focus) return;
    if (typeof focus === "string") {
      document.getElementById(focus)?.focus();
    } else {
      const [up, down] = document.getElementById(focus.row)?.querySelectorAll<HTMLButtonElement>(".move-controls button") ?? [];
      const [preferred, other] = focus.direction === -1 ? [up, down] : [down, up];
      (preferred && !preferred.disabled ? preferred : other)?.focus();
    }
    setFocus(undefined);
  }, [focus]);

  function edit(next: CommunityHelpQuestion[]) {
    setDraft({ revision: draft?.revision ?? initial.revision, questions: next });
  }

  function add() {
    const id = crypto.randomUUID();
    edit([...questions, { id, question: "", answer: "" }]);
    setFocus(questionInputId(id));
  }

  function remove(index: number) {
    const next = questions.filter((_, position) => position !== index);
    const neighbor = next[index] ?? next[index - 1];
    edit(next);
    setFocus(neighbor ? questionInputId(neighbor.id) : addButtonId);
  }

  function move(index: number, offset: -1 | 1) {
    const entry = questions[index];
    const destination = index + offset;
    if (!entry || destination < 0 || destination >= questions.length) return;
    const next = questions.filter((_, position) => position !== index);
    next.splice(destination, 0, entry);
    edit(next);
    setFocus({ row: questionRowId(entry.id), direction: offset });
    const message = `${entry.question.trim() || "Question"} moved. Position ${destination + 1} of ${next.length}.`;
    setAnnouncement((previous) => previous === message ? message + "\u200b" : message);
  }

  function update(id: string, field: "question" | "answer", value: string) {
    edit(questions.map((entry) => entry.id === id ? { ...entry, [field]: value } : entry));
  }

  return <>
    <PageHeader plain eyebrow={community.name} title="Help Questions">These questions appear first on your community’s Help page.</PageHeader>
    <form className="form-stack max-w-md" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
      event.preventDefault();
      if (!draft || !changed || locked) return;
      const checked = communityHelpSettingsSchema.safeParse(draft);
      if (checked.success) action.save(checked.data);
      else setShowErrors(true);
    }}>
      {questions.length > 0 && <ol className="divide-y divide-border" aria-label="Help questions in display order">
        {questions.map(({ id, question, answer }, index) => <li className="py-4 first:pt-0 last:pb-0" key={id} id={questionRowId(id)}>
          <fieldset className="form-stack min-w-0" disabled={action.pending}>
            <legend className="item-title mb-2">Question {index + 1}</legend>
            <Field label="Question" controlProps={{ id: questionInputId(id), value: question, maxLength: communityHelpQuestionLength, required: true, readOnly: action.conflict,
              onChange: (event) => update(id, "question", event.currentTarget.value) }} error={showErrors && !question.trim() ? "Enter a question." : undefined} />
            <Field label="Answer" as="textarea" hint={`Up to ${communityHelpAnswerLength.toLocaleString("en-US")} characters.`}
              controlProps={{ value: answer, maxLength: communityHelpAnswerLength, rows: 4, required: true, readOnly: action.conflict,
                onChange: (event) => update(id, "answer", event.currentTarget.value) }} error={showErrors && !answer.trim() ? "Enter an answer." : undefined} />
            <div className="flex flex-wrap items-center gap-2">
              <MoveControls name={`question ${index + 1}`} index={index} count={questions.length} disabled={locked} onMove={(offset) => move(index, offset)} />
              <Button type="button" variant="quiet" disabled={locked} aria-label={`Remove question ${index + 1}`} onClick={() => remove(index)}>Remove</Button>
            </div>
          </fieldset>
        </li>)}
      </ol>}
      <div className="stack-tight">
        <div><Button id={addButtonId} type="button" variant="secondary" disabled={locked || questions.length >= communityHelpQuestionLimit} onClick={add}>Add question</Button></div>
        <p className="hint">{questions.length} of {communityHelpQuestionLimit} questions</p>
      </div>
      <SettingsSaveBar action={action} changed={changed} />
      <p className="sr-only" role="status">{announcement}</p>
    </form>
  </>;
}
