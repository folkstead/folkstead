import { useHookstate } from "@hookstate/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import {
  communitySchema,
  communityTimeZoneSchema,
  createCommunitySchema,
  currentTimeZoneName,
} from "@folkstead/contracts/community";
import type { Community, CreateCommunity } from "@folkstead/contracts/community";
import { Button, Field, InlineError, PageHeader } from "@folkstead/ui/controls";
import { Tray } from "@folkstead/ui/tray";
import { api, ApiError, CommunityPreview, detailsReuseWarning, localZone, useAction, useCreateOperation } from "#platform/web";
import { invalidLogo, logoHint, logoTypes, ThemePicker, uploadCommunityLogo, validLogo } from "./community-appearance-controls";

const detailsSchema = createCommunitySchema.pick({ name: true, purpose: true, displayName: true });
const steps = ["details", "appearance", "guidelines"] as const;
type Step = typeof steps[number];
type TextField = "name" | "purpose" | "displayName" | "guidelines";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The community this visit to setup follows creating, so setup offers its owner the next steps. */
    createdCommunity?: string;
  }
}
const stepFields = {
  details: ["name", "purpose", "displayName"],
  appearance: ["logo", "theme"],
  guidelines: ["guidelines"],
};
const suggestedGuidelines = "Treat each other with care. Listen and leave room for different experiences.\n\nAsk permission before sharing someone else's words, photos, or personal information.\n\nHelp keep this space welcoming. Harassment and discrimination have no place here.";

/** The creator's device zone starts the community's zone; a device that reports none the API accepts leaves it to the default. */
function initialDraft(displayName: string): CreateCommunity {
  const zone = communityTimeZoneSchema.safeParse(currentTimeZoneName(localZone()));
  return { name: "", purpose: "", displayName, guidelines: "", theme: "grove", ...(zone.success ? { timeZone: zone.data } : {}) };
}

export function CreateCommunityPage({ suggestedName, onCreated }: { suggestedName?: string | undefined; onCreated: () => void }) {
  // Only the preferred name from Your Details, held as it was when this page opened.
  const [suggested] = useState(suggestedName ?? "");
  const data = useHookstate<CreateCommunity>(() => initialDraft(suggested));
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("details");
  const [file, setFile] = useState<File>();
  const [logo, setLogo] = useState("");
  const [logoError, setLogoError] = useState("");
  const [created, setCreated] = useState<Community>();
  const [logoAction, setLogoAction] = useState<"continue" | "retry">();
  const heading = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const { pending, status, setStatus, run } = useAction();
  const operation = useCreateOperation();
  const focusStep = useRef(false);
  const focusField = useRef<string>();
  const editing = Boolean(data.name.get() || data.purpose.get() || data.displayName.get() !== suggested || data.guidelines.get() || file);
  // Keep the creation form in place during the initial upload. Once the retry screen opens, its controls stay put.
  const recovery = created && (!pending || logoAction !== undefined) ? created : undefined;

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setLogo(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (focusStep.current) {
      focusStep.current = false;
      heading.current?.querySelector("h1")?.focus();
    }
  }, [step, recovery]);

  useEffect(() => {
    if (pending || recovery) return;
    const first = focusField.current;
    focusField.current = undefined;
    if (first) form.current?.querySelector<HTMLElement>(`[name="${first}"]:checked, [name="${first}"]:not([type="radio"])`)?.focus();
  }, [pending, recovery, status, step]);

  function goTo(next: Step) {
    setStatus({ message: "", fields: {} });
    focusStep.current = true;
    setStep(next);
  }

  function showFieldErrors(fields: Record<string, string[]>) {
    const affected = steps.find((candidate) => stepFields[candidate].some((field) => fields[field]?.length));
    if (affected) {
      focusField.current = stepFields[affected].find((field) => fields[field]?.length);
      setStep(affected);
    }
    setStatus({ message: "", fields });
  }

  function clearFieldError(field: string) {
    if (!status.fields[field]) return;
    const fields = { ...status.fields };
    delete fields[field];
    setStatus({ ...status, fields });
  }

  function edit(field: TextField, value: string) {
    data[field].set(value);
    clearFieldError(field);
  }

  async function finish(community: Community) {
    onCreated();
    await navigate({ to: "/c/$slug/start", params: { slug: community.slug },
      state: { createdCommunity: community.id, detailsReview: suggested ? "warned" : "offer" } });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || created) return;
    if (step === "details") {
      const result = detailsSchema.safeParse({
        name: data.name.get(), purpose: data.purpose.get(), displayName: data.displayName.get(),
      });
      if (result.success) goTo("appearance");
      else showFieldErrors(z.flattenError(result.error).fieldErrors);
      return;
    }
    if (step === "appearance") {
      if (logoError) showFieldErrors({ logo: [logoError] });
      else goTo("guidelines");
      return;
    }
    const result = createCommunitySchema.safeParse(data.get({ noproxy: true }));
    if (!result.success) {
      showFieldErrors(z.flattenError(result.error).fieldErrors);
      return;
    }
    void run(async (isCurrent) => {
      const community = await api("/api/communities", communitySchema, operation.request(result.data)).catch((error: unknown) => {
        if (isCurrent() && error instanceof ApiError && steps.some((candidate) => stepFields[candidate].some((field) => error.fieldErrors[field]?.length))) {
          showFieldErrors(error.fieldErrors);
          return undefined;
        }
        throw error;
      });
      if (!community) return;
      operation.complete();
      if (file) {
        focusStep.current = true;
        setCreated(community);
        try {
          await uploadCommunityLogo(community.id, file);
        } catch {
          setStatus({ message: "Your community is ready. We couldn't upload its logo.", fields: {} });
          return;
        }
      }
      if (isCurrent()) await finish(community);
    });
  }

  const fieldError = (name: string) => status.fields[name]?.[0];
  const errorCount = stepFields[step].filter((field) => fieldError(field) || (field === "logo" && logoError)).length;

  return (
    <div className="account-page">
      <div ref={heading}>
        <PageHeader
          plain
          back={{ label: "Your Communities", link: <Link to="/communities" /> }}
          eyebrow={recovery ? "Your community is ready" : `Step ${steps.indexOf(step) + 1} of ${steps.length}`}
          title={recovery ? "Community Logo" : step === "details" ? "Create a Community" : step === "appearance" ? "Make it feel like your place." : "Community Guidelines"}
        >
          {recovery ? recovery.name : step === "details" ? "Give your community a name and a reason to gather." : step === "appearance" ? "A shared layout, with a personality that’s yours." : undefined}
        </PageHeader>
      </div>
      <div className="layout">
        {recovery && file ? (
          <section className="form-stack min-w-0 wrap-anywhere" aria-busy={pending}>
            <InlineError>{status.message}</InlineError>
            <div className="row spread">
              <Button variant="secondary" disabled={pending} pending={pending && logoAction === "continue"} onClick={() => void run(async () => {
                setLogoAction("continue");
                await finish(recovery);
              })}>Continue without logo</Button>
              <Button disabled={pending} pending={pending && logoAction === "retry"} onClick={() => void run(async (isCurrent) => {
                setLogoAction("retry");
                await uploadCommunityLogo(recovery.id, file);
                if (isCurrent()) await finish(recovery);
              }, "We couldn't upload the logo. Please try again.")}>Retry logo upload</Button>
            </div>
          </section>
        ) : (
          <form ref={form} noValidate className="form-stack min-w-0 wrap-anywhere" aria-busy={pending} data-release-editing={editing || pending || undefined} onSubmit={submit}>
            {step === "details" && <>
              <Field label="Community name (required)" error={fieldError("name")} controlProps={{ id: "create-name", name: "name", value: data.name.get(), onChange: (event) => edit("name", event.target.value), required: true, maxLength: 70 }} />
              <Field as="textarea" label="What brings you together? (required)" hint="You can set up a regular meetup next." error={fieldError("purpose")} controlProps={{ name: "purpose", value: data.purpose.get(), onChange: (event) => edit("purpose", event.target.value), required: true, maxLength: 300 }} />
              <Field label="Your name in this community (required)"
                hint={(suggested ? "From Your Details. You can change it. " : "") + "All members here will see this name. You can review other details after creation."}
                error={fieldError("displayName")} controlProps={{ name: "displayName", value: data.displayName.get(), onChange: (event) => edit("displayName", event.target.value), required: true, maxLength: 60 }} />
              {suggested && <p className="reuse-note">{detailsReuseWarning}</p>}
            </>}
            {step === "appearance" && <>
              <ThemePicker value={data.theme.get()} disabled={pending} error={fieldError("theme")} onChange={(theme) => { data.theme.set(theme); clearFieldError("theme"); }} />
              <Field label="Community logo (optional)" hint={logoHint} error={logoError || fieldError("logo")}
                controlProps={{ name: "logo", type: "file", accept: logoTypes.join(","), disabled: pending, onChange: (event) => {
                  clearFieldError("logo");
                  const image = event.target.files?.[0];
                  if (image && !validLogo(image)) {
                    setLogoError(invalidLogo);
                    return;
                  }
                  setLogoError("");
                  setLogo("");
                  setFile(image);
                } }} />
              {(file || logoError || fieldError("logo")) && <div className="row spread">
                {file && <span className="hint">{file.name}</span>}
                <Button variant="secondary" type="button" disabled={pending} onClick={(event) => {
                  const input = event.currentTarget.form?.querySelector('input[type="file"]');
                  if (input instanceof HTMLInputElement) input.value = "";
                  setFile(undefined);
                  setLogo("");
                  setLogoError("");
                  clearFieldError("logo");
                }}>Remove logo</Button>
              </div>}
            </>}
            {step === "guidelines" && <>
              <Field as="textarea" label="Community guidelines (required)" hint="New members will read and accept these before joining."
                error={fieldError("guidelines")} controlProps={{ name: "guidelines", value: data.guidelines.get(), onChange: (event) => edit("guidelines", event.target.value), disabled: pending, required: true, maxLength: 1_000 }} />
              <div>
                <Button type="button" variant="secondary" disabled={pending || Boolean(data.guidelines.get().trim())} onClick={() => {
                  edit("guidelines", suggestedGuidelines);
                  form.current?.querySelector<HTMLElement>('[name="guidelines"]')?.focus();
                }}>Start from suggested guidelines</Button>
              </div>
            </>}
            <Tray label="Community creation actions" className="form-stack">
              <InlineError>{status.message}</InlineError>
              <div className="row spread">
                <p className="hint m-0" role="status">{errorCount === 1 ? "1 field needs attention" : errorCount > 1 ? `${errorCount} fields need attention` : ""}</p>
                <div className="row ms-auto justify-end">
                  {step !== "details" && <Button type="button" variant="secondary" disabled={pending} onClick={() => goTo(step === "guidelines" ? "appearance" : "details")}>Back</Button>}
                  <Button type="submit" pending={pending}>{step === "guidelines" ? "Create community" : "Continue"}</Button>
                </div>
              </div>
            </Tray>
          </form>
        )}
        <CommunityPreview name={data.name.get()} purpose={data.purpose.get()} theme={data.theme.get()} logo={logo} />
      </div>
    </div>
  );
}
