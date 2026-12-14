import { Suspense } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";

import { Toaster as Sonner } from "@/ui/sonner";
import { TooltipProvider } from "@/ui/tooltip";
import { GlobalErrorBoundary } from "@/components/GlobalErrorBoundary";
import { RealtimeNotificationsProvider } from "@/components/RealtimeNotificationsProvider";
import { GA4RouteTracker } from "@/components/GA4RouteTracker";
import { LuxuryThemeProvider, useLuxuryTheme } from "@/luxury/LuxuryThemeProvider";
import { MultiRoleLoginModal } from "@/components/MultiRoleLoginModal";

import { AppRoutes } from "./AppRoutes";
import { queryClient } from "./queryClient";

function LoadingFallback() {
  return (
    <div className="min-h-dvh w-full flex flex-col items-center justify-center gap-3" style={{ background: "var(--bg-primary, #000)" }}>
      <div
        className="h-10 w-10 rounded-full border-2 border-t-transparent animate-spin"
        style={{ borderColor: "rgba(20,184,176,0.3)", borderTopColor: "transparent" }}
        aria-label="Loading"
      />
      <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.4)" }}>
        Loadingâ€¦
      </span>
    </div>
  );
}

/* Toasts follow the active theme (needs the provider context). */
function ThemedToaster() {
  const { isDark } = useLuxuryTheme();
  return <Sonner position="top-center" theme={isDark ? "dark" : "light"} />;
}

export default function App() {
  return (
    <GlobalErrorBoundary>
      <LuxuryThemeProvider>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <ThemedToaster />
            <BrowserRouter>
              <RealtimeNotificationsProvider>
                <GA4RouteTracker />
                <Suspense fallback={<LoadingFallback />}>
                  <MultiRoleLoginModal />
                  <AppRoutes />
                </Suspense>
              </RealtimeNotificationsProvider>
            </BrowserRouter>
          </TooltipProvider>
        </QueryClientProvider>
      </LuxuryThemeProvider>
    </GlobalErrorBoundary>
  );
}
