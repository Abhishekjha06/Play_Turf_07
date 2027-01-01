import {
  type Offer,
} from "@/data/seed";
import { getPublicSupabase, withTimeout } from "./supabase";

import { distanceKm } from "./api/turfs";

import * as bannersModule from "./api/banners";
import * as eventBannersModule from "./api/eventBanners";
import * as turfsModule from "./api/turfs";
import * as bookingsModule from "./api/bookings";
import * as tournamentsModule from "./api/tournaments";
import * as authModule from "./api/auth";
import * as feedbackModule from "./api/feedback";
import * as openGamesModule from "./api/openGames";

export const api = {
  // Open Games
  listOpenGames: (filters?: Parameters<typeof openGamesModule.listOpenGames>[0]) => openGamesModule.listOpenGames(filters),
  getOpenGame: (id: string) => openGamesModule.getOpenGame(id),
  getGameByBookingId: (id: string) => openGamesModule.getGameByBookingId(id),
  joinOpenGame: (gameId: string, paymentMethod?: string) => openGamesModule.joinOpenGame(gameId, paymentMethod),
  requestJoinOpenGame: (gameId: string) => openGamesModule.requestJoinOpenGame(gameId),
  payPrivateGameShare: (gameId: string, paymentMethod?: string) => openGamesModule.payPrivateGameShare(gameId, paymentMethod),
  approveJoinRequest: (gameId: string, playerId: string) => openGamesModule.approveJoinRequest(gameId, playerId),
  rejectJoinRequest: (gameId: string, playerId: string) => openGamesModule.rejectJoinRequest(gameId, playerId),
  leaveOpenGame: (gameId: string) => openGamesModule.leaveOpenGame(gameId),
  cancelOpenGame: (gameId: string) => openGamesModule.cancelOpenGame(gameId),
  hostOpenGame: (payload: Parameters<typeof openGamesModule.hostOpenGame>[0]) => openGamesModule.hostOpenGame(payload),
  // Banners
  listBanners: () => bannersModule.listBanners(),
  // Event banners (home header area)
  listEventBanners: () => eventBannersModule.listActiveEventBanners(),

  // Turfs
  listTurfs: (opts?: Parameters<typeof turfsModule.listTurfs>[0]) => turfsModule.listTurfs(opts),
  listReviewStats: () => turfsModule.listReviewStats(),
  getTurf: (id: string) => turfsModule.getTurf(id),
  distanceKm,

  // Recommendations (Recommendation Engine V1)
  getSimilarTurfs: (turfId: string, options?: { selectedSport?: string | null }) =>
    turfsModule.getSimilarTurfs(turfId, options),
  clearRecommendationCache: (turfId?: string) => turfsModule.clearRecommendationCache(turfId),

  // Favorites
  listFavorites: () => turfsModule.listFavorites(() => authModule.me()),
  toggleFavorite: (turfId: string) => turfsModule.toggleFavorite(turfId, () => authModule.me()),

  // Reviews
  listReviews: (turfId: string) => turfsModule.listReviews(turfId),
  addReview: (turfId: string, rating: number, comment: string) =>
    turfsModule.addReview(turfId, rating, comment, () => authModule.me()),

  // Offers
  async listOffers(): Promise<Offer[]> {
    const supabase = getPublicSupabase();
    const { data, error } = await withTimeout(
      supabase.from("offers").select("id,title,subtitle,badge,image,discount").eq("is_active", true)
    );
    if (error) throw error;
    return (data || []) as Offer[];
  },

  // Tournaments
  listTournaments: () => tournamentsModule.listTournaments(),
  getTournament: (id: string) => tournamentsModule.getTournament(id),

  // Auth
  requestOtp: (phone: string) => authModule.requestOtp(phone),
  verifyOtp: (payload: authModule.OtpVerifyPayload) =>
    authModule.verifyOtp(payload, () => authModule.me()),
  me: () => authModule.me(),
  exchangeSession: (sessionId: string) =>
    authModule.exchangeSession(sessionId, () => authModule.me()),
  logout: () => authModule.logout(),
  updateAvatar: (avatarId: string) => authModule.updateAvatar(avatarId),

  // Bookings
  // Bookings
// Bookings
createBooking: (payload: Parameters<typeof bookingsModule.createBooking>[0]) =>
  bookingsModule.createBooking(
    payload,
    (id) => turfsModule.getTurf(id)
  ),

bookedSlots: (
  turfId: string,
  date: string,
  pitchId?: number
) =>
  bookingsModule.bookedSlots(
    turfId,
    date,
    pitchId
  ),

getPitches: (
  turfDbId: string,
  sport: string
) =>
  bookingsModule.getPitches(
    turfDbId,
    sport
  ),

getCourtAvailability: (
  turfDbId: number,
  date: string,
  sport: string
) =>
  bookingsModule.getCourtAvailability(
    turfDbId,
    date,
    sport
  ),

payMock: (bookingId: string, expectedHours?: number) =>
  bookingsModule.payMock(bookingId, expectedHours),

myBookings: (userId: string) =>
  bookingsModule.myBookings(userId),

upcomingBookings: () =>
  bookingsModule.upcomingBookings(() => authModule.me()),

getBooking: (id: string) =>
  bookingsModule.getBooking(id),

cancelBooking: (id: string) =>
  bookingsModule.cancelBooking(id),

  // Feedback
  submitFeedback: (payload: feedbackModule.FeedbackPayload) => feedbackModule.submitFeedback(payload, () => authModule.me()),
  uploadScreenshot: (file: File) => feedbackModule.uploadScreenshot(file),

};

export const isMockMode = false;
