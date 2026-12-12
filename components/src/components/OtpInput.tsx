import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";

export function OtpInput({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const enter = (index: number, text: string) => {
    const digits = text.replace(/\D/g, "").slice(0, 6);
    const next = [...value];
    const start = digits.length === 6 ? 0 : index;
    if (!digits) next[index] = "";
    [...digits].slice(0, 6 - start).forEach((digit, offset) => { next[start + offset] = digit; });
    onChange(next);
    if (digits) inputs.current[Math.min(start + digits.length, 5)]?.focus();
  };
  const paste = (event: ClipboardEvent<HTMLInputElement>, index: number) => {
    event.preventDefault();
    enter(index, event.clipboardData.getData("text"));
  };
  const move = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.key === "Backspace" && !value[index] && index > 0) {
      event.preventDefault();
      enter(index - 1, "");
      inputs.current[index - 1]?.focus();
    }
    if (event.key === "ArrowLeft") inputs.current[index - 1]?.focus();
    if (event.key === "ArrowRight") inputs.current[index + 1]?.focus();
  };
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Six-digit code</legend>
      <div className="grid grid-cols-6 gap-2">
        {value.map((digit, index) => (
          <input
            key={index}
            ref={element => { inputs.current[index] = element; }}
            value={digit}
            data-sentry-mask
            className="ph-no-capture h-12 min-w-0 rounded-lg border border-input bg-background text-center text-xl font-semibold text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            aria-label={`Digit ${index + 1} of 6`}
            inputMode="numeric"
            autoComplete={index === 0 ? "one-time-code" : "off"}
            onFocus={event => event.currentTarget.select()}
            onChange={event => enter(index, event.target.value)}
            onPaste={event => paste(event, index)}
            onKeyDown={event => move(event, index)}
          />
        ))}
      </div>
    </fieldset>
  );
}
