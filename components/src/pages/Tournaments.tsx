import { useSeo } from "@/hooks/use-seo";
import { SITE_NAME } from "@/lib/seo";
import { useQuery } from "@tanstack/react-query";
import { MobileShell } from "@/layout/MobileShell";
import { AppHeader } from "@/layout/AppHeader";
import { BottomNav } from "@/layout/BottomNav";
import { api } from "@/lib/api";
import { TournamentHeroCarousel } from "@/home/TournamentHeroCarousel";
import { Button } from "@/ui/button";

const Tournaments = () => {
  useSeo({
    title: `Tournaments — Compete & Win | ${SITE_NAME}`,
    description: "Browse upcoming sports tournaments: futsal, box cricket and more. Squad details, entry fees and prize pools.",
    path: "/tournaments",
  });

  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => api.listTournaments(),
  });

  return (
    <MobileShell>
      <AppHeader />
      <h1 className="px-4 mt-4 font-display font-extrabold text-2xl">Tournaments</h1>
      <p className="px-4 text-muted2 text-sm">Compete. Win. Repeat.</p>

      {data?.length ? (
        <TournamentHeroCarousel
          tournaments={data}
          loop
          autoPlay
          autoPlayInterval={5000}
          showArrows
          showDots
        />
      ) : (
        <div className="px-4 py-8 text-muted-foreground">
          {isPending ? <p role="status">Loading tournaments…</p> : isError ? (
            <>
              <p role="alert">Couldn’t load tournaments.</p>
              <Button className="mt-3" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
                Try again
              </Button>
            </>
          ) : <p>No tournaments available.</p>}
        </div>
      )}

      <BottomNav />
    </MobileShell>
  );
};

export default Tournaments;
