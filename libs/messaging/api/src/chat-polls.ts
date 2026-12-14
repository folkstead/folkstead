import { BadRequestException, ConflictException } from "@nestjs/common";
import type { ChatPoll, CreateChatPoll, SetChatPoll } from "#contracts/chat-poll";

export type StoredChatPoll = Omit<CreateChatPoll, "question"> & { closed: boolean };

export function newChatPoll({ options, showResultsWhileOpen }: CreateChatPoll): StoredChatPoll {
  return { options, showResultsWhileOpen, closed: false };
}

export function pollShowsTotals(poll: StoredChatPoll) {
  return poll.closed || poll.showResultsWhileOpen;
}

type PollTally = { optionIndex: number; count: number; viewerRevision: number };

export function projectChatPoll(poll: StoredChatPoll, revision: number, canClose: boolean, tally: PollTally[]): ChatPoll {
  const own = tally.find((option) => option.viewerRevision > 0);
  const totals = pollShowsTotals(poll) ? poll.options.map((_, index) => tally.find((option) => option.optionIndex === index)?.count ?? 0) : null;
  return {
    options: poll.options, closed: poll.closed, canClose: canClose && !poll.closed, totals,
    selectedOptionIndex: own?.optionIndex ?? null,
    revision: totals ? revision : own?.viewerRevision ?? 0,
  };
}

export function updateChatPoll(poll: StoredChatPoll, previousRevision: number, input: SetChatPoll, vote: (index: number, revision: number) => boolean) {
  if (poll.closed) {
    if (input.action === "close") return undefined;
    throw new ConflictException({ code: "CHAT_POLL_CLOSED" });
  }
  const revision = Math.max(Date.now(), previousRevision + 1);
  if (input.action === "close") return { poll: { ...poll, closed: true }, pollRevision: revision };
  if (input.optionIndex >= poll.options.length) throw new BadRequestException({ code: "CHAT_POLL_OPTION_NOT_FOUND" });
  return vote(input.optionIndex, revision) ? { poll, pollRevision: revision } : undefined;
}

export function pollEvidence(question: string | null, poll: Pick<StoredChatPoll, "options"> | undefined | null) {
  return poll && question !== null ? [question, ...poll.options.map((option) => "• " + option)].join("\n") : question;
}
