import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import { featureLockReasons, featureModeSchema, featureRecords, featureSettingSchema, ownerOnlyFeature, subFeatures } from "@folkstead/contracts/features";
import type { FeatureLock, FeatureMode, FeatureRecordOf, FeatureSettings } from "@folkstead/contracts/features";
import { Button, Chip, ChevronIcon, InlineError, Notice, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { communityPath } from "#platform/web";
import { UnsavedChangesGuard } from "@folkstead/ui/unsaved-changes";
import { SettingsSave, SettingsSaveBar, useSettingsSave } from "./community-settings";

type Records = readonly FeatureRecordOf<string>[];

function ownChoice(settings: FeatureSettings, record: FeatureRecordOf<string>): FeatureMode {
  return settings.features.find(({ id }) => id === record.id)?.mode ?? record.default;
}

function lockOf(settings: FeatureSettings, record: FeatureRecordOf<string>): FeatureLock | undefined {
  return settings.features.find(({ id }) => id === record.id)?.locked;
}

type Hidden = { parent: FeatureRecordOf<string>; locked: boolean };

/** The nearest ancestor, or feature it requires, that `hides` this feature; nearer ones first. */
function hiddenWhere(record: FeatureRecordOf<string>, records: Records, hides: (found: FeatureRecordOf<string>) => Hidden | undefined, seen: ReadonlySet<string> = new Set()): Hidden | undefined {
  const next = new Set(seen).add(record.id);
  const depends = [record.parent, ...record.requires]
    .flatMap((id) => records.find((candidate) => candidate.id === id) ?? []).filter(({ id }) => !next.has(id));
  for (const found of depends) {
    const reason = hides(found);
    if (reason) return reason;
  }
  for (const found of depends) {
    const reason = hiddenWhere(found, records, hides, next);
    if (reason) return reason;
  }
  return undefined;
}

/** The nearest ancestor, or required feature, whose own choice is off, which hides this feature from members. */
export function hiddenBy(settings: FeatureSettings, record: FeatureRecordOf<string>, records: Records = featureRecords): FeatureRecordOf<string> | undefined {
  return hiddenWhere(record, records, (found) => ownChoice(settings, found) === "off" ? { parent: found, locked: false } : undefined)?.parent;
}

/** The nearest ancestor, or required feature, that is off or locked, which hides this feature from members. `hiddenBy` answers for off alone. */
export function hiddenReason(settings: FeatureSettings, record: FeatureRecordOf<string>, records: Records = featureRecords): Hidden | undefined {
  return hiddenWhere(record, records, (found) => {
    const locked = lockOf(settings, found) !== undefined;
    return locked || ownChoice(settings, found) === "off" ? { parent: found, locked } : undefined;
  });
}

/** "Meetups", "Meetups and Chat": the features this one needs, for the Features page. */
export function needsOf(record: FeatureRecordOf<string>, records: Records = featureRecords): string {
  return new Intl.ListFormat("en", { style: "long", type: "conjunction" })
    .format(record.requires.flatMap((id) => records.find((candidate) => candidate.id === id)?.title ?? []));
}

function FeatureRows({ community, settings, records, list }: { community: Community; settings: FeatureSettings; records: Records; list: Records }) {
  const id = useId();
  return <ul className="item-rows">
    {list.map((record) => {
      const children = subFeatures(record.id, records);
      const hidden = hiddenReason(settings, record, records);
      const needs = needsOf(record, records);
      const locked = lockOf(settings, record);
      return <li key={record.id}>
        {locked ? <div className="feature-locked">
          <span className="item-title">{record.title}{" "}<Chip>Locked</Chip></span>
          <span className="hint">{record.summary}</span>
          <span className="hint">{featureLockReasons[locked]}</span>
        </div> : <Link to="/c/$slug/admin/features/$featureId" params={{ slug: community.slug, featureId: record.id }}
          aria-labelledby={id + "-title-" + record.id} aria-describedby={id + "-summary-" + record.id}>
          <span className="item-title" id={id + "-title-" + record.id}>{record.title}{" "}
            <Chip tone={ownChoice(settings, record) === "on" ? "success" : undefined}>{ownChoice(settings, record) === "on" ? "On" : "Off"}</Chip>
          </span>
          <span className="hint" id={id + "-summary-" + record.id}>{record.summary}{needs && ` Needs ${needs}.`}{hidden && ` Hidden while ${hidden.parent.title} is ${hidden.locked ? "unavailable" : "off"}.`}</span>
          <ChevronIcon />
        </Link>}
        {children.length > 0 && <SubFeatures community={community} settings={settings} records={records} list={children} />}
      </li>;
    })}
  </ul>;
}

function SubFeatures({ community, settings, records, list }: { community: Community; settings: FeatureSettings; records: Records; list: Records }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const on = list.filter((child) => ownChoice(settings, child) === "on" && lockOf(settings, child) === undefined).length;
  return <div className="feature-subs">
    <Button type="button" variant="quiet" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>Sub-features, {on} of {list.length} on</Button>
    <div id={id} className="feature-sub-list" hidden={!open}>
      {open && <FeatureRows community={community} settings={settings} records={records} list={list} />}
    </div>
  </div>;
}

export function FeaturesPage({ community, settings, records = featureRecords }: { community: Community; settings: FeatureSettings; records?: Records }) {
  const id = useId();
  const visible = community.membership.role === "owner" ? records : records.filter(({ id }) => !ownerOnlyFeature(id));
  const sections = [
    { title: "Main Areas", list: visible.filter(({ parent, group }) => parent === null && group === "main") },
    { title: "Extras", list: visible.filter(({ parent, group }) => parent === null && group === "extra") },
  ].filter(({ list }) => list.length > 0);
  return <>
    <PageHeader plain eyebrow={community.name} title="Features">Choose which features your community uses. Turning a feature off hides it and keeps its content.</PageHeader>
    <div className="stack">
      {sections.map(({ title, list }) => <section key={title} aria-labelledby={id + title}>
        <SectionHeading><h2 id={id + title}>{title}</h2></SectionHeading>
        <nav className="panel settings-list feature-list" aria-labelledby={id + title}>
          <FeatureRows community={community} settings={settings} records={visible} list={list} />
        </nav>
      </section>)}
    </div>
  </>;
}

const modeOptions: Record<FeatureMode, string> = { on: "On", off: "Off" };

export function FeaturePage({ community, record, mode, ancestorOff, ancestorLocked, locked, needs, inlineSave = false }: {
  community: Community; record: FeatureRecordOf<string>; mode: FeatureMode; ancestorOff?: string; ancestorLocked?: string; locked?: FeatureLock; needs?: string; inlineSave?: boolean;
}) {
  if (locked) return <>
    <PageHeader plain eyebrow={community.name} title={record.title}>{record.summary}</PageHeader>
    <Notice label="Locked">
      <p><strong>{record.title} is locked.</strong></p>
      <p>{featureLockReasons[locked]}</p>
      <p>Your community’s choice is kept and returns when the feature is available.</p>
    </Notice>
  </>;
  return <FeatureForm community={community} record={record} mode={mode} ancestorOff={ancestorOff} ancestorLocked={ancestorLocked} needs={needs} inlineSave={inlineSave} />;
}

function FeatureForm({ community, record, mode, ancestorOff, ancestorLocked, needs, inlineSave }: {
  community: Community; record: FeatureRecordOf<string>; mode: FeatureMode; ancestorOff: string | undefined; ancestorLocked: string | undefined; needs: string | undefined; inlineSave: boolean;
}) {
  const [draft, setDraft] = useState<{ expected: FeatureMode; value: FeatureMode }>();
  const [confirming, setConfirming] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const returnFocus = useRef(false);
  const value = draft?.value ?? mode;
  const action = useSettingsSave(
    communityPath(community.id) + "/features/" + record.id, record.title + " saved.", () => { setDraft(undefined); setConfirming(false); }, featureSettingSchema,
  );
  const changed = !!draft && draft.value !== draft.expected;
  // Turning a main area off is the one change that takes a whole tab from members, so it asks first.
  const asksFirst = record.parent === null && record.group === "main";
  const save = (next: { expected: FeatureMode; value: FeatureMode }) => action.save(
    { mode: next.value, expectedMode: next.expected }, record.title + " turned " + next.value + ".",
  );
  useEffect(() => {
    if (action.conflict) setConfirming(false);
  }, [action.conflict]);
  useEffect(() => {
    if (confirming) form.current?.querySelector<HTMLElement>(".feature-confirm button")?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      form.current?.querySelector<HTMLElement>("button[type=submit]")?.focus();
    }
  }, [confirming]);
  return <>
    <PageHeader plain eyebrow={community.name} title={record.title}>{record.summary}</PageHeader>
    <form ref={form} className="form-stack max-w-xl" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
      event.preventDefault();
      if (!draft || !changed) return;
      if (draft.value === "off" && asksFirst) setConfirming(true);
      else save(draft);
    }}>
      <fieldset className="theme-field" disabled={action.pending || confirming}>
        <legend>{record.title}</legend>
        <div className="stack-tight">
          {featureModeSchema.options.map((option) => <label key={option} className="check check-row">
            <input type="radio" name="mode" value={option} checked={value === option}
              onChange={() => setDraft({ expected: draft?.expected ?? mode, value: option })} />
            <span>{modeOptions[option]}</span>
          </label>)}
        </div>
      </fieldset>
      <p className="hint">{record.whenOff} Nothing is deleted, and turning it on again brings everything back.</p>
      {needs && <p className="hint">Needs {needs}.</p>}
      {ancestorOff && <p className="hint">Hidden while {ancestorOff} is off. Your choice here is kept.</p>}
      {ancestorLocked && <p className="hint">Hidden while {ancestorLocked} is unavailable. Your choice here is kept.</p>}
      {confirming && draft ? <Notice tone="danger" className="feature-confirm">
        <p><strong>Turn off {record.title}?</strong></p>
        <p>{record.whenOff}</p>
        <p>Nothing is deleted, and turning it on again brings everything back. Members are not notified.</p>
        <InlineError>{action.status.message}</InlineError>
        <div className="row">
          <Button type="button" variant="danger" pending={action.pending} onClick={() => save(draft)}>Turn off {record.title}</Button>
          <Button type="button" variant="quiet" disabled={action.pending} onClick={() => { returnFocus.current = true; setConfirming(false); }}>Cancel</Button>
        </div>
      </Notice> : inlineSave ? <SettingsSave {...action} changed={changed} /> : <SettingsSaveBar action={action} changed={changed} />}
    </form>
    {confirming && !inlineSave && <UnsavedChangesGuard when={changed || action.pending} />}
  </>;
}
