import { Accessibility } from "@dnd-kit/dom";
import { DragDropProvider, PointerSensor } from "@dnd-kit/react";
import { isSortableOperation, useSortable } from "@dnd-kit/react/sortable";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { communityAreas, communityTabs, phoneBarTabs } from "@folkstead/contracts/areas";
import type { AreaCommunity } from "@folkstead/contracts/areas";
import type { Community } from "@folkstead/contracts/community";
import { MoveControls, PageHeader } from "@folkstead/ui/controls";
import { communityPath } from "#platform/web";
import { SettingsSave, useSettingsSave } from "./community-settings";

const pointerSensors = [PointerSensor];

const pinOf = (area: string) => communityAreas.find(({ id }) => id === area)?.pin ?? null;

/** The list with the item at `from` moved to index `to`. An index out of range leaves the list as it was. */
export function reorder(order: readonly string[], from: number, to: number): string[] {
  const item = order[from];
  if (item === undefined || to < 0 || to >= order.length) return [...order];
  const rest = order.filter((_, index) => index !== from);
  return [...rest.slice(0, to), item, ...rest.slice(to)];
}

/** The tabs a member sees, for an owner's payload and a draft order. */
function memberTabs(community: AreaCommunity, order: readonly string[]) {
  return communityTabs({ features: community.features, tabOrder: order, membership: { role: "member" } });
}

function onPhoneBar(community: AreaCommunity, order: readonly string[], area: string) {
  return memberTabs(community, order).findIndex((tab) => tab.area === area) < phoneBarTabs;
}

const placementLabel = (phoneBar: boolean) => phoneBar ? "Phone bar" : "Under More";

export function NavigationPreview({ tabs }: { tabs: readonly { area: string; label: string }[] }) {
  const id = useId();
  const bar = tabs.slice(0, tabs.length > phoneBarTabs ? phoneBarTabs : tabs.length);
  const more = tabs.slice(phoneBarTabs);
  return <section className="panel navigation-preview" aria-labelledby={id}>
    <h2 id={id}>Phone bar preview</h2>
    <div className="navigation-bar" aria-hidden="true">
      {bar.map((tab) => <span key={tab.area}>{tab.label}</span>)}
      {more.length > 0 && <span>More</span>}
    </div>
    <p className="hint">{more.length > 0 ? `Under More: ${more.map(({ label }) => label).join(", ")}.` : "Every tab fits on the phone bar, so there is no More."}</p>
    <p className="hint">Only owners see Admin, which is always last.</p>
  </section>;
}

function MovableRow({ area, label, index, count, phoneBar, disabled, onMove }: {
  area: string; label: string; index: number; count: number; phoneBar: boolean; disabled: boolean; onMove: (offset: -1 | 1) => void;
}) {
  const sortable = useSortable({ id: area, index, disabled, data: { name: label } });
  return <li ref={sortable.ref} data-area={area} data-dragging={sortable.isDragging || undefined}>
    <span className="navigation-handle" ref={sortable.handleRef} aria-hidden="true">⠿</span>
    <span className="navigation-name">{label}</span>
    <span className="navigation-placement">{placementLabel(phoneBar)}</span>
    <MoveControls name={label} index={index} count={count} disabled={disabled} onMove={onMove} />
  </li>;
}

export function NavigationPage({ community }: { community: Community }) {
  const [draft, setDraft] = useState<{ expected: string[]; order: string[] }>();
  const [announcement, setAnnouncementText] = useState("");
  const [focus, setFocus] = useState<{ area: string; direction: "up" | "down" }>();
  const list = useRef<HTMLOListElement>(null);
  const owned = communityTabs(community);
  const labelOf = (area: string) => owned.find((tab) => tab.area === area)?.label ?? area;
  const shown = owned.filter(({ area }) => pinOf(area) === null).map(({ area }) => area);
  const order = draft?.order ?? shown;
  const changed = !!draft && draft.order.join() !== draft.expected.join();
  const action = useSettingsSave(communityPath(community.id) + "/settings/navigation", "Navigation saved.", () => setDraft(undefined));
  const locked = action.pending || action.conflict;
  const arranged = communityTabs({ ...community, tabOrder: order });
  // A repeated message gets an invisible suffix so assistive technology announces it again.
  const announce = (message: string) => setAnnouncementText((previous) => previous === message ? message + "\u200b" : message);

  useLayoutEffect(() => {
    if (!focus) return;
    const [up, down] = Array.from(list.current?.querySelectorAll<HTMLButtonElement>(`li[data-area="${focus.area}"] button`) ?? []);
    const [first, other] = focus.direction === "up" ? [up, down] : [down, up];
    (first && !first.disabled ? first : other)?.focus();
  }, [focus]);

  function place(next: string[], area: string, count: number) {
    return `Position ${next.indexOf(area) + 1} of ${count}. ${onPhoneBar(community, next, area) ? "On the phone bar." : "Under More."}`;
  }

  function apply(next: string[]) {
    setDraft({ expected: draft?.expected ?? shown, order: next });
  }

  function move(area: string, offset: -1 | 1) {
    const from = order.indexOf(area);
    const next = reorder(order, from, from + offset);
    apply(next);
    announce(`${labelOf(area)} moved ${offset < 0 ? "up" : "down"}. ${place(next, area, next.length)}`);
    setFocus({ area, direction: offset < 0 ? "up" : "down" });
  }

  const row = (area: string, note: string) => <li key={area} data-area={area} className="navigation-fixed">
    <span className="navigation-name">{labelOf(area)}</span>
    {pinOf(area) === "first" && <span className="navigation-placement">Phone bar</span>}
    <span className="hint navigation-note">{note}</span>
  </li>;

  return <>
    <PageHeader eyebrow={community.name} title="Navigation">Choose the order of your community’s tabs. Every member sees the same order.</PageHeader>
    <div className="layout">
      <form className="panel form-stack" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
        event.preventDefault();
        if (draft && changed) action.save({ order: draft.order, expectedOrder: draft.expected });
      }}>
        <DragDropProvider sensors={pointerSensors} plugins={(defaults) => defaults.filter((plugin) => plugin !== Accessibility)}
          onDragStart={({ operation: { source } }) => {
            const name: unknown = source?.data.name;
            if (typeof name === "string") announce(`Dragging ${name}.`);
          }}
          onDragEnd={(event) => {
            const { operation, canceled } = event;
            const source = isSortableOperation(operation) ? operation.source : null;
            if (canceled || !source || source.index === source.initialIndex) {
              announce("Drag ended. Order unchanged.");
              return;
            }
            const next = reorder(order, source.initialIndex, source.index);
            apply(next);
            const area = next[source.index];
            if (area !== undefined) announce(`${labelOf(area)} moved. ${place(next, area, next.length)}`);
          }}>
          <ol className="navigation-list" ref={list} aria-label="Tab order">
            {arranged.filter(({ area }) => pinOf(area) === "first").map(({ area }) => row(area, "Always first"))}
            {order.map((area, index) => <MovableRow key={area} area={area} label={labelOf(area)} index={index} count={order.length}
              phoneBar={onPhoneBar(community, order, area)} disabled={locked} onMove={(offset) => move(area, offset)} />)}
            {arranged.filter(({ area }) => pinOf(area) === "last").map(({ area }) => row(area, "Always last. Only owners see it"))}
          </ol>
        </DragDropProvider>
        <p className="hint">Drag a tab by its handle, or use the Move buttons. The first three tabs go on the phone bar and the rest under More.</p>
        <SettingsSave {...action} changed={changed} />
        <p className="sr-only" role="status">{announcement}</p>
      </form>
      <NavigationPreview tabs={memberTabs(community, order)} />
    </div>
  </>;
}
