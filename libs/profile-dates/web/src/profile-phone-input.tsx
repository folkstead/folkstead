import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from "libphonenumber-js/min";
import type { CountryCode } from "libphonenumber-js/min";
import { Field } from "@folkstead/ui/controls";

const regionNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], { type: "region" }) : undefined;
const collator = new Intl.Collator("en");

const phoneCountries = getCountries().map((code) => ({
  code, label: `${regionNames?.of(code) ?? code} (+${getCountryCallingCode(code)})`,
})).sort((a, b) => collator.compare(a.label, b.label));

/** The country a number is typed in until the member picks one: the browser's region, else the United States. */
export function defaultPhoneCountry(): CountryCode {
  try {
    const region = new Intl.Locale(navigator.language).region;
    return getCountries().find((code) => code === region) ?? "US";
  } catch {
    return "US";
  }
}

/** What the form shows for a stored E.164 number: its own country and national digits, or the default country when empty. */
export function phoneInputFor(e164: string | null): { country: CountryCode; text: string } {
  if (!e164) return { country: defaultPhoneCountry(), text: "" };
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed) return { country: defaultPhoneCountry(), text: e164 };
  return parsed.country
    ? { country: parsed.country, text: parsed.formatNational() }
    : { country: defaultPhoneCountry(), text: parsed.formatInternational() };
}

export function PhoneInput({ name, helpText, error, disabled, country, text, onChange }: {
  name: string; helpText: string; error: string | undefined; disabled: boolean; country: CountryCode; text: string;
  onChange: (country: CountryCode, text: string) => void;
}) {
  return <div className="grid gap-4 sm:grid-cols-2">
    <Field as="select" label={name + " country"} controlProps={{
      value: country, disabled, autoComplete: "country",
      onChange: (event) => {
        const next = phoneCountries.find(({ code }) => code === event.target.value);
        if (next) onChange(next.code, text);
      },
      children: phoneCountries.map(({ code, label }) => <option key={code} value={code}>{label}</option>),
    }} />
    <Field label={name} hint={helpText} error={error} controlProps={{
      type: "tel", autoComplete: "tel", value: text, disabled, onChange: (event) => onChange(country, event.target.value),
    }} />
  </div>;
}
