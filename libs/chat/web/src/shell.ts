// What the app loads at start from Chat: its routes, the arrival sound's switch and unlock, which must hear the member's
// first interaction, and the parts the app downloads only for a community with Chat on. Everything else downloads when
// a member first opens Chat. `#chat/web` is the full entry, for other areas' pages and on-demand modules.
import { onDemand } from "#platform/web";

export { chatPages, chatRoutes } from "./routes";
export { chatSoundsEnabled, chatSoundsKey, listenForChatSoundUnlock, previewChatSound, setChatSoundsEnabled } from "./chat-sounds";

/** The Chat tab's unread count and the arrival sound, which the frame runs while Chat is on. */
export const chatFrame = onDemand(() => import("./chat-frame").then(({ frame }) => frame));

/** Chat's card on Home. */
export const chatHome = onDemand(() => import("./chat-home").then(({ home }) => home));

/** The Message action on another member's profile, which opens a direct conversation with them. */
export const messageMemberAction = onDemand(() => import("./direct-messages").then(({ MessageMemberAction }) => MessageMemberAction));
