import React, { useState } from "react";
import { Calendar, Clock, IndianRupee, ShieldCheck } from "lucide-react";
import { Card } from "@/ui/card";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/ui/dialog";
import { SlideToConfirm } from "@/ui/SlideToConfirm";
import { VsBadge } from "@/cricket/components/VsBadge";
import { TeamAvatar } from "@/cricket/components/TeamAvatar";
import { toast } from "sonner";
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
    const [showPolicyModal, setShowPolicyModal] = useState(false);

    const handleConfirm = async () => {
        if (!agreed) {
            toast.error("Please agree to the Privacy Policy to proceed.");
            throw new Error("Must agree to Privacy Policy");
        }
        await pay();
    };

    return (
        <div className="mt-4 px-4 pb-32">
            {/* Logo header */}
            <div className="flex items-center gap-2.5 mb-5 px-1">
                <img src={playTurfLogo} alt="Play Turf Logo" className="w-8 h-8 object-contain drop-shadow-[0_0_8px_hsl(var(--primary)/0.5)]" />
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
                        <img src={turf.image} alt={turf.name} className="w-full h-full object-cover" loading="lazy" decoding="async" />
                    </div>
                    <div>
                        <p className="font-black text-foreground font-display text-sm">{turf.name}</p>
                        <p className="text-xs text-muted-foreground font-semibold mt-0.5">{turf.city}, India</p>
                    </div>
                </div>
                <Row icon={Calendar} label="Reserved Date" value={booking.date} />
                <Row icon={Clock} label="Reserved Time" value={`${booking.start_time} - ${booking.end_time}`} />
                <Row icon={IndianRupee} label="Base Turf Cost" value={`Rs ${booking.amount}`} valueClass="text-primary font-black font-display text-sm" />
            </Card>

            <Card
                className="mt-4 p-5 transition-all duration-300"
                bordered
            >
                <div className="flex items-center gap-2 text-xs font-black tracking-widest text-primary">
                    <ShieldCheck className="h-4.5 w-4.5 text-primary" /> DEMO BOOKING
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed font-semibold">
                    Confirm your reservation in PlayTurf. No money will be collected.
                </p>
            </Card>

            {/* Privacy Policy Checkbox Card */}
            <Card
                className="mt-4 p-4 transition-all duration-300"
                bordered
            >
                <div className="flex items-start gap-3">
                    <input
                        type="checkbox"
                        id="agree-privacy-policy"
                        checked={agreed}
                        onChange={(e) => setAgreed(e.target.checked)}
                        className="h-5 w-5 rounded border-white/10 bg-background text-primary focus:ring-primary accent-primary cursor-pointer shrink-0 mt-0.5"
                    />
                    <label htmlFor="agree-privacy-policy" className="text-xs text-muted-foreground leading-relaxed select-none cursor-pointer font-semibold">
                        I agree to the{" "}
                        <button
                            type="button"
                            onClick={() => setShowPolicyModal(true)}
                            className="text-primary underline font-bold cursor-pointer inline"
                        >
                            Privacy Policy, Booking, Cancellation & Refund Terms
                        </button>
                    </label>
                </div>
            </Card>

            <div
                className="sticky bottom-0 mx-4 mb-4 z-40 flex items-center justify-between rounded-[24px] border p-4 shadow-2xl backdrop-blur-xl"
                style={{
                    backgroundColor: "var(--bg-secondary)",
                    borderColor: "var(--border-primary)",
                }}
            >
                <div>
                    <p className="text-[8px] text-muted-foreground uppercase font-black tracking-wider leading-none">DEMO BOOKING VALUE</p>
                    <p className="text-lg font-black text-primary leading-none mt-1 font-display">
                        Rs {booking.amount}
                    </p>
                </div>
                <SlideToConfirm
                    onConfirm={handleConfirm}
                    text="Slide to Confirm"
                    successText="Booking Confirmed"
                    width={200}
                    className="bg-panel hover:bg-panel-2 border-border shadow-neon h-11"
                />
            </div>

            {/* Privacy Policy Modal */}
            <Dialog open={showPolicyModal} onOpenChange={setShowPolicyModal}>
                <DialogContent className="card-panel relative flex flex-col gap-4 overflow-hidden rounded-3xl p-6 shadow-2xl bg-panel-2 border-0 w-full max-w-lg max-h-[85vh]">
                    <DialogTitle className="text-lg font-bold font-display">Privacy Policy & Terms</DialogTitle>
                    <DialogDescription className="sr-only">
                        Review the demo booking and cancellation terms.
                    </DialogDescription>

                    <div className="overflow-y-auto pr-2 text-xs text-muted-foreground space-y-4 leading-relaxed max-h-[60vh] no-scrollbar">
                        <p className="text-muted-foreground font-semibold">
                            Please read our Booking, Cancellation & Refund Terms carefully.
                        </p>
                        
                        <div>
                            <h3 className="font-bold text-foreground text-sm mb-1">Booking Information</h3>
                            <p>When a user makes a booking through PlayTurf, we collect and store information necessary to process and manage the reservation, including Name, Contact number, Email address, Booking date/time, Duration, Payment info, and transaction history.</p>
                        </div>

                        <div>
                            <h3 className="font-bold text-foreground text-sm mb-1">Slot Reservation Policy</h3>
                            <p>Confirming a demo booking reserves all selected hours together.</p>
                        </div>

                        <div>
                            <h3 className="font-bold text-foreground text-sm mb-1">Cancellation Policy</h3>
                            <p>The 15-minute cancellation window starts when the reservation is created.</p>
                        </div>

                        <div>
                            <h3 className="font-bold text-foreground text-sm mb-1">Refund Policy</h3>
                            <p>Demo checkout collects no money, so no refund is due.</p>
                        </div>

                        <div>
                            <h3 className="font-bold text-foreground text-sm mb-1">Booking Confirmation</h3>
                            <p>Confirmed reservations keep the selected slots unavailable to other players.</p>
                        </div>

                        <div>
                            <h3 className="font-bold text-foreground text-sm mb-1">Automatic Slot Release</h3>
                            <p>If a booking is cancelled within the permitted cancellation period, the status is changed to Cancelled, reserved slots are released automatically, and they become available for other users.</p>
                        </div>

                        <div>
                            <h3 className="font-bold text-foreground text-sm mb-1">Expired Time Slots</h3>
                            <p>For same-day bookings, time slots that have already passed are automatically marked as unavailable and cannot be booked to ensure accurate scheduling.</p>
                        </div>

                        <div>
                            <h3 className="font-bold text-foreground text-sm mb-1">Data Protection</h3>
                            <p>We implement reasonable technical and organizational measures to protect user information from unauthorized access. While we strive to protect user data, no transmission method is 100% secure.</p>
                        </div>
                    </div>

                    <button
                        onClick={() => setShowPolicyModal(false)}
                        className="mt-4 w-full py-3 rounded-full bg-primary font-bold text-primary-foreground shadow-neon text-xs cursor-pointer hover:opacity-95 transition-opacity"
                    >
                        I Understand & Close
                    </button>
                </DialogContent>
            </Dialog>
        </div>
    );
}
