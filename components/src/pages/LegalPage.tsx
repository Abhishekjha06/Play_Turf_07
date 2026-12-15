import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { useSeo } from "@/hooks/use-seo";
import { MobileShell } from "@/layout/MobileShell";
import { legalDate, legalEffectiveDate, legalLastUpdated, legalPageLinks, legalPages } from "@/lib/legal-content.shared.mjs";
import { FeedbackModal } from "@/ui/FeedbackModal";
import "./legal-page.css";

type LegalSection = { id: string; h2: string; body: string[] };

function Contents({ sections, onSelect }: { sections: LegalSection[]; onSelect?: () => void }) {
  return (
    <nav aria-label="On this page">
      <ul className="space-y-1 text-sm">
        {sections.map(section => (
          <li key={section.id}>
            <a onClick={onSelect} href={`#${section.id}`} className="block rounded-md px-2 py-1.5 text-foreground hover:bg-muted focus-visible:outline focus-visible:outline-primary">
              {section.h2}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default function LegalPage({ path }: { path: string }) {
  const page = legalPages[path];
  const { hash } = useLocation();
  const [contentsOpen, setContentsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const hasSupport = path === "/contact" || path === "/grievance-redressal";
  useSeo({ title: `${page.title} | PlayTurf`, description: page.description, path });

  useEffect(() => {
    const target = hash && document.getElementById(hash.slice(1));
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [hash, path]);

  return (
    <div className="legal-page bg-background text-foreground">
      <MobileShell>
        <div className="mx-auto w-full max-w-6xl px-5 py-7 sm:px-8 sm:py-10 lg:px-12">
          <header className="border-b border-border pb-7 sm:pb-9">
            <Link to="/" className="legal-screen-only mb-7 inline-flex items-center gap-2 text-sm font-semibold text-foreground underline-offset-4 hover:underline">
              <img src="/playturf-logo.webp" alt="" width="32" height="32" /> PlayTurf home
            </Link>
            <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl">{page.title}</h1>
            <p className="mt-3 max-w-2xl leading-relaxed text-foreground">{page.description}</p>
            <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-foreground">
              <div className="flex flex-wrap gap-x-2"><dt className="font-medium text-foreground">Effective date</dt><dd>{legalEffectiveDate ? legalDate(legalEffectiveDate) : "On publication of this version"}</dd></div>
              <div className="flex flex-wrap gap-x-2"><dt className="font-medium text-foreground">Last updated</dt><dd><time dateTime={legalLastUpdated}>{legalDate(legalLastUpdated)}</time></dd></div>
            </dl>
            {page.headerLinks && (
              <nav aria-label="PlayTurf policies and support" className="mt-5">
                <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                  {page.headerLinks.map(([label, href]) => (
                    <li key={href}><Link className="text-foreground underline underline-offset-4" to={href}>{label}</Link></li>
                  ))}
                </ul>
              </nav>
            )}
          </header>

          <details open={contentsOpen} onToggle={event => setContentsOpen(event.currentTarget.open)} className="legal-screen-only mt-5 rounded-xl border border-border bg-panel p-4 lg:hidden">
            <summary className="cursor-pointer list-none rounded-md font-semibold focus-visible:outline focus-visible:outline-primary">
              <span className="flex items-center justify-between">On this page <ChevronDown size={18} aria-hidden="true" /></span>
            </summary>
            <div className="mt-2"><Contents sections={page.sections} onSelect={() => setContentsOpen(false)} /></div>
          </details>

          <div className="grid gap-8 pt-6 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] lg:gap-12 lg:pt-9">
            <aside className="legal-screen-only hidden lg:block">
              <div className="sticky top-8 max-h-[calc(100dvh-4rem)] overflow-y-auto rounded-xl border border-border bg-panel p-3">
                <p className="px-2 pb-2 font-semibold">On this page</p>
                <Contents sections={page.sections} />
              </div>
            </aside>
            <article className="min-w-0 max-w-[72ch] space-y-8">
              {page.sections.map((section: LegalSection) => (
                <section id={section.id} key={section.id} className="scroll-mt-6">
                  <h2 className="font-display text-xl font-bold leading-snug">
                    <a className="rounded-sm decoration-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-primary" href={`#${section.id}`}>{section.h2}</a>
                  </h2>
                  {section.body.map((paragraph, index) => (
                    <p key={index} className="mt-2 leading-relaxed text-foreground">{paragraph}</p>
                  ))}
                </section>
              ))}
              {hasSupport && (
                <section id="support-form" className="legal-screen-only scroll-mt-6 rounded-xl border border-border bg-panel p-4">
                  <h2 className="font-display text-xl font-bold">{path === "/contact" ? "Support form" : "Consumer and privacy complaints"}</h2>
                  <button type="button" onClick={() => setSupportOpen(true)} className="mt-3 rounded-full bg-foreground px-4 py-2 text-sm font-semibold text-background">
                    {path === "/contact" ? "Open support form" : "Open complaint form"}
                  </button>
                  {supportOpen && <FeedbackModal isOpen onClose={() => setSupportOpen(false)} purpose={path === "/contact" ? "support" : "grievance"} />}
                </section>
              )}
              <nav aria-label="Related policies and support" className="border-t border-border pt-5">
                <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                  {legalPageLinks(path).map(([label, href]) => (
                    <li key={href}>{href.startsWith("/")
                      ? <Link className="text-foreground underline underline-offset-4" to={href}>{label}</Link>
                      : <a className="text-foreground underline underline-offset-4" href={href}>{label}</a>}</li>
                  ))}
                </ul>
              </nav>
            </article>
          </div>
        </div>
      </MobileShell>
    </div>
  );
}
