import { OptimizedImage } from '@/ui/OptimizedImage';
import { useSeo } from "@/hooks/use-seo";
import { SITE_NAME, turfPath } from "@/lib/seo";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { MobileShell } from "@/layout/MobileShell";
import { AppHeader } from "@/layout/AppHeader";
import { BottomNav } from "@/layout/BottomNav";
import { LegalLinks } from "@/components/LegalLinks";
import { HeroCarousel } from "@/home/HeroCarousel";
import { CategoryPills } from "@/home/CategoryPills";
import { SectionHeader } from "@/home/SectionHeader";
import TurfCard from "@/turf/TurfCard";
import { CompactTurfCard } from "@/turf/CompactTurfCard";
import { OfferCard } from "@/offers/OfferCard";
import { TurfCardSkeleton, BookingRowSkeleton } from "@/ui/Shimmer";
import { getOffers } from "@/services/offerService";
import { listTurfListings } from "@/lib/api/turfs";
import { listBanners } from "@/lib/api/banners";
import { useAuth } from "@/hooks/use-auth";
import type { Booking, TurfListing } from "@/data/seed";
import { toast } from "sonner";
import { pageEnter, sectionReveal, staggerContainer, fadeSlideUp } from "@/lib/motion";
import { trackEvent } from "@/lib/analytics";
import { readHomeBanners } from "@/lib/home-bootstrap";

const cityCoords: Record<string, { lat: number; lon: number }> = {
  Bangalore: { lat: 12.9716, lon: 77.5946 },
  Mumbai: { lat: 19.076, lon: 72.8777 },
  Hyderabad: { lat: 17.385, lon: 78.4867 },
  Delhi: { lat: 28.6139, lon: 77.209 },
};
const EMPTY_TURFS: TurfListing[] = [];
const SEARCH_PAGE_SIZE = 24;
const BookingRow = lazy(() => import("@/booking/BookingRow").then(module => ({ default: module.BookingRow })));

function closestCity(lat: number, lon: number, cities: string[]) {
  return cities.reduce(
    (best, city) => {
      const coords = cityCoords[city];
      if (!coords) return best;
      const score = Math.hypot(coords.lat - lat, coords.lon - lon);
      return score < best.score ? { city, score } : best;
    },
    { city: cities[0] || "", score: Number.POSITIVE_INFINITY },
  ).city;
}

function CompactTurfCardLike({ item }: { item: TurfListing }) {
  return (
    <Link to={turfPath(item)} className="pressable block w-40 shrink-0 rounded-2xl border border-[hsl(var(--color-border-default))] overflow-hidden bg-panel">
      <OptimizedImage src={item.image} alt={item.name} sizes="160px" maxWidth={480} width={160} height={96} loading="lazy" className="h-24 w-full object-cover" />
      <p className="truncate px-2.5 py-2 text-[11px] font-bold text-foreground">{item.name}</p>
    </Link>
  );
}

function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="col-span-full px-4 py-4 text-sm text-muted2">
      <p role="alert">{message}</p>
      <button type="button" onClick={retry} className="mt-2 text-primary underline">Try again</button>
    </div>
  );
}

const Home = () => {
  const [params] = useSearchParams();
  useSeo({
    title: `Book Sports Turfs & Tournaments Near You — ${SITE_NAME}`,
    description: "Find and book football grounds, cricket pitches, futsal and box-cricket turfs near you with live slot availability, real hourly rates and instant confirmation.",
    path: "/",
    noindex: ["q", "city", "area", "sport", "amenity", "maxPrice", "minRating", "openNow", "nearby"].some(key => params.has(key)),
  });

  const navigate = useNavigate();
  const q = params.get("q") || "";
  const nearby = params.get("nearby") === "1";
  
  const selectedCity = useMemo(() => {
    return params.get("city") || localStorage.getItem("play_turf_selected_city") || "";
  }, [params]);

  const selectedArea = useMemo(() => {
    return params.get("area") || localStorage.getItem("play_turf_selected_area") || "";
  }, [params]);

  const selectedSport = params.get("sport") || "";
  const selectedAmenity = params.get("amenity") || "";
  const maxPrice = params.get("maxPrice") || "";
  const minRating = params.get("minRating") || "";
  const openNow = params.get("openNow") === "1";

  // Sync localStorage with URL search params on mount or param updates
  useEffect(() => {
    const cityInUrl = params.get("city");
    const areaInUrl = params.get("area");
    const cityInStore = localStorage.getItem("play_turf_selected_city");
    const areaInStore = localStorage.getItem("play_turf_selected_area");

    if (!cityInUrl && !areaInUrl && (cityInStore || areaInStore)) {
      const next = new URLSearchParams(params);
      if (cityInStore) next.set("city", cityInStore);
      if (areaInStore) next.set("area", areaInStore);
      navigate(`/?${next.toString()}`, { replace: true });
    }
  }, [params, navigate]);

  const venuesQuery = useQuery({ queryKey: ["home", "venues"], queryFn: ({ signal }) => listTurfListings({}, signal), staleTime: 60_000, retry: false });
  const bannersQuery = useQuery({ queryKey: ["home", "banners"], queryFn: listBanners, initialData: readHomeBanners, staleTime: 60000, retry: false });
  const allTurfs = venuesQuery.data ?? EMPTY_TURFS;
  const { popular, near } = useMemo(() => {
    const sorted = [...allTurfs].sort((a, b) => b.rating - a.rating || a.id.localeCompare(b.id));
    return {
      popular: sorted.filter(turf => turf.is_popular).slice(0, 4),
      near: sorted.filter(turf => turf.is_nearby).slice(0, 10),
    };
  }, [allTurfs]);
  const { user } = useAuth();
  const userId = user?.user_id;
  const [upcomingState, setUpcoming] = useState<{ userId: string; bookings: Booking[] }>();
  const upcoming = upcomingState?.userId === userId ? upcomingState?.bookings ?? [] : [];
  const [locating, setLocating] = useState(false);
  const locatingRef = useRef(false);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const recentlyViewed = useMemo(() => recentIds.flatMap((id) => {
    const turf = allTurfs.find((venue) => venue.id === id);
    return turf ? [turf] : [];
  }), [allTurfs, recentIds]);

  useEffect(() => {
    try {
      const history = JSON.parse(localStorage.getItem("playturf:recently-viewed") || "[]");
      if (Array.isArray(history)) {
        setRecentIds(history.flatMap((entry) => typeof entry?.id === "string" ? [entry.id] : []));
      }
    } catch { /* storage unavailable */ }
  }, []);

  useEffect(() => {
    trackEvent("Landing Page Viewed");
  }, []);

  // ── Memoized filter options ────────────────────────────────────────
  const filterOpts = useMemo(() => ({
    q,
    city: selectedCity,
    area: selectedArea,
    sport: selectedSport,
    amenity: selectedAmenity,
    maxPrice: maxPrice ? Number(maxPrice) : undefined,
    minRating: minRating ? Number(minRating) : undefined,
    openNow,
    userLocation: userLocation || undefined,
  }), [q, selectedCity, selectedArea, selectedSport, selectedAmenity, maxPrice, minRating, openNow, userLocation]);

  const hasActiveFilter = !!(q || selectedCity || selectedArea || selectedSport || selectedAmenity || maxPrice || minRating || openNow);

  // ── Search / filter logic ─────────────────────────────────────────
  const searching = hasActiveFilter || nearby;
  useEffect(() => {
    setUpcoming(undefined);
    if (!userId || searching) return;
    let active = true;
    void import("@/lib/api").then(({ api }) => active ? api.upcomingBookings() : [])
      .then(bookings => { if (active) setUpcoming({ userId, bookings }); })
      .catch(err => { if (active) console.warn("Upcoming bookings fetch failed:", err); });
    return () => { active = false; };
  }, [userId, searching]);

  const offersQuery = useQuery({ queryKey: ["home", "offers"], queryFn: () => getOffers(10), enabled: !searching, retry: false });
  const searchFilters = hasActiveFilter ? filterOpts : { nearby: true, userLocation: userLocation || undefined };
  const sortableInDatabase = !openNow && !userLocation;
  const searchQuery = useInfiniteQuery({
    queryKey: ["home", "search", searchFilters],
    initialPageParam: 0,
    queryFn: async ({ signal, pageParam }) => {
      const results = await listTurfListings(searchFilters, signal, sortableInDatabase ? { offset: pageParam, size: SEARCH_PAGE_SIZE + 1 } : undefined);
      return {
        results: sortableInDatabase ? results.slice(0, SEARCH_PAGE_SIZE) : results,
        next: sortableInDatabase && results.length > SEARCH_PAGE_SIZE ? pageParam + SEARCH_PAGE_SIZE : undefined,
      };
    },
    getNextPageParam: last => last.next,
    enabled: searching,
    staleTime: openNow ? 0 : 60_000,
    retry: false,
  });
  const searchResults = searchQuery.data?.pages.flatMap(page => page.results) ?? EMPTY_TURFS;


  const updateLocation = useCallback((city: string, area = "") => {
    const next = new URLSearchParams(params);
    next.delete("nearby");
    if (city) {
      next.set("city", city);
      localStorage.setItem("play_turf_selected_city", city);
    } else {
      next.delete("city");
      localStorage.removeItem("play_turf_selected_city");
    }
    if (area) {
      next.set("area", area);
      localStorage.setItem("play_turf_selected_area", area);
    } else {
      next.delete("area");
      localStorage.removeItem("play_turf_selected_area");
    }
    navigate(`/?${next.toString()}`);
  }, [params, navigate]);

  const getGPSLocation = useCallback(() => {
    if (locatingRef.current) return;
    if (!navigator.geolocation) {
      toast.error("Geolocation is not supported by your browser.");
      return;
    }
    locatingRef.current = true;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        locatingRef.current = false;
        setUserLocation({ lat: position.coords.latitude, lng: position.coords.longitude });
        setLocating(false);
        toast.success("Location access granted. Sorting by distance.");
      },
      () => {
        locatingRef.current = false;
        setLocating(false);
        toast.error("Location access denied. Please select a location manually.");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 300000 },
    );
  }, []);

  useEffect(() => {
    if (nearby && !userLocation && navigator.geolocation) {
      getGPSLocation();
    }
  }, [nearby, userLocation, getGPSLocation]);

  const setParam = useCallback((key: string, value: string | boolean) => {
    const next = new URLSearchParams(params);
    next.delete("nearby");
    if (value === "" || value === false) next.delete(key);
    else next.set(key, value === true ? "1" : String(value));
    navigate(`/?${next.toString()}`);
  }, [params, navigate]);

  const requestNearMe = useCallback(() => {
    const next = new URLSearchParams(params);
    next.set("nearby", "1");
    next.delete("city");
    next.delete("area");
    localStorage.removeItem("play_turf_selected_city");
    localStorage.removeItem("play_turf_selected_area");
    navigate(`/?${next.toString()}`);
    getGPSLocation();
  }, [params, navigate, getGPSLocation]);

  return (
    <MobileShell>
      <AppHeader withEventBanners />

      <CategoryPills
        turfs={allTurfs}
        city={selectedCity}
        area={selectedArea}
        locating={locating}
        onCity={(city) => updateLocation(city, "")}
        onArea={(area) => updateLocation(selectedCity, area)}
        onNearMe={requestNearMe}
      />

      <AnimatePresence mode="wait">
        {searching ? (
          <motion.div
            key="results"
            variants={pageEnter}
            initial={false}
            animate="visible"
            exit="exit"
          >
            <SectionHeader title={q ? `Results for "${q}"` : selectedArea ? selectedArea : selectedCity ? selectedCity : "Near you"} />
            <motion.div
              className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 px-4"
              variants={staggerContainer(0.06)}
              initial="hidden"
              animate="visible"
            >
              {searchQuery.isPending && <p role="status" className="col-span-full py-8 text-center text-sm text-muted2">Loading turfs…</p>}
              {searchQuery.isError && <LoadError message="Could not load search results from the server." retry={() => void searchQuery.refetch()} />}
              {searchResults.map((t, i) => (<TurfCard key={t.id} turf={t} index={i} userLocation={userLocation} />))}
              {searchQuery.isSuccess && searchResults.length === 0 && (
                <motion.p
                  variants={fadeSlideUp}
                  className="col-span-full text-sm text-muted2 text-center py-8"
                >
                  No turfs found.
                </motion.p>
              )}
            </motion.div>
            {searchQuery.hasNextPage && (
              <button type="button" className="mx-auto my-4 block min-h-11 rounded-full border border-border px-5 text-sm font-semibold text-primary"
                disabled={searchQuery.isFetching} onClick={() => void searchQuery.fetchNextPage()}>
                {searchQuery.isFetchingNextPage ? "Loading…" : "Load more turfs"}
              </button>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="home"
            variants={pageEnter}
            initial={false}
            animate="visible"
            exit="exit"
          >
            {bannersQuery.isError && <LoadError message="Could not load featured banners." retry={() => void bannersQuery.refetch()} />}
            {(bannersQuery.isPending || !!bannersQuery.data?.length) && <HeroCarousel banners={bannersQuery.data ?? []} />}

            {/* ── Popular Turfs ── */}
            {/* ── Recently Viewed ── */}
            {recentlyViewed.length > 0 && (
              <motion.section
                variants={sectionReveal}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, amount: 0.05 }}
              >
                <SectionHeader title="Recently Viewed" to="/turfs" action="Browse" />
                <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 pb-1">
                  {recentlyViewed.map((t) => (
                    <CompactTurfCardLike key={t.id} item={t} />
                  ))}
                </div>
              </motion.section>
            )}

            <motion.section
              variants={sectionReveal}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.05 }}
            >
              <SectionHeader title="Popular Turfs" to="/turfs" action="See all" />
              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 px-4">
                {venuesQuery.isPending && [0, 1, 2, 3].map((k) => <TurfCardSkeleton key={k} />)}
                {venuesQuery.isError && <LoadError message="Could not load turfs from the server." retry={() => void venuesQuery.refetch()} />}
                {venuesQuery.isSuccess && popular.length === 0 && (
                  <p className="col-span-full text-sm text-muted2">No popular turfs are listed right now.</p>
                )}
                {popular.map((t, i) => <TurfCard key={t.id} turf={t} index={i} userLocation={userLocation} />)}
              </div>
            </motion.section>

            {/* ── Top Picks Near You ── */}
            {near.length > 0 && (
              <motion.section
                variants={sectionReveal}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, amount: 0.05 }}
              >
                <SectionHeader title="Top Picks Near You" to="/?nearby=1" action="See all" />
                <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 pb-1">
                  {near.map((t) => (
                    <CompactTurfCard key={t.id} turf={t} userLocation={userLocation} />
                  ))}
                </div>
              </motion.section>
            )}

            {/* ── Offers & Deals ── */}
            <motion.section
              variants={sectionReveal}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.05 }}
            >
              <SectionHeader title="Offers & Deals" to="/offers" action="See all" />
              <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 pb-1">
                {offersQuery.isPending && <p role="status" className="text-sm text-muted2">Loading offers…</p>}
                {offersQuery.isError && <LoadError message="Could not load offers from the server." retry={() => void offersQuery.refetch()} />}
                {offersQuery.isSuccess && offersQuery.data.length === 0 && <p className="text-sm text-muted2">No active offers.</p>}
                {offersQuery.data?.map((o, i) => (
                  <OfferCard key={o.id} offer={o} index={i} />
                ))}
              </div>
            </motion.section>

            {/* ── Upcoming Bookings ── */}
            {upcoming.length > 0 && (
              <motion.section
                variants={sectionReveal}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, amount: 0.05 }}
              >
                <SectionHeader title="Upcoming Bookings" to="/bookings" action="See all" />
                <motion.div
                  variants={staggerContainer(0.08)}
                  initial="hidden"
                  whileInView="visible"
                  viewport={{ once: true }}
                  className="px-4 flex flex-col gap-2"
                >
                  {upcoming.slice(0, 3).map((b) => (
                    <motion.div key={b.id} variants={fadeSlideUp}>
                      <Suspense fallback={<BookingRowSkeleton />}>
                        <BookingRow booking={b} />
                      </Suspense>
                    </motion.div>
                  ))}
                </motion.div>
              </motion.section>
            )}

            <div className="h-6" />
          </motion.div>
        )}
      </AnimatePresence>

      <footer className="border-t border-border px-5 py-6">
        <LegalLinks />
      </footer>
      <BottomNav />
    </MobileShell>
  );
};

export default Home;
