import { useEffect } from "react";
import { chatArrivalSchema } from "@folkstead/contracts/chat";
import { communityPath } from "../../api";
import { openEventStream } from "../../native";

/** The device's Chat sound switch. It belongs to the device, not the account or a community. */
export const chatSoundsKey = "folkstead:chat-sounds";
export const chatSoundLockName = "folkstead:chat-sound";
export const chatSoundEvent = "folkstead:chat-sound";
const quietMilliseconds = 5_000;

/** On unless switched off. Unreadable storage and any other value count as on. */
export function chatSoundsEnabled() {
  try {
    return window.localStorage.getItem(chatSoundsKey) !== "off";
  } catch {
    return true;
  }
}

/** Lets a storage failure throw, so the caller can say the choice was not saved. */
export function setChatSoundsEnabled(on: boolean) {
  window.localStorage.setItem(chatSoundsKey, on ? "on" : "off");
}

export interface ChatSoundAudio {
  readonly state: string;
  resume(): Promise<void>;
  close(): Promise<void>;
}

export interface ChatSoundLocks {
  request(name: string, options: { ifAvailable: true }, callback: (lock: object | null) => Promise<void>): Promise<unknown>;
}

export interface ChatSoundDeps<Audio extends ChatSoundAudio> {
  createAudio: () => Audio;
  tone: (audio: Audio) => void;
  locks: ChatSoundLocks | undefined;
  now: () => number;
  visible: () => boolean;
  enabled: () => boolean;
  wait?: (milliseconds: number) => Promise<void>;
}

/**
 * Plays the arrival tone at most once in five seconds across every tab of the device. A trusted interaction creates
 * or resumes the audio context; an incoming message never does, so nothing plays before the member has used the page.
 */
export function createChatSoundPlayer<Audio extends ChatSoundAudio>(deps: ChatSoundDeps<Audio>) {
  const wait = deps.wait ?? ((milliseconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds); }));
  let audio: Audio | undefined;
  let lastTone = Number.NEGATIVE_INFINITY;
  return {
    unlock(event: { readonly isTrusted: boolean }) {
      if (!event.isTrusted) return;
      try {
        audio ??= deps.createAudio();
        if (audio.state === "suspended") void audio.resume().catch(() => undefined);
      } catch {
        // No Web Audio here: the page stays quiet.
      }
    },
    async play() {
      const current = audio;
      if (!deps.enabled() || !current || current.state !== "running") return;
      const sound = () => {
        try {
          deps.tone(current);
        } catch {
          // A tone that cannot play is not worth an error.
        }
      };
      if (deps.locks) {
        await deps.locks.request(chatSoundLockName, { ifAvailable: true }, async (lock) => {
          if (!lock) return;
          sound();
          await wait(quietMilliseconds);
        });
        return;
      }
      const now = deps.now();
      if (!deps.visible() || now - lastTone < quietMilliseconds) return;
      lastTone = now;
      sound();
    },
    close() {
      const current = audio;
      audio = undefined;
      void current?.close().catch(() => undefined);
    },
  };
}

// Two short sine notes, a fifth apart, with a soft attack and decay. Generated, so no audio file ships.
const notes = [{ frequency: 784, at: 0 }, { frequency: 1047, at: 0.12 }] as const;
const noteSeconds = 0.11;
const peakGain = 0.12;

function playTone(audio: AudioContext) {
  for (const note of notes) {
    const begin = audio.currentTime + note.at;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = note.frequency;
    gain.gain.setValueAtTime(0.0001, begin);
    gain.gain.exponentialRampToValueAtTime(peakGain, begin + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, begin + noteSeconds);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.addEventListener("ended", () => {
      oscillator.disconnect();
      gain.disconnect();
    });
    oscillator.start(begin);
    oscillator.stop(begin + noteSeconds + 0.02);
  }
}

/** Plays the tone once from a button press, in a context of its own. Rejects when the device cannot play it. */
export async function previewChatSound() {
  const audio = new AudioContext();
  try {
    await audio.resume();
    playTone(audio);
  } catch (error) {
    void audio.close().catch(() => undefined);
    throw error;
  }
  setTimeout(() => { void audio.close().catch(() => undefined); }, 1_000);
}

let player: ReturnType<typeof createChatSoundPlayer<AudioContext>> | undefined;
let installed = false;

function devicePlayer() {
  player ??= createChatSoundPlayer({
    createAudio: () => new AudioContext(),
    tone: (audio) => {
      playTone(audio);
      window.dispatchEvent(new CustomEvent(chatSoundEvent));
    },
    locks: "locks" in navigator ? navigator.locks : undefined,
    now: () => Date.now(),
    visible: () => document.visibilityState === "visible",
    enabled: chatSoundsEnabled,
  });
  return player;
}

/** Listens for the member's first taps and key presses from app start, so the tap that opens a community counts. */
export function listenForChatSoundUnlock() {
  if (installed) return;
  installed = true;
  const unlock = (event: Event) => devicePlayer().unlock(event);
  window.addEventListener("pointerdown", unlock, { capture: true });
  window.addEventListener("keydown", unlock, { capture: true });
}

/** Plays the arrival tone for this community while its pages are open. Switching or leaving closes the stream. */
export function useChatSounds(communityId: string) {
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    listenForChatSoundUnlock();
    const events = openEventStream(communityPath(communityId) + "/chat-arrivals");
    events.addEventListener("wakeup", (event) => {
      if (!(event instanceof MessageEvent) || typeof event.data !== "string") return;
      try {
        const arrival = chatArrivalSchema.safeParse(JSON.parse(event.data));
        if (arrival.success && arrival.data.messageId) void devicePlayer().play();
      } catch {
        // An unreadable event is not an arrival.
      }
    });
    return () => events.close();
  }, [communityId]);
}
