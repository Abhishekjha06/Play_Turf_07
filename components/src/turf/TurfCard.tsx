import { MotionImage } from '@/ui/OptimizedImage';
import { motion } from "framer-motion";
import { Heart, Star, Clock, MapPin } from "lucide-react";
import { Link } from "react-router-dom";
import type { TurfListing } from "@/data/seed";
import { turfPath } from "@/lib/seo";
import React, { useEffect, useState, useRef } from "react";
import { distanceKm, listFavoritesForUser, listReviewStats, toggleFavorite } from "@/lib/api/turfs";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardTitle, CardDescription, CardFooter } from "@/ui/card";
import { toast } from "sonner";
import { cardLift, cardLiftDark, ease } from "@/lib/motion";

export const TurfCard = React.memo(function TurfCard({
  turf,
  index = 0,
  userLocation,
}: {
  turf: TurfListing;
  index?: number;
  userLocation?: { lat: number; lng: number } | null;
}) {
  const { user } = useAuth();
  const userId = user?.user_id;
  const [favorite, setFavorite] = useState<{ userId: string; active: boolean }>();
  const favoriteRequest = useRef(0);
  const fav = favorite?.userId === userId && !!favorite?.active;
  const km = userLocation ? distanceKm(userLocation, turf) : null;
  // Round-3 item 8: the static turfs.rating (admin-set, default 4.5) must not
  // masquerade as a review aggregate. Show the chip ONLY with a genuine
  // review count, displaying the real average.
  const [reviewStat, setReviewStat] = useState<{ avg: number; count: number } | null>(null);
  useEffect(() => {
    let alive = true;
    listReviewStats().then((stats) => {
      if (alive) setReviewStat(stats.get(turf.id) || null);
    }).catch(() => {});
    return () => { alive = false; };
  }, [turf.id]);

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    setFavorite(undefined);
    if (!userId) return;
    const request = ++favoriteRequest.current;
    void listFavoritesForUser(userId).then(favorites => {
      if (request === favoriteRequest.current) setFavorite({ userId, active: favorites.includes(turf.id) });
    }).catch(() => {});
    return () => { favoriteRequest.current++; };
  }, [turf.id, userId]);

  const toggleFav = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!userId) {
      toast.error("Sign in to save favorites.");
      return;
    }
    const request = ++favoriteRequest.current;
    try {
      const next = await toggleFavorite(turf.id, async () => ({ user_id: userId }), userId);
      if (request !== favoriteRequest.current) return;
      const active = next.includes(turf.id);
      setFavorite({ userId, active });
      toast.success(active ? "Added to favorites" : "Removed from favorites");
    } catch {
      if (request === favoriteRequest.current) toast.error("Could not update favorites. Please try again.");
    }
  };

  const enterVariants = {
    hidden: { opacity: 0, y: 18 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.38,
        delay: Math.min(index, 6) * 0.07,
        ease: [0.16, 1, 0.3, 1] as [number, number, number, number],
      },
    },
  };

  return (
      <motion.div
        variants={prefersReducedMotion ? {} : enterVariants}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, amount: 0.15 }}
        whileHover={prefersReducedMotion ? {} : "hover"}
        whileTap={prefersReducedMotion ? {} : "tap"}
        animate="rest"
        {...(!prefersReducedMotion && { variants: { ...enterVariants, ...cardLift } })}
        data-testid={`turf-card-${turf.id}`}
        className="flex h-full"
        style={{ willChange: "transform" }}
      >
        <div
          className="relative flex flex-col w-full overflow-hidden"
          style={{
            background: "hsl(var(--color-surface-elevated))",
            borderRadius: "var(--radius-2xl)",
            border: "1px solid hsl(var(--color-border-default))",
            boxShadow: "var(--shadow-card)",
          }}
        >
          {/* Stretched link — whole card opens the detail page; fav + Book Now sit above it */}
          <Link
            to={turfPath(turf)}
            aria-label={`View ${turf.name} details`}
            data-testid={`card-link-${turf.id}`}
            className="absolute inset-0 z-10"
          />
          {/* Image with zoom on card hover */}
          <div className="relative overflow-hidden flex-shrink-0" style={{ height: "140px" }}>
            <MotionImage
              src={turf.image}
              alt={turf.name}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
              whileHover={prefersReducedMotion ? {} : { scale: 1.06 }}
              transition={{ duration: 0.55, ease: [0.25, 1, 0.5, 1] }}
            />
            <div className="absolute inset-x-0 top-0 h-12" style={{ background: "linear-gradient(to bottom, hsl(var(--overlay-medium)), transparent)" }} />

            <motion.button
              whileTap={{ scale: 0.85 }}
              onClick={toggleFav}
              aria-label={`${fav ? "Remove" : "Add"} ${turf.name} ${fav ? "from" : "to"} favorites`}
              aria-pressed={fav}
              className="absolute top-2.5 right-2.5 z-20 h-11 w-11 grid place-items-center rounded-full"
              style={{ background: "hsl(var(--color-surface-elevated) / 0.92)", border: "1px solid hsl(var(--color-border-default))" }}
              data-testid={`fav-${turf.id}`}
            >
              <motion.div
                animate={fav ? { scale: [1, 1.35, 1] } : { scale: 1 }}
                transition={{ duration: 0.3 }}
              >
                <Heart
                  className="h-4 w-4"
                  style={{ color: fav ? "hsl(var(--color-danger))" : "hsl(var(--color-text-tertiary))", fill: fav ? "hsl(var(--color-danger))" : "none" }}
                />
              </motion.div>
            </motion.button>

            {reviewStat && reviewStat.count > 0 && (
            <div
              className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full"
              style={{ background: "hsl(var(--color-surface-elevated) / 0.92)", border: "1px solid hsl(var(--color-border-default))" }}
            >
              <Star className="h-3 w-3" style={{ color: "hsl(var(--color-warning))", fill: "hsl(var(--color-warning))" }} />
              <span className="text-xs font-semibold" style={{ color: "hsl(var(--color-text-primary))" }}>
                {reviewStat.avg}
              </span>
            </div>
            )}

            {km !== null && Number.isFinite(km) && (
              <div
                className="absolute bottom-2.5 right-2.5 rounded-full px-2 py-0.5"
                style={{ background: "hsl(var(--color-surface-elevated) / 0.92)", border: "1px solid hsl(var(--color-border-default))" }}
              >
                <span className="text-xs font-semibold" style={{ color: "hsl(var(--color-text-secondary))" }}>
                  {km.toFixed(1)} km
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col flex-1 p-3 gap-1.5">
            <h3 className="line-clamp-1 font-semibold text-base" style={{ color: "hsl(var(--color-text-primary))" }}>
              {turf.name}
            </h3>
            <div className="flex items-center gap-1">
              <MapPin className="h-3 w-3 flex-shrink-0" style={{ color: "hsl(var(--color-primary))" }} />
              <p className="line-clamp-1 text-xs" style={{ color: "hsl(var(--color-text-secondary))" }}>
                {turf.address}
              </p>
            </div>
            {turf.land_mark?.trim() && (
            <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
              <span className="relative flex h-4 w-4 flex-shrink-0 items-center justify-center">
                <span className="absolute inset-0 rounded-full bg-primary/20 landmark-pulse" />
                <span className="relative text-xs landmark-bounce">
                  📍
                </span>
              </span>

              <p
                className="truncate text-xs font-semibold"
                style={{ color: "hsl(var(--color-primary))" }}
                title={`Near ${turf.land_mark?.trim()}`}
              >
                Near {turf.land_mark?.trim()}
              </p>
            </div>
          )}
            <div className="flex items-center gap-1">
              <Clock className="h-3 w-3 flex-shrink-0" style={{ color: "hsl(var(--color-text-tertiary))" }} />
              <span className="line-clamp-1 text-xs" style={{ color: "hsl(var(--color-text-tertiary))" }}>
                {turf.timing}
              </span>
            </div>
            <div className="flex items-center justify-between mt-auto pt-1">
              <p>
                <span className="font-bold text-base" style={{ color: "hsl(var(--color-primary))" }}>
                  ₹{turf.price_per_hour}
                </span>
                <span className="text-xs" style={{ color: "hsl(var(--color-text-tertiary))" }}>/hr</span>
              </p>
            </div>
          </div>

          <div className="px-3 pb-3 pt-0">
            <RippleButton
              to={`${turfPath(turf)}?book=true`}
              testid={`book-${turf.id}`}
              style={{
                background: "hsl(var(--color-primary))",
                color: "hsl(var(--color-text-inverse))",
                boxShadow: "var(--shadow-primary)",
              }}
            >
              Book Now
            </RippleButton>
          </div>
        </div>
      </motion.div>
  );
});

/** Ripple button — shows expanding circle on tap */
function RippleButton({
  to,
  children,
  testid,
  style,
}: {
  to: string;
  children: React.ReactNode;
  testid: string;
  style?: React.CSSProperties;
}) {
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);
  const ref = useRef<HTMLAnchorElement>(null);

  const handleTap = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const id = Date.now();
    setRipples((r) => [...r, { id, x, y }]);
    setTimeout(() => setRipples((r) => r.filter((rr) => rr.id !== id)), 600);
  };

  return (
    <Link
      ref={ref}
      to={to}
      onClick={handleTap}
      className="relative z-20 w-full block text-center font-semibold rounded-full py-2 text-xs overflow-hidden"
      style={style}
      data-testid={testid}
    >
      {ripples.map(({ id, x, y }) => (
        <span
          key={id}
          className="absolute rounded-full pointer-events-none animate-ripple" style={{ background: "hsl(var(--color-text-inverse) / 0.30)",
            width: 32,
            height: 32,
            left: x - 16,
            top: y - 16,
            transformOrigin: "center",
          }}
        />
      ))}
      {children}
    </Link>
  );
}

export default TurfCard;
