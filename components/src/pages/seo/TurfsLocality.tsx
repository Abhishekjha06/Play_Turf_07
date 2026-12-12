import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "@/lib/api";
import { useSeo } from "@/hooks/use-seo";
import type { Turf } from "@/data/seed";
import {
  Breadcrumbs, EmptySeoState, QuickFacts, SeoPageShell, VenueGrid,
  groupByCity, uniqueSports, priceRange,
} from "./shared";
import { SITE_NAME, breadcrumbJsonLd, slugify } from "@/lib/seo";
import { useLandingOverride } from "@/lib/seo-engine/useLandingOverride";
import { ANDHERI_CRICKET_PATH, andheriCricketLanding } from "@/lib/seo-engine/locality.shared.mjs";

/**
 * /turfs/:city/:locality/ — venues in a locality of a real city.
 * Locality matching uses the venue's own address/landmark text (ilike),
 * and the page is noindexed unless at least one venue matches.
 */
export function TurfsLocality() {
  const { city: cityParam = "", locality: localityParam = "" } = useParams();
  const [turfs, setTurfs] = useState<Turf[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .listTurfs()
      .then(setTurfs)
      .catch(() => setFailed(true));
  }, []);

  const cityMap = turfs ? groupByCity(turfs) : new Map<string, Turf[]>();
  const realCity = Array.from(cityMap.keys()).find(
    (c) => slugify(c) === slugify(cityParam)
  );
  const cityTurfs = realCity ? cityMap.get(realCity)! : [];
  const path = `/turfs/${slugify(realCity || cityParam)}/${slugify(localityParam)}`;
  const pilot = path === ANDHERI_CRICKET_PATH ? andheriCricketLanding(cityTurfs) : null;

  // Locality: match against the venue's own address / landmark words.
  const needle = localityParam.replace(/-/g, " ").toLowerCase();
  const localityTurfs: Turf[] = pilot?.venues ?? cityTurfs.filter((t) => {
    const haystack = `${t.land_mark || ""} ${t.address || ""}`.toLowerCase();
    return needle.length >= 3 && haystack.includes(needle);
  });

  const known = turfs !== null && !failed;
  const exists = localityTurfs.length > 0;
  const override = useLandingOverride(
    "location",
    known ? slugify(realCity || cityParam) + "/" + slugify(localityParam) : null
  );
  const sports = localityTurfs.length ? uniqueSports(localityTurfs) : [];
  const range = localityTurfs.length ? priceRange(localityTurfs) : {};
  const localityName = needle
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  const heading = pilot?.h1 || `Sports Turfs in ${localityName}, ${realCity}`;

  useSeo(
    !known
      ? null
      : exists
        ? {
            title: override?.title || pilot?.title || `${heading} | ${SITE_NAME}`,
            description: override?.description || pilot?.description || `${localityTurfs.length} sports ${localityTurfs.length === 1 ? "turf" : "turfs"} in ${localityName}, ${realCity}. Hourly rates from ₹${range.priceMin ?? "—"}, ${sports.slice(0, 3).join(", ")} — check live availability and book.`,
            noindex: override?.forceNoindex || (pilot !== null && localityTurfs.length < 2),
            path,
            jsonLd: [
              breadcrumbJsonLd([
                { name: "Home", path: "/" },
                { name: "Turfs", path: "/turfs" },
                { name: realCity!, path: `/turfs/${slugify(realCity!)}` },
                { name: localityName, path },
              ]),
            ],
          }
        : {
            title: `Turfs in ${localityName} | ${SITE_NAME}`,
            description: "No venues listed in this locality yet.",
            path,
            noindex: true,
          }
  );

  if (!known) {
    return (
      <SeoPageShell>
        <Breadcrumbs crumbs={[{ name: "Home", path: "/" }, { name: "Turfs", path: "/turfs" }]} />
        <p className="px-4 py-10 text-sm text-soft">Loading venues…</p>
      </SeoPageShell>
    );
  }

  if (!exists) {
    return (
      <SeoPageShell>
        <Breadcrumbs crumbs={[{ name: "Home", path: "/" }, { name: "Turfs", path: "/turfs" }]} />
        <EmptySeoState
          message={`No venues are listed in ${localityName}${realCity ? `, ${realCity}` : ""} yet.`}
          backTo={realCity ? `/turfs/${slugify(realCity)}` : "/turfs"}
          backLabel={realCity ? `All ${realCity} turfs` : "Browse all turfs"}
        />
      </SeoPageShell>
    );
  }

  return (
    <SeoPageShell>
      <Breadcrumbs
        crumbs={[
          { name: "Home", path: "/" },
          { name: "Turfs", path: "/turfs" },
          { name: realCity!, path: `/turfs/${slugify(realCity!)}` },
          { name: localityName, path },
        ]}
      />
      <h1 className="px-4 mt-3 font-display font-extrabold text-2xl text-foreground">
        {heading}
      </h1>
      <p className="px-4 mt-2 text-sm text-soft max-w-xl">
        {pilot?.description || `${localityTurfs.length} ${localityTurfs.length === 1 ? "venue" : "venues"} in ${localityName}. Compare hourly rates and amenities, then open a venue to check slots.`}
      </p>

      <QuickFacts count={localityTurfs.length} sports={sports} {...range} />

      <h2 className="px-4 mt-7 font-display font-bold text-base text-foreground">
        Venues in {localityName}
      </h2>
      <VenueGrid turfs={localityTurfs} landingPath={path} showVenueDetails={Boolean(pilot)} />

      <p className="px-4 mt-8 text-xs text-soft">
        <Link to={`/turfs/${slugify(realCity!)}`} className="text-primary underline underline-offset-2">
          See all turfs in {realCity}
        </Link>
      </p>
    </SeoPageShell>
  );
}
