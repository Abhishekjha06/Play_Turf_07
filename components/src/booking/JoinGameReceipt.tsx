import { useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, Download, Share2, Copy, MapPin, Calendar, Clock, Timer, CreditCard, Shield, User, Users, Ticket, X } from "lucide-react";
import { toast } from "sonner";
import type { Booking } from "@/data/seed";
import type { OpenGame } from "@/types/openGames";
import { useAuth } from "@/hooks/use-auth";
import { BookingTicket } from "@/booking/BookingTicket";
import { bookingPolicy } from "@/lib/booking-policy.shared.mjs";
import { absoluteUrl } from "@/lib/seo";
import { InvoiceViewer } from "@/components/Invoice";
import type { InvoiceData } from "@/components/Invoice";
import { useBookingTicket } from "@/hooks/useBookingTicket";

/* ────────────────────────────────────────────────────────────── */

interface JoinGameReceiptProps {
  booking: Booking;
  game: OpenGame;
  playerName: string;
  onClose?: () => void;
}

/* ── Helpers ─────────────────────────────────────────────────── */

const formatTime = (timeStr: string) => {
  const [h, m] = timeStr.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 || 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${ampm}`;
};

const formatDate = (dateStr: string) => {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

const receiptText = (booking: Booking, game: OpenGame, playerName: string) => {
  const lines = [
    "═══════════════════════════════════════",
    "        PLAY TURF — JOIN RECEIPT",
    "═══════════════════════════════════════",
    "",
    `Joined Game hosted by: ${game.host_name}`,
    "",
    `Receipt ID: ${booking.payment_id || booking.id}`,
    `Booking ID: ${booking.id}`,
    "",
    "────────────── PLAYER ────────────────",
    `Player Name: ${playerName}`,
    "",
    "──────────────── HOST ────────────────",
    `Host Name: ${game.host_name}`,
    "",
    "──────────────── VENUE ───────────────",
    `Turf Name: ${booking.turf_name}`,
    `Sport: ${game.sport}`,
    `Address: ${game.venue}`,
    "",
    "────────────── SCHEDULE ──────────────",
    `Date: ${formatDate(booking.date)}`,
    `Time: ${formatTime(booking.start_time)} — ${formatTime(booking.end_time)}`,
    `Slot: ${Math.round(game.slots_total / 2)}-a-side`,
    `Duration: ${booking.hours} hour(s)`,
    "",
    "────────────── PAYMENT ───────────────",
    `Reference amount: ₹${booking.amount.toLocaleString("en-IN")}`,
    `Booking Status: ${booking.status}`,
    "",
    `Players Joined: ${game.slots_filled}/${game.slots_total}`,
    `Slots Remaining: ${game.slots_total - game.slots_filled}`,
    "",
    "──────────────────────────────────────",
    bookingPolicy.openGamePaymentNotice,
    `Support: ${absoluteUrl("/contact")}`,
    "═══════════════════════════════════════",
  ];
  return lines.join("\n");
};

/* ── Component ───────────────────────────────────────────────── */

export function JoinGameReceipt({ booking, game, playerName, onClose }: JoinGameReceiptProps) {
  const [copied, setCopied] = useState(false);
  const [showTicket, setShowTicket] = useState(false);
  const { user } = useAuth();
  const { ticketRef, downloadPDF, shareTicket, isGenerating } = useBookingTicket();

  const invoiceData: InvoiceData = {
    bookingId: booking.id,
    invoiceNumber: `INV-${booking.id.slice(-6).toUpperCase()}`,
    transactionId: booking.payment_id || `TXN-${booking.id.slice(-6).toUpperCase()}`,
    bookingDate: booking.date,
    bookingTime: booking.start_time,
    endTime: booking.end_time,
    sport: game.sport,
    turfName: booking.turf_name,
    groundName: game.venue,
    duration: booking.hours,
    address: game.venue,
    customerName: playerName || user?.name || "Guest",
    customerEmail: user?.email || "—",
    customerPhone: user?.phone || "—",
    demo: true,
    paymentMethod: "Demo",
    paymentGateway: "",
    subtotal: booking.amount,
    platformFee: bookingPolicy.demoCustomerFees,
    discount: 0,
    gst: 0,
    total: bookingPolicy.demoAmountCollected,
    bookingStatus: String(booking.status || "").toLowerCase() === "confirmed" ? "confirmed" : "pending",
    paymentStatus: "PENDING",
    gstRate: 0,
    createdAt: booking.created_at,
    bookingType: "join",
    hostName: game.host_name,
    slotsTotal: game.slots_total,
    slotsFilled: game.slots_filled,
    gameMode: `${Math.round(game.slots_total / 2)}-a-side`,
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(receiptText(booking, game, playerName));
    setCopied(true);
    toast.success("Receipt copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadTxt = () => {
    const blob = new Blob([receiptText(booking, game, playerName)], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Join-Receipt-${booking.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Receipt downloaded");
  };

  const handleShare = async () => {
    const text = receiptText(booking, game, playerName);
    if (navigator.share) {
      await navigator.share({ title: "Play Turf — Join Game Receipt", text });
    } else {
      await navigator.clipboard.writeText(text);
      toast.success("Receipt copied to clipboard");
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl overflow-hidden flex flex-col"
      style={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
    >
      {/* Header */}
      <div className="relative p-5 text-center" style={{ borderBottom: "1px solid hsl(var(--border))" }}>
        <div className="absolute inset-x-10 top-0 h-0.5 bg-[hsl(var(--primary)/0.5)]" />
        <div className="flex items-center justify-center gap-2 mb-2">
          <div className="w-8 h-8 rounded-full bg-[hsl(var(--primary)/0.10)] border border-[hsl(var(--primary)/0.30)] flex items-center justify-center">
            <Shield className="h-4 w-4 text-primary" />
          </div>
          <span className="text-[10px] font-black uppercase tracking-[0.3em] text-[hsl(var(--primary)/0.8)]">Play Turf</span>
        </div>
        <h2 className="font-display text-lg font-black text-foreground">Join Game Receipt</h2>
        <p className="text-[10px] text-[hsl(var(--primary)/0.5)] mt-1 font-bold">
          Joined Game hosted by: {game.host_name}
        </p>
      </div>

      {/* Body */}
      <div className="p-4 space-y-4">
        {/* Receipt ID */}
        <div className="flex items-center justify-between rounded-lg p-3" style={{ backgroundColor: "hsl(var(--panel-3))" }}>
          <div>
            <p className="text-[9px] text-muted2 uppercase tracking-wider font-bold">Receipt ID</p>
            <p className="text-xs font-mono text-soft mt-0.5">{booking.payment_id || booking.id}</p>
          </div>
          <button
            onClick={handleCopy}
            className="p-2 rounded-lg bg-panel-2 hover:bg-panel-3 transition"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5 text-soft" />}
          </button>
        </div>

        {/* Player Info */}
        <div className="rounded-lg p-3 space-y-2" style={{ backgroundColor: "hsl(var(--panel-3))" }}>
          <p className="text-[9px] text-[hsl(var(--primary)/0.6)] uppercase tracking-wider font-bold">Player Details</p>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[hsl(var(--primary)/0.10)] flex items-center justify-center">
              <User className="h-4 w-4 text-[hsl(var(--primary)/0.6)]" />
            </div>
            <div>
              <p className="text-sm font-bold text-foreground">{playerName}</p>
              <p className="text-[10px] text-muted2">Joined Player</p>
            </div>
          </div>
        </div>

        {/* Host Info */}
        <div className="rounded-lg p-3 space-y-2" style={{ backgroundColor: "hsl(var(--panel-3))" }}>
          <p className="text-[9px] text-[hsl(var(--primary)/0.6)] uppercase tracking-wider font-bold">Host Details</p>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[hsl(var(--primary)/0.10)] flex items-center justify-center">
              <User className="h-4 w-4 text-[hsl(var(--primary)/0.6)]" />
            </div>
            <div>
              <p className="text-sm font-bold text-foreground">{game.host_name}</p>
              <p className="text-[10px] text-muted2">Game Host</p>
            </div>
          </div>
        </div>

        {/* Venue Info */}
        <div className="rounded-lg p-3 space-y-2.5" style={{ backgroundColor: "hsl(var(--panel-3))" }}>
          <p className="text-[9px] text-[hsl(var(--primary)/0.6)] uppercase tracking-wider font-bold">Venue Details</p>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-soft flex items-center gap-1.5"><MapPin className="h-3 w-3" /> Turf</span>
              <span className="text-foreground font-semibold text-right">{booking.turf_name}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-soft flex items-center gap-1.5"><Calendar className="h-3 w-3" /> Sport</span>
              <span className="text-foreground font-semibold">{game.sport}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-soft flex items-center gap-1.5"><MapPin className="h-3 w-3" /> Address</span>
              <span className="text-foreground font-semibold text-right max-w-[60%]">{game.venue}</span>
            </div>
          </div>
        </div>

        {/* Schedule */}
        <div className="rounded-lg p-3 space-y-2.5" style={{ backgroundColor: "hsl(var(--panel-3))" }}>
          <p className="text-[9px] text-[hsl(var(--primary)/0.6)] uppercase tracking-wider font-bold">Schedule</p>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-soft flex items-center gap-1.5"><Calendar className="h-3 w-3" /> Date</span>
              <span className="text-foreground font-semibold">{formatDate(booking.date)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-soft flex items-center gap-1.5"><Clock className="h-3 w-3" /> Time</span>
              <span className="text-foreground font-semibold">{formatTime(booking.start_time)} — {formatTime(booking.end_time)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-soft flex items-center gap-1.5"><Timer className="h-3 w-3" /> Slot</span>
              <span className="text-foreground font-semibold">{Math.round(game.slots_total / 2)}-a-side</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-soft flex items-center gap-1.5"><Timer className="h-3 w-3" /> Duration</span>
              <span className="text-foreground font-semibold">{booking.hours} hour(s)</span>
            </div>
          </div>
        </div>

        {/* Payment */}
        <div className="rounded-lg p-3 space-y-2.5" style={{ backgroundColor: "hsl(var(--panel-3))" }}>
          <p className="text-[9px] text-[hsl(var(--primary)/0.6)] uppercase tracking-wider font-bold">Booking value</p>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-soft flex items-center gap-1.5"><CreditCard className="h-3 w-3" /> Reference amount</span>
              <span className="text-primary font-black text-sm">₹{booking.amount.toLocaleString("en-IN")}</span>
            </div>
            <p className="text-soft">{bookingPolicy.openGamePaymentNotice}</p>
            <div className="flex items-center justify-between">
              <span className="text-soft flex items-center gap-1.5"><Shield className="h-3 w-3" /> Booking Status</span>
              <span className="text-primary font-semibold">{booking.status}</span>
            </div>
          </div>
        </div>

        {/* Player Count */}
        <div className="rounded-lg p-3" style={{ backgroundColor: "hsl(var(--panel-3))" }}>
          <div className="flex items-center justify-between text-xs">
            <span className="text-soft flex items-center gap-1.5"><Users className="h-3 w-3" /> Players Joined</span>
            <span className="text-primary font-semibold">{game.slots_filled} / {game.slots_total}</span>
          </div>
          <div className="w-full h-1.5 rounded-full mt-2" style={{ backgroundColor: "hsl(var(--panel-2))" }}>
            <div
              className="h-full rounded-full bg-[hsl(var(--primary)/0.6)]"
              style={{ width: `${(game.slots_filled / game.slots_total) * 100}%` }}
            />
          </div>
          <p className="text-[10px] text-muted2 mt-1 text-right">
            {game.slots_total - game.slots_filled} spots remaining
          </p>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => setShowTicket(true)}
            className="py-2.5 rounded-lg font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition"
            style={{ background: "var(--gradient-neon)", color: "hsl(var(--primary-foreground))", border: "none" }}
          >
            <Ticket className="h-3.5 w-3.5" /> Ticket
          </button>
          {onClose && (
            <button
              onClick={onClose}
              className="py-2.5 rounded-lg font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition"
              style={{ backgroundColor: "hsl(var(--color-success-surface))", color: "hsl(var(--success))", border: "1px solid hsl(var(--success) / 0.2)" }}
            >
              Done
            </button>
          )}
        </div>

        {/* Footer */}
        <div className="text-center pt-2" style={{ borderTop: "1px solid hsl(var(--border) / 0.5)" }}>
          <p className="text-[9px] text-muted2 uppercase tracking-wider font-bold">© 2026 Play Turf — All Rights Reserved</p>
          <div className="flex justify-center gap-3 mt-1">
            <a className="text-[8px] text-muted2 opacity-60" href="/terms">Terms</a>
            <a className="text-[8px] text-muted2 opacity-60" href="/privacy-policy">Privacy</a>
            <a className="text-[8px] text-muted2 opacity-60" href="/contact">Support</a>
          </div>
        </div>
      </div>

      <div className="mt-2">
        <InvoiceViewer data={invoiceData} />
      </div>

      {/* Premium Ticket Modal */}
      {showTicket && (
        <AnimatePresence>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md overflow-y-auto p-4"
          >
            <div className="max-w-lg mx-auto">
              <div className="flex items-center justify-between mb-4 sticky top-0 z-10 py-2">
                <h3 className="text-lg font-bold text-white">Your Booking Ticket</h3>
                <button
                  onClick={() => setShowTicket(false)}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition cursor-pointer border-none"
                >
                  <X className="w-5 h-5 text-white" />
                </button>
              </div>
              <BookingTicket
                ref={ticketRef}
                booking={booking}
                game={game}
                user={user ? { name: playerName || user.name, email: user.email } : { name: playerName }}
                onDownload={() => {}}
                onShare={() => shareTicket({
                  bookingId: booking.id,
                  turfName: booking.turf_name,
                  sport: game.sport,
                  date: booking.date,
                  startTime: booking.start_time,
                  endTime: booking.end_time,
                  duration: booking.hours,
                  amount: booking.amount,
                  status: booking.status,
                  paymentId: booking.payment_id,
                  playerName: playerName || user?.name || "Player",
                  hostName: game.host_name,
                  address: game.venue,
                  paymentMethod: game.players?.find((p) => p.name === playerName)?.payment_method || "UPI",
                  slots: `${game.slots_filled}/${game.slots_total}`,
                  bookedAt: booking.created_at,
                })}
                isGenerating={isGenerating}
              />
            </div>
          </motion.div>
        </AnimatePresence>
      )}
    </motion.div>
  );
}
