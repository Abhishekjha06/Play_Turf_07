import { useState } from "react";
import { MessageSquarePlus } from "lucide-react";
import { ServiceWorkerUpdateBanner } from "@/components/ServiceWorkerUpdateBanner";
import { FeedbackModal } from "@/ui/FeedbackModal";
import { OfflineIndicator } from "@/ui/OfflineIndicator";
import App from "./App";

export default function AppWrapper() {
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <>
      <ServiceWorkerUpdateBanner />
      <OfflineIndicator />
      <App />
      <button
        onClick={() => setFeedbackOpen(true)}
        className="fixed bottom-20 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-neon transition-transform hover:scale-105 active:scale-95 md:bottom-24 md:right-[calc((100vw-640px)/2)] lg:right-[3vw]"
        aria-label="Send Feedback"
      >
        <MessageSquarePlus className="h-5 w-5" />
      </button>
      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </>
  );
}
