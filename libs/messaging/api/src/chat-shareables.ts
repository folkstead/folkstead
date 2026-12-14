import type { DynamicModule } from "@nestjs/common";
import { Module } from "@nestjs/common";
import type { QuickInviteChat } from "#contracts/quick-invite";
import type { MeetupPhotoCard } from "#contracts/meetup-photo";
import type { SharedMeetup } from "#contracts/meetup";
import type { Database } from "#platform/api";
import type { community } from "#platform/api/schema";

type ReadDatabase = Pick<Database, "select">;
type ShareTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** The token that provides every implementer to Chat as a `readonly AnyChatShareable[]`. */
export const CHAT_SHAREABLES = Symbol("chat-shareables");

/** What each kind of shared item shows a viewer. The kinds match the message fields that carry them. */
export interface ChatShareKinds {
  thread: { id: string; title: string };
  meetup: SharedMeetup;
  "meetup-photo": Extract<MeetupPhotoCard, { available: true }>;
  "quick-invite": QuickInviteChat;
}
export type ChatShareKind = keyof ChatShareKinds;

/** The member and the community row Chat's own membership check loaded, so an implementer checks its switch at no cost. */
export interface ChatShareViewer {
  accountId: string;
  community: typeof community.$inferSelect;
}

/**
 * One kind of item a message can carry, implemented by the feature that owns it. Each implementer checks its own switch with
 * `featureEnabled`, and scopes every read by `viewer.community.id`. Chat owns the calls and knows no feature.
 */
export interface ChatShareable<Kind extends ChatShareKind = ChatShareKind> {
  readonly kind: Kind;
  /** Inside Chat's send transaction. A projected item can be saved here and return the ID the message should store. */
  requireShareable(tx: ShareTransaction, sharer: ChatShareViewer, itemId: string): string | void;
  /** What a message carrying the item shows this viewer now, or null when it is no longer available (removed, or its feature off or locked). Reads only. */
  shared(db: ReadDatabase, viewer: ChatShareViewer, itemId: string): ChatShareKinds[Kind] | null;
}

export type AnyChatShareable = { [Kind in ChatShareKind]: ChatShareable<Kind> }[ChatShareKind];

@Module({})
class QuietChatShareables {}

@Module({})
class ChatShareablesModule {}

/** The do-nothing default: nothing can be shared, so a send that carries an item is refused and a message shows none. For specs, and for apps with no sharer. */
export function quietChatShareables(): DynamicModule {
  return { module: QuietChatShareables, providers: [{ provide: CHAT_SHAREABLES, useValue: [] }], exports: [CHAT_SHAREABLES] };
}

/**
 * Provides `CHAT_SHAREABLES` from the providers the given modules export. Each module must export the provider classes named
 * in `shareables`, and the app passes the same module objects it already builds.
 */
export function chatShareablesFrom(modules: DynamicModule[], shareables: readonly (new (...args: never[]) => AnyChatShareable)[]): DynamicModule {
  return {
    module: ChatShareablesModule,
    imports: modules,
    providers: [{ provide: CHAT_SHAREABLES, useFactory: (...found: AnyChatShareable[]) => found, inject: [...shareables] }],
    exports: [CHAT_SHAREABLES],
  };
}

/** The implementer of one kind, typed to it. */
export function chatShareable<Kind extends ChatShareKind>(list: readonly AnyChatShareable[], kind: Kind): ChatShareable<Kind> | undefined {
  for (const candidate of list) if (isKind(candidate, kind)) return candidate;
  return undefined;
}

function isKind<Kind extends ChatShareKind>(candidate: ChatShareable, kind: Kind): candidate is ChatShareable<Kind> {
  return candidate.kind === kind;
}
