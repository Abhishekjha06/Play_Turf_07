import { Link } from "react-router-dom";

export function LegalLinks() {
  return (
    <nav aria-label="PlayTurf policies and support" className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
      <Link className="underline underline-offset-4 hover:text-foreground" to="/terms">Terms of Service</Link>
      <Link className="underline underline-offset-4 hover:text-foreground" to="/privacy-policy">Privacy Policy</Link>
      <Link className="underline underline-offset-4 hover:text-foreground" to="/contact">Contact</Link>
      <Link className="underline underline-offset-4 hover:text-foreground" to="/grievance-redressal">Grievance Redressal</Link>
    </nav>
  );
}
