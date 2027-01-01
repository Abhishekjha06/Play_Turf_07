import { useState, useCallback, useEffect, useRef, type ReactNode } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/ui/dialog";
import headsImg from "@/assets/heads.webp";
import tailsImg from "@/assets/tails.webp";
import { MeteorImpactBorder } from "@/app/component2/proui/meteor-impact-border";

/* ───────────────────────────────────────────────
   Toss Time — Clean & Minimal Coin Toss
   ─────────────────────────────────────────────── */

type TossResult = "HEADS" | "TAILS" | null;

interface TossModalProps {
    open: boolean;
    onClose: () => void;
    matchup?: ReactNode;
}

export function TossModal({ open, onClose, matchup }: TossModalProps) {
    const reducedMotion = useReducedMotion();
    const [tossing, setTossing] = useState(false);
    const [result, setResult] = useState<TossResult>(null);
    // Holds either a resting angle (number) or a 3-point keyframe array
    // [start, preLanding, landing] while a toss is in flight.
    const [rotation, setRotation] = useState<number | number[]>(0);
    // Refs so the animation-completion callback can't race React state.
    const tossingRef = useRef(false);
    const pendingOutcomeRef = useRef<TossResult>(null);

    const currentRotation = Array.isArray(rotation) ? rotation[rotation.length - 1] : rotation;

    // Reset state when modal opens
    useEffect(() => {
        if (open) {
            tossingRef.current = false;
            pendingOutcomeRef.current = null;
            setTossing(false);
            setResult(null);
            setRotation(0);
        }
    }, [open]);

    const doToss = useCallback(() => {
        // Prevent multiple tosses while one is in progress
        if (tossingRef.current) return;

        const outcome: TossResult = Math.random() < 0.5 ? "HEADS" : "TAILS";
        if (reducedMotion) {
            setRotation(outcome === "TAILS" ? 180 : 0);
            setResult(outcome);
            return;
        }

        // Spin for three seconds, then reveal the outcome once the coin lands.
        const currentSpins = Math.floor(currentRotation / 360);
        const nextTargetBase = (currentSpins + 16) * 360;
        const nextRotation = nextTargetBase + (outcome === "TAILS" ? 180 : 0);

        pendingOutcomeRef.current = outcome;
        tossingRef.current = true;
        setResult(null);
        setRotation([currentRotation, nextRotation - 360, nextRotation]);
        setTossing(true);
    }, [currentRotation, reducedMotion]);

    const handleClose = useCallback(() => {
        if (tossing) return;
        onClose();
    }, [tossing, onClose]);

    return (
        <Dialog open={open} onOpenChange={(isOpen) => {
            if (!isOpen && tossing) return;
            if (!isOpen) onClose();
        }}>
            <DialogContent
                aria-describedby={undefined}
                className={`border-0 bg-transparent shadow-none max-w-[360px] p-0 [&>button]:hidden ${matchup ? "overflow-y-auto rounded-[34px]" : "overflow-visible"}`}
                onPointerDownOutside={(e) => {
                    if (tossing) e.preventDefault();
                }}
                onEscapeKeyDown={(e) => {
                    if (tossing) e.preventDefault();
                }}
            >
                <DialogTitle className="sr-only">Coin Toss</DialogTitle>
                <div className="relative">
                    <button
                        onClick={(e) => { e.stopPropagation(); handleClose(); }}
                        disabled={tossing}
                        aria-label="Close toss modal"
                        className="absolute top-3 right-3 z-20 size-11 rounded-full flex items-center justify-center bg-white/5 text-white/40 hover:text-white transition-colors cursor-pointer border-none"
                    >
                        <X className="h-4 w-4" />
                    </button>

                    <MeteorImpactBorder className="rounded-[34px] w-full">
                        <div
                            onClick={doToss}
                            className={`w-full rounded-[32px] overflow-hidden shadow-2xl flex flex-col items-center
                                        ${!tossing ? 'cursor-pointer' : 'cursor-default'}`}
                            style={{ backgroundColor: "#0a0a0a" }}
                        >
                            {/* Title Section */}
                            <div className="pt-10 pb-6 text-center select-none">
                                <h2 className="text-[10px] tracking-[0.3em] uppercase text-primary font-bold mb-1">Play Turf</h2>
                                <h1 className="text-2xl font-black tracking-widest uppercase text-white">Toss Time</h1>
                            </div>
                            {matchup && <div className="mx-4 self-stretch" onClick={(event) => event.stopPropagation()}>{matchup}</div>}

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
                                    ) : tossing ? (
                                        <motion.div
                                            key="flipping"
                                            initial={{ opacity: 0 }}
                                            animate={{ opacity: 1 }}
                                            exit={{ opacity: 0 }}
                                            className="text-[10px] text-white/60 font-bold tracking-[0.4em] uppercase"
                                        >
                                            Flipping...
                                        </motion.div>
                                    ) : (
                                        <motion.button
                                            key="idle"
                                            type="button"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                doToss();
                                            }}
                                            initial={{ opacity: 0 }}
                                            animate={{ opacity: 1 }}
                                            className="min-h-11 rounded-full px-3 text-[10px] text-white/60 font-bold tracking-[0.4em] uppercase focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                                        >
                                            Click to flip
                                        </motion.button>
                                    )}
                                </AnimatePresence>
                            </div>
                        </div>
                    </MeteorImpactBorder>
                </div>
            </DialogContent>
        </Dialog>
    );
}
