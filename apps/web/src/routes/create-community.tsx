import { useHookstate } from "@hookstate/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import {
  communitySchema,
  communityThemeSchema,
  createCommunitySchema,
} from "../../../../libs/contracts/src/community";
import type { Community, CreateCommunity } from "../../../../libs/contracts/src/community";
import { Button, Input, Textarea } from "../../../../libs/ui/src/controls";
import { ApiError, api, apiAction, communityPath, jsonPost } from "../api";
import { useAction } from "../state";
import { CommunityPreview, Intro } from "./communities";

const detailsSchema = createCommunitySchema.pick({ name: true, purpose: true, displayName: true });
const themes = { grove: "Grove", clay: "Clay", ink: "Ink" };
const logoTypes = ["image/png", "image/jpeg", "image/webp"];

export function CreateCommunityPage({ onCreated }: { onCreated: () => void }) {
  const data = useHookstate<CreateCommunity>({ name: "", purpose: "", displayName: "", guidelines: "", theme: "grove" });
  const navigate = useNavigate();
  const [stage, setStage] = useState(1);
  const [file, setFile] = useState<File>();
  const [logo, setLogo] = useState("");
  const [logoError, setLogoError] = useState("");
  const [created, setCreated] = useState<Community>();
  const heading = useRef<HTMLDivElement>(null);
  const { pending, status, setStatus, run } = useAction();
  const focusStep = useRef(false);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setLogo(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (focusStep.current) heading.current?.querySelector("h1")?.focus();
  }, [stage, created]);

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

  async function uploadLogo(community: Community, image: File) {
    await apiAction(communityPath(community.id) + "/logo", {
      method: "PUT",
      headers: { "Content-Type": image.type },
      body: image,
    });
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
      const community = await api("/api/communities", communitySchema, jsonPost(result.data)).catch((error: unknown) => {
        if (error instanceof ApiError && ["name", "purpose", "displayName"].some((field) => error.fieldErrors[field]?.length)) {
          setStage(1);
        }
        throw error;
      });
      if (file) {
        focusStep.current = true;
        setCreated(community);
        try {
          await uploadLogo(community, file);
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
    <>
      <div ref={heading}>
        <Intro
          label={created ? "Your community is ready" : "Create a community · " + stage + " of 2"}
          title={created ? "Community logo" : stage === 1 ? "Create your community" : "Make it feel like your place."}
        >
          {created ? created.name : stage === 1 ? "Give your community a name and a reason to gather." : "A shared layout, with a personality that’s yours."}
        </Intro>
      </div>
      <div className="layout">
        {created && file ? (
          <section className="panel form-stack" aria-busy={pending}>
            {status.message && <p className="error" role="alert">{status.message}</p>}
            <div className="row spread">
              <Button variant="secondary" disabled={pending} onClick={() => void run(() => finish(created))}>Continue without logo</Button>
              <Button disabled={pending} onClick={() => void run(async (isCurrent) => {
                await uploadLogo(created, file);
                if (isCurrent()) await finish(created);
              }, "We couldn't upload the logo. Please try again.")}>Retry logo upload</Button>
            </div>
          </section>
        ) : stage === 1 ? (
          <form key="details" className="panel form-stack" onSubmit={submitDetails}>
            <label>Community name
              <Input name="name" value={data.name.get()} onChange={(event) => data.name.set(event.target.value)} required maxLength={70} aria-invalid={!!fieldError("name")} aria-describedby={fieldError("name") ? "create-name-error" : undefined} />
              {fieldError("name") && <span id="create-name-error" className="error">{fieldError("name")}</span>}
            </label>
            <label>What brings you together?
              <Textarea name="purpose" value={data.purpose.get()} onChange={(event) => data.purpose.set(event.target.value)} required maxLength={300} aria-invalid={!!fieldError("purpose")} aria-describedby={fieldError("purpose") ? "create-purpose-error" : undefined} />
              {fieldError("purpose") && <span id="create-purpose-error" className="error">{fieldError("purpose")}</span>}
            </label>
            <label>Your name in this community
              <Input name="displayName" value={data.displayName.get()} onChange={(event) => data.displayName.set(event.target.value)} required maxLength={60} aria-invalid={!!fieldError("displayName")} aria-describedby={fieldError("displayName") ? "create-display-error" : "create-display-hint"} />
              {fieldError("displayName") && <span id="create-display-error" className="error">{fieldError("displayName")}</span>}
              <span id="create-display-hint" className="hint">This name belongs to this community. Your other profiles stay separate.</span>
            </label>
            {status.message && <p className="error" role="alert">{status.message}</p>}
            <div className="row spread">
              <Link to="/communities">Back to your communities</Link>
              <Button type="submit">Continue</Button>
            </div>
          </form>
        ) : (
          <form key="customize" className="panel form-stack" aria-busy={pending} onSubmit={create}>
            <label>
              <span>Community logo <span className="hint">(optional)</span></span>
              <Input type="file" accept={logoTypes.join(",")} disabled={pending} aria-invalid={!!logoError} aria-describedby="logo-hint" onChange={(event) => {
                const image = event.target.files?.[0];
                if (image && (!logoTypes.includes(image.type) || image.size > 2 * 1024 * 1024 || image.size === 0)) {
                  setLogoError("Choose a PNG, JPEG, or WebP image up to 2 MB.");
                  return;
                }
                setLogoError("");
                setLogo("");
                setFile(image);
              }} />
              <span className="hint" id="logo-hint">PNG, JPEG, or WebP. Up to 2 MB.</span>
            </label>
            {logoError && <p className="error" role="alert">{logoError}</p>}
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
            <fieldset className="theme-field" disabled={pending}>
              <legend>Community theme</legend>
              <div className="theme-list">
                {communityThemeSchema.options.map((theme) => (
                  <label key={theme} data-theme={theme}>
                    <input type="radio" name="theme" value={theme} checked={data.theme.get() === theme} onChange={() => data.theme.set(theme)} />
                    <span>{themes[theme]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label>Community guidelines
              <Textarea name="guidelines" value={data.guidelines.get()} onChange={(event) => data.guidelines.set(event.target.value)} disabled={pending} required maxLength={1_000} aria-invalid={!!fieldError("guidelines")} aria-describedby={fieldError("guidelines") ? "create-guidelines-error" : "create-guidelines-hint"} />
              {fieldError("guidelines") && <span id="create-guidelines-error" className="error">{fieldError("guidelines")}</span>}
              <span id="create-guidelines-hint" className="hint">New members will read and accept these before joining.</span>
            </label>
            {status.message && <p className="error" role="alert">{status.message}</p>}
            <div className="row spread">
              <Button type="button" variant="secondary" disabled={pending} onClick={() => {
                setStatus({ message: "", fields: {} });
                setStage(1);
              }}>Back</Button>
              <Button type="submit" disabled={pending || !!logoError}>Create community</Button>
            </div>
          </form>
        )}
        <CommunityPreview name={data.name.get()} purpose={data.purpose.get()} theme={data.theme.get()} logo={logo} />
      </div>
    </>
  );
}
