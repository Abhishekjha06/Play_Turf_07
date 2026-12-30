import { OptimizedImage } from '@/ui/OptimizedImage';
import { useRef, useState } from "react";
import { Calendar, Clock, IndianRupee, ShieldCheck } from "lucide-react";
import { Card } from "@/ui/card";
import { TermsAcceptance } from "@/components/TermsAcceptance";
import { bookingCancellationNotice, bookingPolicy } from "@/lib/booking-policy.shared.mjs";
import { Button } from "@/ui/button";
import { VsBadge } from "@/cricket/components/VsBadge";
import { TeamAvatar } from "@/cricket/components/TeamAvatar";
import playTurfLogo from "../assets/play-turf-logo.webp";

interface BookingConfirmPayProps {
    turf: any;
    booking: any;
    cricket: any;
    total: number;
    pay: () => Promise<void>;
    requiresTeams: boolean;
}

function TeamSummary({ team }: { team: any }) {
    return (
        <div className="min-w-0 text-center">
            <TeamAvatar team={team} size="lg" className="mx-auto border border-border/40 shadow-sm" />
            <p className="mt-2.5 truncate text-xs font-black text-foreground font-display">{team?.name}</p>
        </div>
    );
}

function Row({ icon: Icon, label, value, valueClass }: { icon: any; label: string; value: string; valueClass?: string }) {
    return (
        <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-2 text-muted-foreground uppercase font-bold tracking-wider">
                <Icon className="h-3.5 w-3.5" />
                {label}
            </span>
            <span className={valueClass ?? "text-foreground font-semibold"}>{value}</span>
        </div>
    );
}

export function BookingConfirmPay({
    turf,
    booking,
    cricket,
    total,
    pay,
    requiresTeams
}: BookingConfirmPayProps) {
    const [agreed, setAgreed] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const submitting = useRef(false);

    const handleConfirm = async () => {
        if (!agreed || submitting.current) return;
        submitting.current = true;
        setConfirming(true);
        try {
            await pay();
        } catch {
            // The booking flow already reports the failure and keeps checkout open.
        } finally {
            submitting.current = false;
            setConfirming(false);
        }
    };

    return (
        <div className="mt-4 px-4 pb-32">
            {/* Logo header */}
            <div className="flex items-center gap-2.5 mb-5 px-1">
                <OptimizedImage src={playTurfLogo} alt="Play Turf Logo" className="w-8 h-8 object-contain drop-shadow-[0_0_8px_hsl(var(--primary)/0.5)]" />
                <div>
                    <h2 className="font-display font-black text-base text-foreground tracking-tight leading-none">PLAYTURF</h2>
                    <p className="text-[9px] text-muted-foreground font-extrabold mt-1 uppercase tracking-widest">Demo checkout</p>
                </div>
            </div>

            <Card
                className="relative p-5 transition-all duration-300"
                bordered
            >
                <div className="absolute top-0 left-0 right-0 h-[2.5px] bg-gradient-neon" />

                {requiresTeams && <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                    <TeamSummary team={cricket.teamA} />
                    <VsBadge />
                    <TeamSummary team={cricket.teamB} />
                </div>}

                <div
                    className="mt-4 rounded-2xl border p-4 transition-all"
                    style={{ borderColor: "var(--border-primary)", backgroundColor: "var(--bg-secondary)" }}
                >
                    <p className="text-[9px] font-extrabold uppercase tracking-widest text-muted-foreground">Booking ID Reference</p>
                    <p className="break-all text-sm font-black text-foreground font-display mt-0.5">{booking.id}</p>
                </div>
            </Card>

            <Card
                className="mt-4 space-y-4 p-5 transition-all duration-300"
                bordered
            >
                <div className="flex items-center gap-3.5 pb-2 border-b border-[var(--border-primary)]">
                    <div className="relative w-16 h-16 rounded-xl overflow-hidden border border-border/20 flex-shrink-0">
                        <OptimizedImage src={turf.image} alt={turf.name} className="w-full h-full object-cover" loading="lazy" decoding="async" />
                    </div>
                    <div>
                        <p className="font-black text-foreground font-display text-sm">{turf.name}</p>
                        <p className="text-xs text-muted-foreground font-semibold mt-0.5">{turf.city}, India</p>
                    </div>
                </div>
                <Row icon={Calendar} label="Reserved Date" value={booking.date} />
                <Row icon={Clock} label="Reserved Time" value={`${booking.start_time} - ${booking.end_time}`} />
                <Row icon={IndianRupee} label="Booking Value" value={`Rs ${booking.amount}`} valueClass="text-primary font-black font-display text-sm" />
            </Card>

            <Card
                className="mt-4 p-5 transition-all duration-300"
                bordered
            >
                <div className="flex items-center gap-2 text-xs font-black tracking-widest text-primary">
                    <ShieldCheck className="h-4.5 w-4.5 text-primary" /> DEMO BOOKING
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed font-semibold">
                    {bookingPolicy.paymentNotice}
                </p>
            </Card>

            <Card className="mt-4 space-y-3 p-4" bordered>
                <p className="text-sm leading-relaxed text-muted-foreground">{bookingCancellationNotice}</p>
                <TermsAcceptance checked={agreed} onChange={setAgreed} booking />
            </Card>

            <div
                className="sticky bottom-0 mx-4 mb-4 z-40 flex items-center justify-between rounded-[24px] border p-4 shadow-2xl backdrop-blur-xl"
                style={{
                    backgroundColor: "var(--bg-secondary)",
                    borderColor: "var(--border-primary)",
                }}
            >
                <div>
                    <p className="text-[8px] text-muted-foreground uppercase font-black tracking-wider leading-none">TOTAL PAYABLE ONLINE</p>
                    <p className="text-lg font-black text-primary leading-none mt-1 font-display">
                        Rs {bookingPolicy.demoAmountCollected}
                    </p>
                </div>
                <Button type="button" onClick={handleConfirm} disabled={!agreed || confirming}>
                    {confirming ? "Confirming…" : "Confirm booking"}
                </Button>
            </div>

        </div>
    );
}
