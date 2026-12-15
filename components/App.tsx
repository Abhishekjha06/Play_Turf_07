import React, { lazy, Suspense, Profiler } from "react";
import { QueryClient, QueryClientProvider, QueryCache, MutationCache } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Outlet, Navigate } from "react-router-dom";
import { toast } from "sonner";

import { Toaster as Sonner } from "@/ui/sonner";
import { TooltipProvider } from "@/ui/tooltip";
import { AuthCallback } from "@/AuthCallback";
import { AdminRoute } from "@/components/AdminRoute";
import { ClientRoute } from "@/components/ClientRoute";
import { GlobalErrorBoundary } from "@/components/GlobalErrorBoundary";
import { RealtimeNotificationsProvider } from "@/components/RealtimeNotificationsProvider";
import { GA4RouteTracker } from "@/components/GA4RouteTracker";
import { LuxuryThemeProvider, useLuxuryTheme } from "@/luxury/LuxuryThemeProvider";
import { MultiRoleLoginModal } from "@/components/MultiRoleLoginModal";

const ThemeSelect = lazy(() => import("@/pages/ThemeSelect"));
const Home = lazy(() => import("@/pages/Home"));
const AdminShell = lazy(() => import("@/admin/AdminLayout").then((m) => ({ default: m.AdminShell })));
const AdminOverview = lazy(() => import("@/admin/pages/AdminOverview"));
const AdminUsers = lazy(() => import("@/admin/pages/AdminUsers"));
const AdminVenues = lazy(() => import("@/admin/pages/AdminVenues"));
const AdminBookings = lazy(() => import("@/admin/pages/AdminBookings"));
const AdminOpenGames = lazy(() => import("@/admin/pages/AdminOpenGames"));
const AdminFinance = lazy(() => import("@/admin/pages/AdminFinance"));
const AdminSeo = lazy(() => import("@/admin/pages/AdminSeo"));
const AdminCms = lazy(() => import("@/admin/pages/AdminCms"));
const AdminTournaments = lazy(() => import("@/admin/pages/AdminTournaments"));
const AdminOffers = lazy(() => import("@/admin/pages/AdminOffers"));
const AdminSupport = lazy(() => import("@/admin/pages/AdminSupport"));
const AdminAnalytics = lazy(() => import("@/admin/pages/AdminAnalytics"));
const AdminSecurity = lazy(() => import("@/admin/pages/AdminSecurity"));
const AdminSettings = lazy(() => import("@/admin/pages/AdminSettings"));
const TurfDetail = lazy(() => import("@/pages/TurfDetail"));
const Booking = lazy(() => import("@/pages/Booking"));
const BookingDetail = lazy(() => import("@/pages/BookingDetail"));
const Bookings = lazy(() => import("@/pages/Bookings"));
const Tournaments = lazy(() => import("@/pages/Tournaments"));
const OpenGames = lazy(() => import("@/pages/OpenGames"));
const Offers = lazy(() => import("@/pages/Offers"));
const Login = lazy(() => import("@/pages/Login"));
const Signup = lazy(() => import("@/pages/Signup"));
const EmailOtp = lazy(() => import("@/pages/EmailOtp"));
const PhoneOtp = lazy(() => import("@/pages/PhoneOtp"));
const ResetPassword = lazy(() => import("@/pages/ResetPassword"));
const EmailSettings = lazy(() => import("@/pages/EmailSettings"));
const ForgotPassword = lazy(() => import("@/pages/ForgotPassword"));
const AuthCallbackRoute = lazy(() => import("@/pages/AuthCallbackRoute"));
const More = lazy(() => import("@/pages/More"));
const ChooseAvatar = lazy(() => import("@/pages/ChooseAvatar"));
const ClientLogin = lazy(() => import("@/pages/ClientLogin"));
const ClientLayout = lazy(() => import("@/client/ClientLayout").then((m) => ({ default: m.ClientLayout })));
const ClientOverview = lazy(() => import("@/client/pages/ClientOverview"));
const ClientFacilities = lazy(() => import("@/client/pages/ClientFacilities"));
const ClientBookingsPanel = lazy(() => import("@/client/pages/ClientBookings"));
const ClientSlots = lazy(() => import("@/client/pages/ClientSlots"));
const ClientPricing = lazy(() => import("@/client/pages/ClientPricing"));
const ClientRevenue = lazy(() => import("@/client/pages/ClientRevenue"));
const ClientProfileSettings = lazy(() => import("@/pages/ClientProfileSettings"));
const ClientPlaceholder = lazy(() => import("@/pages/ClientPlaceholder"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const AboutPage = lazy(() => import("@/pages/AboutPage"));
const LegalPage = lazy(() => import("@/pages/LegalPage"));
const AcceptTerms = lazy(() => import("@/pages/AcceptTerms"));

/* SEO landing pages (public, crawlable) */
const TurfsIndex = lazy(() => import("@/pages/seo/TurfsIndex").then((m) => ({ default: m.TurfsIndex })));
const TurfsCity = lazy(() => import("@/pages/seo/TurfsCity").then((m) => ({ default: m.TurfsCity })));
const TurfsLocality = lazy(() => import("@/pages/seo/TurfsLocality").then((m) => ({ default: m.TurfsLocality })));
const SportsIndex = lazy(() => import("@/pages/seo/SportsIndex").then((m) => ({ default: m.SportsIndex })));
const SportCity = lazy(() => import("@/pages/seo/SportCity").then((m) => ({ default: m.SportCity })));
const OpenGamesCity = lazy(() => import("@/pages/seo/OpenGamesCity").then((m) => ({ default: m.OpenGamesCity })));
const BlogIndex = lazy(() => import("@/pages/seo/BlogIndex").then((m) => ({ default: m.BlogIndex })));
const BlogPostPage = lazy(() => import("@/pages/seo/BlogPostPage").then((m) => ({ default: m.BlogPostPage })));

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      console.error(`[Query Error] ${query.queryKey[0]}:`, error);
      if (query?.meta?.errorMessage) {
        toast.error(query.meta.errorMessage as string);
      }
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      console.error(`[Mutation Error]:`, error);
      toast.error(
        (mutation?.meta?.errorMessage as string) || "An unexpected error occurred."
      );
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 minutes stale time for robust caching
      gcTime: 10 * 60 * 1000,   // 10 minutes cache time
      retry: (failureCount, error: unknown) => {
        const err = error as { status?: number };
        if (err?.status === 401 || err?.status === 403 || err?.status === 404) return false;
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
  },
});

function AppLayout() {
  return <Outlet />;
}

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
              <AuthCallback>
                <RealtimeNotificationsProvider>
                  <GA4RouteTracker />
                  <Suspense fallback={<LoadingFallback />}>
                    <MultiRoleLoginModal />
                    <Routes>
                    {/* Public pages inside MobileShell */}
                    <Route element={<AppLayout />}>
                      <Route index element={<Home />} />
                      <Route path="/turf/:id" element={<TurfDetail />} />
                      <Route path="/turfs" element={<TurfsIndex />} />
                      <Route path="/turfs/:city" element={<TurfsCity />} />
                      <Route path="/turfs/:city/:locality" element={<TurfsLocality />} />
                      <Route path="/sports" element={<SportsIndex />} />
                      <Route path="/sports/:sport/:city" element={<SportCity />} />
                      <Route path="/booking/new/:turfId" element={<Booking />} />
                      <Route path="/booking/:id" element={<BookingDetail />} />
                      <Route path="/bookings" element={<Bookings />} />
                      <Route path="/tournaments" element={<Tournaments />} />
                      <Route path="/open-games" element={<OpenGames />} />
                      <Route path="/open-games/:city" element={<OpenGamesCity />} />
                      <Route path="/open-games/:city/:sport" element={<OpenGamesCity />} />
                      <Route path="/blog" element={<BlogIndex />} />
                      <Route path="/blog/:slug" element={<BlogPostPage />} />
                      <Route path="/about" element={<AboutPage />} />
                      <Route path="/terms" element={<LegalPage key="terms" path="/terms" />} />
                      <Route path="/privacy-policy" element={<LegalPage key="privacy" path="/privacy-policy" />} />
                      <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
                      <Route path="/cancellation-policy" element={<LegalPage key="cancellation" path="/cancellation-policy" />} />
                      <Route path="/refund-policy" element={<LegalPage key="refund" path="/refund-policy" />} />
                      <Route path="/owner-terms" element={<LegalPage key="owner" path="/owner-terms" />} />
                      <Route path="/contact" element={<LegalPage key="contact" path="/contact" />} />
                      <Route path="/grievance-redressal" element={<LegalPage key="grievance" path="/grievance-redressal" />} />
                      <Route path="/offers" element={<Offers />} />
                      <Route path="/login" element={<Login />} />
                      <Route path="/login/password" element={<Login method="password" />} />
                      <Route path="/signup" element={<Signup />} />
                      <Route path="/auth/email/login" element={<Login />} />
                      <Route path="/auth/email/register" element={<EmailOtp />} />
                      <Route path="/auth/phone/login" element={<Login method="phone" />} />
                      <Route path="/auth/reset-password" element={<ResetPassword />} />
                      <Route path="/account/email" element={<EmailSettings />} />
                      <Route path="/account/phone" element={<PhoneOtp />} />
                      <Route path="/forgot-password" element={<ForgotPassword />} />
                      <Route path="/auth/callback" element={<AuthCallbackRoute />} />
                      <Route path="/auth/accept-terms" element={<AcceptTerms />} />
                      <Route path="/more" element={<More />} />
                      <Route path="/avatar" element={<ChooseAvatar />} />
                      <Route path="/theme" element={<ThemeSelect />} />
                      <Route path="/luxury/theme" element={<ThemeSelect />} />
                      <Route path="*" element={<NotFound />} />
                    </Route>

                    {/* Admin */}
                    <Route path="/admin/login" element={<Navigate to="/login?next=%2Fadmin" replace />} />
                    <Route
                      path="/admin"
                      element={
                        <AdminRoute>{checking => <AdminShell checking={checking} />}</AdminRoute>
                      }
                    >
                      <Route index element={<AdminOverview />} />
                      <Route path="users" element={<AdminUsers />} />
                      <Route path="venues" element={<AdminVenues />} />
                      <Route path="bookings" element={<AdminBookings />} />
                      <Route path="open-games" element={<AdminOpenGames />} />
                      <Route path="finance" element={<AdminFinance />} />
                      <Route path="seo" element={<AdminSeo />} />
                      <Route path="cms" element={<AdminCms />} />
                      <Route path="tournaments" element={<AdminTournaments />} />
                      <Route path="offers" element={<AdminOffers />} />
                      <Route path="support" element={<AdminSupport />} />
                      <Route path="analytics" element={<AdminAnalytics />} />
                      <Route path="security" element={<AdminSecurity />} />
                      <Route path="settings" element={<AdminSettings />} />
                      <Route path="*" element={<NotFound />} />
                    </Route>

                    {/* Client login */}
                    <Route path="/client/login" element={<ClientLogin />} />

                    {/* Client (turf owner) panel — real data, owner-scoped */}
                    <Route
                      path="/client"
                      element={
                        <ClientRoute>
                          <ClientLayout />
                        </ClientRoute>
                      }
                    >
                      <Route index element={<ClientOverview />} />
                      <Route path="facilities" element={<ClientFacilities />} />
                      <Route path="bookings" element={<ClientBookingsPanel />} />
                      <Route path="slots" element={<ClientSlots />} />
                      <Route path="pricing" element={<ClientPricing />} />
                      <Route path="revenue" element={<ClientRevenue />} />
                      <Route path="settings" element={<ClientProfileSettings />} />
                    </Route>

                    {/* Legacy client URLs → panel sections */}
                    <Route path="/client/dashboard" element={<Navigate to="/client" replace />} />

                    <Route
                      path="/client/photos"
                      element={
                        <ClientRoute>
                          <ClientPlaceholder />
                        </ClientRoute>
                      }
                    />

                    <Route
                      path="/client/rules"
                      element={
                        <ClientRoute>
                          <ClientPlaceholder />
                        </ClientRoute>
                      }
                    />
                    </Routes>
                  </Suspense>
                </RealtimeNotificationsProvider>
              </AuthCallback>
            </BrowserRouter>
          </TooltipProvider>
        </QueryClientProvider>
      </LuxuryThemeProvider>
    </GlobalErrorBoundary>
  );
}
// theme+avatar wiring v2

