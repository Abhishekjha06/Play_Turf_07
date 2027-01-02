import { useState, useCallback, useEffect, useRef } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/ui/dialog";
import headsImg from "@/assets/heads.webp";
import tailsImg from "@/assets/tails.webp";
import { MeteorImpactBorder } from "@/app/component2/proui/meteor-impact-border";

/* ───────────────────────────────────────────────
   Toss Time — Clean & Minimal Coin Toss
   ─────────────────────────────────────────────── */

export type TossResult = "HEADS" | "TAILS";

export interface SharedToss {
    result: TossResult | null;
    saveResult?: (outcome: TossResult) => Promise<TossResult>;
}

interface TossModalProps {
    onClose: () => void;
    sharedToss?: SharedToss;
}

export function TossModal({ onClose, sharedToss }: TossModalProps) {
    const reducedMotion = useReducedMotion();
    const [savedResult, setSavedResult] = useState<TossResult | null>(null);
    const confirmedResult = sharedToss?.result ?? savedResult;
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState("");
    const [tossing, setTossing] = useState(false);
    const [result, setResult] = useState(confirmedResult);
    // Holds either a resting angle (number) or a 3-point keyframe array
    // [start, preLanding, landing] while a toss is in flight.
    const [rotation, setRotation] = useState<number | number[]>(confirmedResult === "TAILS" ? 180 : 0);
    // Guard animation completion and duplicate clicks before React renders.
    const tossingRef = useRef(false);
    const savingRef = useRef(false);
    const pendingOutcomeRef = useRef(confirmedResult);
    const busy = saving || tossing;
    const canFlip = !busy && (!sharedToss || (!confirmedResult && Boolean(sharedToss.saveResult)));

    const revealOutcome = useCallback((outcome: TossResult) => {
        pendingOutcomeRef.current = outcome;
        const landingOffset = outcome === "TAILS" ? 180 : 0;
        if (reducedMotion) {
            setRotation(landingOffset);
            setResult(outcome);
            return;
        }

        // Spin for three seconds, then reveal the outcome once the coin lands.
        tossingRef.current = true;
        setResult(null);
        setRotation((previous) => {
            const current = Array.isArray(previous) ? previous[previous.length - 1] : previous;
            const next = (Math.floor(current / 360) + 16) * 360 + landingOffset;
            return [current, next - 360, next];
        });
        setTossing(true);
    }, [reducedMotion]);

    useEffect(() => {
        if (confirmedResult && pendingOutcomeRef.current !== confirmedResult) {
            revealOutcome(confirmedResult);
        }
    }, [confirmedResult, revealOutcome]);

    const doToss = async () => {
        if (!canFlip || tossingRef.current || savingRef.current) return;

        const outcome = Math.random() < 0.5 ? "HEADS" : "TAILS";
        if (!sharedToss) {
            revealOutcome(outcome);
        } else if (sharedToss.saveResult) {
            savingRef.current = true;
            setSaving(true);
            setSaveError("");
            try {
                setSavedResult(await sharedToss.saveResult(outcome));
            } catch {
                setSaveError("Could not save the toss. Try again.");
            } finally {
                savingRef.current = false;
                setSaving(false);
            }
        }
    };

    const handleClose = () => {
        if (!tossingRef.current && !savingRef.current) onClose();
    };

    return (
        <Dialog open onOpenChange={(isOpen) => {
            if (!isOpen) handleClose();
        }}>
            <DialogContent
                aria-describedby={undefined}
                className="border-0 bg-transparent shadow-none max-w-[360px] p-0 overflow-visible [&>button]:hidden"
                onPointerDownOutside={(event) => { if (busy) event.preventDefault(); }}
                onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}
            >
                <DialogTitle className="sr-only">Coin Toss</DialogTitle>
                <div className="relative">
                    <button
                        onClick={(e) => { e.stopPropagation(); handleClose(); }}
                        disabled={busy}
                        aria-label="Close toss modal"
                        className="absolute top-3 right-3 z-20 size-11 rounded-full flex items-center justify-center bg-white/5 text-white/40 hover:text-white transition-colors cursor-pointer border-none"
                    >
                        <X className="h-4 w-4" />
                    </button>

                    <MeteorImpactBorder className="rounded-[34px] w-full">
                        <div
                            onClick={() => void doToss()}
                            className={`w-full rounded-[32px] overflow-hidden shadow-2xl flex flex-col items-center
                                        ${canFlip ? 'cursor-pointer' : 'cursor-default'}`}
                            style={{ backgroundColor: "#0a0a0a" }}
                        >
                            {/* Title Section */}
                            <div className="pt-10 pb-6 text-center select-none">
                                <h2 className="text-[10px] tracking-[0.3em] uppercase text-primary font-bold mb-1">Play Turf</h2>
                                <h1 className="text-2xl font-black tracking-widest uppercase text-white">Toss Time</h1>
                            </div>

                            {/* Coin Section */}
                            <div className="py-8 md:py-10 flex items-center justify-center perspective-1000">
                                <div className="w-[35vw] h-[35vw] max-w-[160px] max-h-[160px] min-w-[120px] min-h-[120px] relative preserve-3d">
                                    <motion.div
                                        aria-hidden={Boolean(result)}
                                        className="w-full h-full relative preserve-3d"
                                        animate={{ rotateY: rotation }}
                                        transition={
                                            Array.isArray(rotation)
                                                ? { duration: 3, times: [0, 0.92, 1], ease: ["linear", "easeOut"] }
                                                : { duration: 0 }
                                        }
                                        onAnimationComplete={() => {
                                            // The spin has fully stopped — only now reveal the result.
                                            if (!tossingRef.current) return;
                                            tossingRef.current = false;
                                            setResult(pendingOutcomeRef.current);
                                            setTossing(false);
                                        }}
                                    >
                                        <div className="absolute inset-0 backface-hidden">
                                            <img src={headsImg} alt="Heads" className="w-full h-full object-contain rounded-full" decoding="async" />
                                        </div>
                                        <div className="absolute inset-0 backface-hidden" style={{ transform: "rotateY(180deg)" }}>
                                            <img src={tailsImg} alt="Tails" className="w-full h-full object-contain rounded-full" decoding="async" />
                                        </div>
                                    </motion.div>
                                    {result && (
                                        <img
                                            src={result === "HEADS" ? headsImg : tailsImg}
                                            alt={result === "HEADS" ? "Heads" : "Tails"}
                                            className="absolute inset-0 size-full rounded-full object-contain"
                                        />
                                    )}
                                </div>
                            </div>

                            {/* Result Section */}
                            <div className="h-24 flex items-center justify-center pb-8" aria-live="polite">
                                <AnimatePresence mode="wait">
                                    {result ? (
                                        <motion.div
                                            key="result"
                                            initial={{ opacity: 0, y: 10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            className="text-3xl font-black tracking-[0.3em] text-primary"
                                        >
                                            {result}
                                        </motion.div>
                                    ) : busy || (confirmedResult && !reducedMotion) ? (
                                        <motion.div
                                            key="flipping"
                                            initial={{ opacity: 0 }}
                                            animate={{ opacity: 1 }}
                                            exit={{ opacity: 0 }}
                                            className="text-[10px] text-white/60 font-bold tracking-[0.4em] uppercase"
                                        >
                                            Flipping...
                                        </motion.div>
                                    ) : canFlip ? (
                                        <motion.button
                                            key="idle"
                                            type="button"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                void doToss();
                                            }}
                                            initial={{ opacity: 0 }}
                                            animate={{ opacity: 1 }}
                                            className="min-h-11 rounded-full px-3 text-[10px] text-white/60 font-bold tracking-[0.4em] uppercase focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                                        >
                                            Click to flip
                                        </motion.button>
                                    ) : (
                                        <p key="waiting" className="text-[10px] font-bold uppercase tracking-[0.4em] text-white/60">
                                            Waiting for toss…
                                        </p>
                                    )}
                                </AnimatePresence>
                            </div>
                            {saveError && !confirmedResult && (
                                <p role="alert" className="px-4 pb-4 text-center text-sm text-white">{saveError}</p>
                            )}
                        </div>
                    </MeteorImpactBorder>
                </div>
            </DialogContent>
        </Dialog>
    );
}
