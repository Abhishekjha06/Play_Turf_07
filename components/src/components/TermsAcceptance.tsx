import { useId } from "react";

export function TermsAcceptance({ checked, onChange, booking = false }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  booking?: boolean;
}) {
  const id = useId();
  const linkClass = "text-foreground underline underline-offset-2";

  return (
    <div className="text-sm text-foreground">
      <div className="flex items-start gap-3">
        <input id={id} type="checkbox" checked={checked} required onChange={event => onChange(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-primary" />
        <label htmlFor={id} className="cursor-pointer">
          {booking ? "I agree to the Terms of Service for this booking." : "I agree to the PlayTurf Terms of Service."}
        </label>
      </div>
      <div className="ml-8 mt-1 flex flex-wrap gap-x-3 gap-y-1">
        <a className={linkClass} href="/terms" target="_blank" rel="noreferrer">Terms of Service</a>
        <a className={linkClass} href="/privacy-policy" target="_blank" rel="noreferrer">Privacy Policy</a>
        {booking && <>
          <a className={linkClass} href="/cancellation-policy" target="_blank" rel="noreferrer">Cancellation Policy</a>
          <a className={linkClass} href="/refund-policy" target="_blank" rel="noreferrer">Refund Policy</a>
        </>}
      </div>
    </div>
  );
}
