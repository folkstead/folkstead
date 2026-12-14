export function MeetupScope({ action, following, onChange, disabled }: {
  action: "edit" | "cancel";
  following: boolean;
  onChange: (following: boolean) => void;
  disabled: boolean;
}) {
  return <fieldset className="meetup-fieldset stack-tight" disabled={disabled}>
    <legend>{action === "edit" ? "Which meetups do you want to edit?" : "Which meetups do you want to cancel?"}</legend>
    {[false, true].map((future) => <label key={String(future)} className="meetup-welcome-choice">
      <input type="radio" name={action + "-scope"} checked={following === future} onChange={() => onChange(future)} />
      {future ? "This and following meetups" : "Only this meetup"}
    </label>)}
  </fieldset>;
}
