import { lazy, Suspense, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { ease, scaleIn } from "@/lib/motion";
import { Button } from "@/ui/button";

const TossModal = lazy(() => import("./TossModal").then((module) => ({ default: module.TossModal })));

export function TossTime({ compact = false, reducedMotion = false, matchup }: {
  compact?: boolean;
  reducedMotion?: boolean;
  matchup?: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      {compact ? (
        <Button type="button" variant="outline" size="sm" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <span aria-hidden className="rounded-full border border-primary/50 bg-primary/10 px-1.5 py-1 text-[10px] font-black leading-none text-primary">TOSS</span>
          Toss Time
        </Button>
      ) : (
        <motion.button
          type="button"
          variants={reducedMotion ? {} : scaleIn}
          whileTap={reducedMotion ? {} : { scale: 0.88 }}
          whileHover={reducedMotion ? {} : { y: -3 }}
          transition={ease.springBounce}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className="shrink-0 flex flex-col items-center bg-transparent border-none outline-none cursor-pointer"
          style={{ width: "72px", minWidth: "64px" }}
        >
          <div aria-hidden className="grid h-14 w-14 place-items-center rounded-full border border-border bg-card shadow-card">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-primary/50 bg-primary/[.08]">
              <span className="text-[10px] font-black leading-none tracking-tighter text-primary">TOSS</span>
            </div>
          </div>
          <span className="mt-1 text-center text-xs leading-tight text-[hsl(var(--foreground-soft))]">Toss Time</span>
        </motion.button>
      )}
      <Suspense fallback={null}>
        {open && <TossModal open onClose={() => setOpen(false)} matchup={matchup} />}
      </Suspense>
    </>
  );
}
