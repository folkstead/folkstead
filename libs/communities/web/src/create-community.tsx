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
import { api, ApiError, CommunityPreview, localZone, useAction, useCreateOperation } from "#platform/web";
import { invalidLogo, logoHint, logoTypes, ThemePicker, uploadCommunityLogo, validLogo } from "./community-appearance-controls";

const detailsSchema = createCommunitySchema.pick({ name: true, purpose: true, displayName: true });

/** The creator's device zone starts the community's zone; a device that reports none the API accepts leaves it to the default. */
function initialDraft(): CreateCommunity {
  const zone = communityTimeZoneSchema.safeParse(currentTimeZoneName(localZone()));
  return { name: "", purpose: "", displayName: "", guidelines: "", theme: "grove", ...(zone.success ? { timeZone: zone.data } : {}) };
}

export function CreateCommunityPage({ onCreated }: { onCreated: () => void }) {
  const data = useHookstate<CreateCommunity>(initialDraft);
  const navigate = useNavigate();
  const [stage, setStage] = useState(1);
  const [file, setFile] = useState<File>();
  const [logo, setLogo] = useState("");
  const [logoError, setLogoError] = useState("");
  const [created, setCreated] = useState<Community>();
  const [logoAction, setLogoAction] = useState<"continue" | "retry">();
  const heading = useRef<HTMLDivElement>(null);
  const { pending, status, setStatus, run } = useAction();
  const operation = useCreateOperation();
  const focusStep = useRef(false);
  const editing = Boolean(data.name.get() || data.purpose.get() || data.displayName.get() || file);
  // Keep the creation form in place during the initial upload. Once the retry screen opens, its controls stay put.
  const recovery = created && (!pending || logoAction !== undefined) ? created : undefined;

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setLogo(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (focusStep.current) heading.current?.querySelector("h1")?.focus();
  }, [stage, recovery]);

  function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = detailsSchema.safeParse({
      name: data.name.get(), purpose: data.purpose.get(), displayName: data.displayName.get(),
    });
    if (!result.success) {
      setStatus({ message: "Complete the highlighted fields.", fields: z.flattenError(result.error).fieldErrors });
      return;
    }
    setStatus({ message: "", fields: {} });
    focusStep.current = true;
    setStage(2);
  }

  async function finish(community: Community) {
    onCreated();
    await navigate({ to: "/c/$slug/invitations", params: { slug: community.slug } });
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (logoError || created) return;
    const result = createCommunitySchema.safeParse(data.get({ noproxy: true }));
    if (!result.success) {
      setStatus({ message: "Complete the highlighted fields.", fields: z.flattenError(result.error).fieldErrors });
      return;
    }
    void run(async (isCurrent) => {
      const community = await api("/api/communities", communitySchema, operation.request(result.data)).catch((error: unknown) => {
        if (error instanceof ApiError && ["name", "purpose", "displayName"].some((field) => error.fieldErrors[field]?.length)) {
          setStage(1);
        }
        throw error;
      });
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

  const fieldError = (name: keyof CreateCommunity) => status.fields[name]?.[0];

  return (
    <div className="account-page">
      <div ref={heading}>
        <PageHeader
          plain
          back={{ label: "Your Communities", link: <Link to="/communities" /> }}
          eyebrow={recovery ? "Your community is ready" : stage === 1 ? "Step 1 of 2" : "Create a Community · Step 2 of 2"}
          title={recovery ? "Community Logo" : stage === 1 ? "Create a Community" : "Make it feel like your place."}
        >
          {recovery ? recovery.name : stage === 1 ? "Give your community a name and a reason to gather." : "A shared layout, with a personality that’s yours."}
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
        ) : stage === 1 ? (
          <form key="details" className="form-stack min-w-0 wrap-anywhere" data-release-editing={editing || undefined} onSubmit={submitDetails}>
            <Field label="Community name" error={fieldError("name")} controlProps={{ id: "create-name", name: "name", value: data.name.get(), onChange: (event) => data.name.set(event.target.value), required: true, maxLength: 70 }} />
            <Field as="textarea" label="What brings you together?" error={fieldError("purpose")} controlProps={{ name: "purpose", value: data.purpose.get(), onChange: (event) => data.purpose.set(event.target.value), required: true, maxLength: 300 }} />
            <Field label="Your name in this community" hint="This name belongs to this community. Your other profiles stay separate."
              error={fieldError("displayName")} controlProps={{ name: "displayName", value: data.displayName.get(), onChange: (event) => data.displayName.set(event.target.value), required: true, maxLength: 60 }} />
            <InlineError>{status.message}</InlineError>
            <div className="row spread">
              <Button type="submit">Continue</Button>
            </div>
          </form>
        ) : (
          <form key="customize" className="form-stack min-w-0 wrap-anywhere" aria-busy={pending} data-release-editing={editing || pending || undefined} onSubmit={create}>
            <Field label="Community logo (optional)" hint={logoHint} error={logoError}
              controlProps={{ type: "file", accept: logoTypes.join(","), disabled: pending, onChange: (event) => {
                const image = event.target.files?.[0];
                if (image && !validLogo(image)) {
                  setLogoError(invalidLogo);
                  return;
                }
                setLogoError("");
                setLogo("");
                setFile(image);
              } }} />
            {(file || logoError) && <div className="row spread">
              {file && <span className="hint">{file.name}</span>}
              <Button variant="secondary" type="button" disabled={pending} onClick={(event) => {
                const input = event.currentTarget.form?.querySelector('input[type="file"]');
                if (input instanceof HTMLInputElement) input.value = "";
                setFile(undefined);
                setLogo("");
                setLogoError("");
              }}>Remove logo</Button>
            </div>}
            <ThemePicker value={data.theme.get()} disabled={pending} onChange={(theme) => data.theme.set(theme)} />
            <Field as="textarea" label="Community guidelines" hint="New members will read and accept these before joining."
              error={fieldError("guidelines")} controlProps={{ name: "guidelines", value: data.guidelines.get(), onChange: (event) => data.guidelines.set(event.target.value), disabled: pending, required: true, maxLength: 1_000 }} />
            <InlineError>{status.message}</InlineError>
            <div className="row spread">
              <Button type="button" variant="secondary" disabled={pending} onClick={() => {
                setStatus({ message: "", fields: {} });
                setStage(1);
              }}>Back</Button>
              <Button type="submit" disabled={!!logoError} pending={pending}>Create community</Button>
            </div>
          </form>
        )}
        <CommunityPreview name={data.name.get()} purpose={data.purpose.get()} theme={data.theme.get()} logo={logo} />
      </div>
    </div>
  );
}
