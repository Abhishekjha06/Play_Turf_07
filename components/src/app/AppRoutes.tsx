import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { ClientRoute } from "@/components/ClientRoute";

const ThemeSelect = lazy(() => import("@/pages/ThemeSelect"));
const Home = lazy(() => import("@/pages/Home"));
const AdminRoute = lazy(() => import("@/components/AdminRoute").then((m) => ({ default: m.AdminRoute })));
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
const ContactPage = lazy(() => import("@/pages/ContactPage"));
const PrivacyPage = lazy(() => import("@/pages/PrivacyPage"));

/* SEO landing pages (public, crawlable) */
const TurfsIndex = lazy(() => import("@/pages/seo/TurfsIndex").then((m) => ({ default: m.TurfsIndex })));
const TurfsCity = lazy(() => import("@/pages/seo/TurfsCity").then((m) => ({ default: m.TurfsCity })));
const TurfsLocality = lazy(() => import("@/pages/seo/TurfsLocality").then((m) => ({ default: m.TurfsLocality })));
const SportsIndex = lazy(() => import("@/pages/seo/SportsIndex").then((m) => ({ default: m.SportsIndex })));
const SportCity = lazy(() => import("@/pages/seo/SportCity").then((m) => ({ default: m.SportCity })));
const OpenGamesCity = lazy(() => import("@/pages/seo/OpenGamesCity").then((m) => ({ default: m.OpenGamesCity })));
const BlogIndex = lazy(() => import("@/pages/seo/BlogIndex").then((m) => ({ default: m.BlogIndex })));
const BlogPostPage = lazy(() => import("@/pages/seo/BlogPostPage").then((m) => ({ default: m.BlogPostPage })));

export function AppRoutes() {
  return (
    <Routes>
      {/* Public and account pages */}
      <Route>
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
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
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
  );
}
