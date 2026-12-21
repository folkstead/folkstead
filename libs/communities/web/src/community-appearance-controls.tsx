import { communityThemeSchema, expectedCommunityLogoVersionHeader } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { InlineError } from "@folkstead/ui/controls";
import { apiAction, communityPath } from "#platform/web";
import { useId } from "react";

export const themeNames = {
  grove: "Grove",
  clay: "Clay",
  ink: "Ink",
  tide: "Tide",
  plum: "Plum",
  berry: "Berry",
  ochre: "Ochre",
  amber: "Amber",
  olive: "Olive",
  slate: "Slate",
} satisfies Record<Community["theme"], string>;
export const logoTypes = ["image/png", "image/jpeg", "image/webp"];
export const logoHint = "PNG, JPEG, or WebP. Up to 2 MB.";
export const invalidLogo = "Choose a PNG, JPEG, or WebP image up to 2 MB.";

export function validLogo(image: File) {
  return logoTypes.includes(image.type) && image.size > 0 && image.size <= 2 * 1024 * 1024;
}

export function uploadCommunityLogo(id: string, file: File, expectedVersion?: string) {
  const headers = new Headers({ "Content-Type": file.type });
  if (expectedVersion !== undefined) headers.set(expectedCommunityLogoVersionHeader, expectedVersion);
  return apiAction(communityPath(id) + "/logo", {
    method: "PUT",
    headers,
    body: file,
  });
}

export function ThemePicker({ value, disabled, onChange, error }: {
  value: Community["theme"];
  disabled: boolean;
  onChange: (theme: Community["theme"]) => void;
  error?: string | undefined;
}) {
  const errorId = useId();
  return <fieldset className="theme-field" disabled={disabled}>
    <legend>Community theme</legend>
    <div className="theme-list">
      {communityThemeSchema.options.map((theme) => (
        <label key={theme} data-theme={theme}>
          <input type="radio" name="theme" value={theme} checked={value === theme} onChange={() => onChange(theme)}
            aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} />
          <span className="theme-option">
            <span className="theme-swatch" aria-hidden="true">
              <span data-mode="light" data-theme={theme} />
              <span data-mode="dark" data-theme={theme} />
            </span>
            {themeNames[theme]}
          </span>
        </label>
      ))}
    </div>
    {error && <div id={errorId}><InlineError>{error}</InlineError></div>}
  </fieldset>;
}
