import { afterEach, describe, expect, it, vi } from "vitest";
import { chatSoundsEnabled, chatSoundsKey, createChatSoundPlayer, setChatSoundsEnabled } from "./chat-sounds";
import type { ChatSoundAudio, ChatSoundLocks } from "./chat-sounds";

class FakeAudio implements ChatSoundAudio {
  state = "suspended";
  closed = false;
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  close() {
    this.closed = true;
    return Promise.resolve();
  }
}

// One lock manager shared by the players of "several tabs": a held lock refuses `ifAvailable` requests.
function fakeLocks(): ChatSoundLocks {
  const held = new Set<string>();
  return {
    async request(name, _options, callback) {
      if (held.has(name)) return callback(null);
      held.add(name);
      try {
        return await callback({});
      } finally {
        held.delete(name);
      }
    },
  };
}

// jsdom does not let a test forge a trusted event, and the player reads only isTrusted.
const trusted = () => ({ isTrusted: true });

function setup(overrides: { locks?: ChatSoundLocks | undefined; enabled?: () => boolean; visible?: () => boolean; now?: () => number } = {}) {
  const tones: number[] = [];
  const release: Array<() => void> = [];
  const player = createChatSoundPlayer({
    createAudio: () => new FakeAudio(),
    tone: () => { tones.push(tones.length); },
    locks: "locks" in overrides ? overrides.locks : fakeLocks(),
    now: overrides.now ?? (() => 0),
    visible: overrides.visible ?? (() => true),
    enabled: overrides.enabled ?? (() => true),
    wait: () => new Promise<void>((resolve) => { release.push(resolve); }),
  });
  return { player, tones, release };
}

const flush = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

afterEach(() => { window.localStorage.clear(); vi.restoreAllMocks(); });

describe("chat sound player", () => {
  it("is silent before a trusted interaction, and an untrusted event does not unlock it", async () => {
    const { player, tones, release } = setup();
    void player.play();
    player.unlock(new Event("pointerdown"));
    void player.play();
    await flush();
    expect(tones).toHaveLength(0);
    player.unlock(trusted());
    void player.play();
    await flush();
    expect(tones).toHaveLength(1);
    release.forEach((resolve) => resolve());
  });

  it("is silent when switched off", async () => {
    let on = false;
    const { player, tones, release } = setup({ enabled: () => on });
    player.unlock(trusted());
    void player.play();
    await flush();
    expect(tones).toHaveLength(0);
    on = true;
    void player.play();
    await flush();
    expect(tones).toHaveLength(1);
    release.forEach((resolve) => resolve());
  });

  it("makes one tone across tabs that share the lock, and again only after five seconds", async () => {
    const locks = fakeLocks();
    const first = setup({ locks });
    const second = setup({ locks });
    const total = () => first.tones.length + second.tones.length;
    first.player.unlock(trusted());
    second.player.unlock(trusted());
    const racing = [first.player.play(), second.player.play()];
    await flush();
    expect(total()).toBe(1);
    // A second arrival inside the five seconds is quiet in every tab.
    const quiet = [first.player.play(), second.player.play()];
    await flush();
    expect(total()).toBe(1);
    await Promise.all(quiet);
    for (const resolve of [...first.release, ...second.release]) resolve();
    await Promise.all(racing);
    const later = [first.player.play(), second.player.play()];
    await flush();
    expect(total()).toBe(2);
    for (const resolve of [...first.release, ...second.release]) resolve();
    await Promise.all(later);
  });

  it("without Web Locks plays only in a visible tab, at most once in five seconds", async () => {
    let clock = 10_000;
    let visible = false;
    const { player, tones } = setup({ locks: undefined, now: () => clock, visible: () => visible });
    player.unlock(trusted());
    await player.play();
    expect(tones).toHaveLength(0);
    visible = true;
    await player.play();
    expect(tones).toHaveLength(1);
    clock += 4_999;
    await player.play();
    expect(tones).toHaveLength(1);
    clock += 1;
    await player.play();
    expect(tones).toHaveLength(2);
  });

  it("closes its audio", () => {
    const created: FakeAudio[] = [];
    const player = createChatSoundPlayer({
      createAudio: () => { const audio = new FakeAudio(); created.push(audio); return audio; },
      tone: () => undefined, locks: undefined, now: () => 0, visible: () => true, enabled: () => true,
    });
    player.unlock(trusted());
    player.close();
    expect(created[0]?.closed).toBe(true);
  });
});

describe("chat sound setting", () => {
  it("is on by default and off only when stored as off", () => {
    expect(chatSoundsEnabled()).toBe(true);
    setChatSoundsEnabled(false);
    expect(window.localStorage.getItem(chatSoundsKey)).toBe("off");
    expect(chatSoundsEnabled()).toBe(false);
    setChatSoundsEnabled(true);
    expect(window.localStorage.getItem(chatSoundsKey)).toBe("on");
    window.localStorage.setItem(chatSoundsKey, "garbage");
    expect(chatSoundsEnabled()).toBe(true);
  });

  it("counts unreadable storage as on and lets a failed write throw", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(chatSoundsEnabled()).toBe(true);
    expect(() => setChatSoundsEnabled(false)).toThrow();
  });
});
