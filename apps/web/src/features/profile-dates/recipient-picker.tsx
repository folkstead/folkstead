import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { profileDateRecipientLimit } from "../../../../../libs/contracts/src/profile-dates";
import { memberDirectorySchema } from "../../../../../libs/contracts/src/members";
import { Avatar, Button, Field, Skeleton, SkeletonList } from "../../../../../libs/ui/src/controls";
import { rememberCount, skeletonCount } from "../../list-memory";
import { api, communityPath } from "../../api";

export type Recipient = { membershipId: string; displayName: string };
type DirectoryState = { status: "idle" | "loading" | "error"; members: Recipient[] } | { status: "ready"; members: Recipient[] };
/** The loaded members, plus how many rows a skeleton shows before they arrive. */
type Directory = DirectoryState & { expected: number };

const searchThreshold = 8;
const listFormat = new Intl.ListFormat("en-US", { style: "long", type: "conjunction" });

export function describeRecipients(recipients: Recipient[]) {
  if (recipients.length === 0) return "Only you can see this date until you choose someone.";
  const names = recipients.map(({ displayName }) => displayName);
  if (names.length <= 3) return "Visible to " + listFormat.format(names) + ".";
  return "Visible to " + listFormat.format([...names.slice(0, 3), (names.length - 3) + " more"]) + ".";
}

/** Loads the member directory once per editor, on first use, and again on request. */
export function useMemberDirectory(communityId: string) {
  const [directory, setDirectory] = useState<DirectoryState>({ status: "idle", members: [] });
  const latest = useRef(0);

  async function load() {
    const request = ++latest.current;
    setDirectory((current) => ({ status: "loading", members: current.members }));
    try {
      const data = await api(communityPath(communityId) + "/members", memberDirectorySchema);
      const members = data.members.filter(({ membershipId }) => membershipId !== data.viewerMembershipId);
      if (request === latest.current) {
        rememberCount("member-picker", communityId, members.length);
        setDirectory({ status: "ready", members });
      }
      return members;
    } catch {
      if (request === latest.current) setDirectory((current) => ({ status: "error", members: current.members }));
      return undefined;
    }
  }
  return { directory: { ...directory, expected: skeletonCount("member-picker", communityId) }, load };
}

export function RecipientPicker({ fieldName, communitySlug, selected, directory, onLoad, onChange, disabled }: {
  fieldName: string;
  communitySlug: string;
  selected: Recipient[];
  directory: Directory;
  onLoad: () => void;
  onChange: (next: Recipient[]) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const groupRef = useRef<HTMLFieldSetElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const removeRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusAfter = useRef<string | undefined>(undefined);
  const listId = useId();
  const atLimit = selected.length >= profileDateRecipientLimit;
  const chosen = new Set(selected.map(({ membershipId }) => membershipId));
  const needle = query.trim().toLocaleLowerCase();
  const visible = directory.members.filter(({ displayName }) => !needle || displayName.toLocaleLowerCase().includes(needle));
  const nameCounts = new Map<string, number>();
  for (const { displayName } of directory.members) nameCounts.set(displayName, (nameCounts.get(displayName) ?? 0) + 1);

  useEffect(() => {
    if (open) groupRef.current?.focus();
  }, [open]);
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = undefined;
    (target === "open" ? openRef.current : removeRefs.current.get(target))?.focus();
  }, [selected]);

  function close() {
    setOpen(false);
    setQuery("");
    openRef.current?.focus();
  }
  function toggle(member: Recipient, checked: boolean) {
    onChange(checked ? [...selected, member] : selected.filter(({ membershipId }) => membershipId !== member.membershipId));
  }
  function remove(index: number) {
    const next = selected[index + 1] ?? selected[index - 1];
    focusAfter.current = next?.membershipId ?? "open";
    onChange(selected.filter((_, position) => position !== index));
  }
  function keyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }

  const empty = directory.status === "ready" && directory.members.length === 0;
  return <div className="stack-tight">
    {selected.length > 0 && <ul className="recipient-pills" aria-label={"Members who can see " + fieldName}>
      {selected.map((member, index) => <li className="recipient-pill" key={member.membershipId}>
        <span>{member.displayName}</span>
        <button type="button" aria-label={"Remove " + member.displayName} disabled={disabled}
          ref={(node) => {
            if (node) removeRefs.current.set(member.membershipId, node);
            else removeRefs.current.delete(member.membershipId);
          }}
          onClick={() => remove(index)}><span aria-hidden="true">×</span></button>
      </li>)}
    </ul>}
    <div><Button type="button" variant="secondary" ref={openRef} disabled={disabled} aria-expanded={open} aria-controls={open ? listId : undefined}
      onClick={() => {
        if (open) { close(); return; }
        if (directory.status === "idle") onLoad();
        setOpen(true);
      }}>Choose members</Button></div>
    {open && <fieldset id={listId} className="member-picker" tabIndex={-1} ref={groupRef} onKeyDown={keyDown}>
      <legend>Choose who can see {fieldName}</legend>
      <div className="member-picker-body">
      {directory.members.length > searchThreshold && <Field label="Search members" controlProps={{
        type: "search", value: query, onChange: (event) => setQuery(event.target.value),
        onKeyDown: (event) => { if (event.key === "Enter") event.preventDefault(); },
      }} />}
      <p className="meta" role="status">
        {query.trim() ? "Showing " + visible.length + " of " + directory.members.length + " members · " : ""}
        {selected.length} selected
      </p>
      <div className="member-picker-list">
        {directory.status === "loading" && directory.members.length === 0 && <SkeletonList label="Loading members" count={directory.expected}>
          {(row) => <span className="member-option" aria-hidden="true">
            <Skeleton width={18} height={18} />
            <Skeleton shape="round" width={28} height={28} />
            <span><Skeleton shape="inline" width={row % 2 ? "6rem" : "8rem"} /></span>
          </span>}
        </SkeletonList>}
        {directory.status === "error" && <div className="stack-tight">
          <p className="hint">We couldn’t load members.</p>
          <div><Button type="button" variant="quiet" onClick={onLoad}>Try again</Button></div>
        </div>}
        {empty && <p className="hint">There are no other members yet.</p>}
        {directory.members.length > 0 && visible.length === 0 && <p className="hint">No matching members. Try a different name.</p>}
        {visible.length > 0 && <ul>
          {visible.map((member) => {
            const checked = chosen.has(member.membershipId);
            return <li key={member.membershipId}>
              <label className="member-option">
                <input type="checkbox" checked={checked} disabled={disabled || (!checked && atLimit)}
                  onChange={(event) => toggle(member, event.target.checked)} />
                <Avatar name={member.displayName} />
                <span>{member.displayName}</span>
              </label>
              {(nameCounts.get(member.displayName) ?? 0) > 1 && <a target="_blank" rel="noopener"
                href={"/c/" + encodeURIComponent(communitySlug) + "/members/" + encodeURIComponent(member.membershipId)}
                aria-label={"View profile for " + member.displayName + " (opens in a new tab)"}>View profile</a>}
            </li>;
          })}
        </ul>}
      </div>
      {atLimit && <p className="hint">You can choose up to {profileDateRecipientLimit} members.</p>}
      <div><Button type="button" variant="secondary" onClick={close}>Done</Button></div>
      </div>
    </fieldset>}
  </div>;
}
