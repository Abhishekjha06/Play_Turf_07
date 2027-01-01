import { Link } from "react-router-dom";
import { CalendarCheck, Tag, Radio, MoreHorizontal, Users } from "lucide-react";
import { motion } from "framer-motion";
import { LocationPill } from "./LocationFilter";
import { TossTime } from "./TossTime";
import { staggerContainer, scaleIn, ease } from "@/lib/motion";
import type { Turf } from "@/data/seed";

const cats = [
  { label: "ScoreRoom", icon: Radio, to: "/score-room" },
  { label: "My Bookings", icon: CalendarCheck, to: "/bookings" },
  { label: "Offers", icon: Tag, to: "/offers" },
  { label: "Open Games", icon: Users, to: "/open-games" },
  { label: "Account", icon: MoreHorizontal, to: "/more" },
];

interface CategoryPillsProps {
  turfs?: Turf[];
  city?: string;
  area?: string;
  locating?: boolean;
  onCity?: (city: string) => void;
  onArea?: (area: string) => void;
  onNearMe?: () => void;
}

export function CategoryPills({
  turfs = [],
  city = "",
  area = "",
  locating = false,
  onCity = () => { },
  onArea = () => { },
  onNearMe = () => { },
}: CategoryPillsProps) {
  // Token-driven pill surfaces — identical structure in every theme.
  const pillStyle = {
    background: "hsl(var(--card))",
    border: "1px solid hsl(var(--border))",
    boxShadow: "var(--shadow-card)",
  };

  const labelStyle = {
    color: "hsl(var(--foreground-soft))",
  };

  const iconColor = "hsl(var(--primary))";

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  return (
    <section className="mt-5" aria-label="Quick actions" data-testid="category-pills">
      <motion.div
        className="flex gap-3 overflow-x-auto no-scrollbar px-4 md:justify-between"
        variants={prefersReducedMotion ? {} : staggerContainer(0.07, 0.15)}
        initial="hidden"
        animate="visible"
      >
        {/* ── Location Filter Pill ── */}
        <motion.div variants={prefersReducedMotion ? {} : scaleIn}>
          <LocationPill
            turfs={turfs}
            city={city}
            area={area}
            locating={locating}
            onCity={onCity}
            onArea={onArea}
            onNearMe={onNearMe}
          />
        </motion.div>

        <TossTime reducedMotion={prefersReducedMotion} />

        {/* ── Other shortcuts ── */}
        {cats.map((c) => (
          <motion.div
            key={c.label}
            variants={prefersReducedMotion ? {} : scaleIn}
          >
            <Link
              to={c.to}
              aria-label={c.label}
              className="shrink-0 flex flex-col items-center"
              style={{ width: "72px", minWidth: "64px" }}
            >
              <motion.div
                whileTap={prefersReducedMotion ? {} : { scale: 0.88 }}
                whileHover={prefersReducedMotion ? {} : { y: -3 }}
                transition={ease.springBounce}
                className="h-14 w-14 rounded-full grid place-items-center"
                style={pillStyle}
              >
                <c.icon className="h-6 w-6" style={{ color: iconColor }} />
              </motion.div>
              <span className="mt-1 text-center leading-tight text-xs" style={labelStyle}>{c.label}</span>
            </Link>
          </motion.div>
        ))}
      </motion.div>

    </section>
  );
}
