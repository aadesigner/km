import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AdminRevenueMoodId } from "@/lib/admin-revenue-mood";
import {
  dismissEditorGreetingForToday,
  editorGreetingForToday,
  wasEditorGreetingDismissedToday,
} from "@/lib/editor-daily-greeting";

function Flower({ className, delay }: { className?: string; delay?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn("editor-greet-flower", className)}
      style={delay ? { animationDelay: delay } : undefined}
      aria-hidden
    >
      <g fill="currentColor">
        <circle cx="16" cy="10" r="4.2" opacity="0.9" />
        <circle cx="22" cy="14" r="4.2" opacity="0.85" />
        <circle cx="20" cy="21" r="4.2" opacity="0.9" />
        <circle cx="12" cy="21" r="4.2" opacity="0.85" />
        <circle cx="10" cy="14" r="4.2" opacity="0.9" />
      </g>
      <circle cx="16" cy="16" r="2.2" fill="#fde68a" />
    </svg>
  );
}

function Ring({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("editor-greet-ring", className)} aria-hidden>
      <defs>
        <linearGradient id="editor-ring-gold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="45%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#fbbf24" />
        </linearGradient>
        <linearGradient id="editor-ring-gem" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fbcfe8" />
          <stop offset="50%" stopColor="#f472b6" />
          <stop offset="100%" stopColor="#e879f9" />
        </linearGradient>
      </defs>
      <ellipse
        cx="24"
        cy="30"
        rx="12"
        ry="7.5"
        fill="none"
        stroke="url(#editor-ring-gold)"
        strokeWidth="3.2"
      />
      <ellipse
        cx="24"
        cy="30"
        rx="12"
        ry="7.5"
        fill="none"
        stroke="#fff7ed"
        strokeWidth="1"
        opacity="0.55"
      />
      <path
        d="M24 12.5c-1.2-2.4-4.8-2.6-6.2-.2-1.2 2.1-.2 4.6 2.2 6.6L24 23l4-4.1c2.4-2 3.4-4.5 2.2-6.6-1.4-2.4-5-2.2-6.2.2z"
        fill="url(#editor-ring-gem)"
      />
      <path
        d="M24 14.2c-.6-1.2-2.4-1.4-3.1-.2-.7 1.1-.1 2.4 1.2 3.4L24 19.2"
        fill="#fff"
        opacity="0.45"
      />
      <circle className="editor-greet-sparkle" cx="34" cy="14" r="1.3" fill="#fce7f3" />
      <circle className="editor-greet-sparkle editor-greet-sparkle--b" cx="37" cy="22" r="1" fill="#fde68a" />
      <circle className="editor-greet-sparkle editor-greet-sparkle--c" cx="12" cy="18" r="1.1" fill="#fbcfe8" />
    </svg>
  );
}

export function EditorDailyGreeting({
  enabled,
  moodId,
  moodReady,
}: {
  enabled: boolean;
  moodId?: AdminRevenueMoodId | null;
  moodReady?: boolean;
}) {
  const [phase, setPhase] = useState<"hidden" | "in" | "out">("hidden");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!enabled) {
      setPhase("hidden");
      return;
    }
    if (wasEditorGreetingDismissedToday()) {
      setPhase("hidden");
      return;
    }
    // Wait for revenue mood so kmcheck lines match today's money.
    if (!moodReady || !moodId) return;

    setMessage(editorGreetingForToday(moodId));
    const id = window.setTimeout(() => setPhase("in"), 380);
    return () => window.clearTimeout(id);
  }, [enabled, moodId, moodReady]);

  const dismiss = () => {
    dismissEditorGreetingForToday();
    setPhase("out");
  };

  if (!enabled || phase === "hidden" || !message) return null;

  return (
    <div
      className={cn(
        "editor-greet-toast fixed z-40 inset-x-0 bottom-0",
        "px-3 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:px-4 md:pb-[calc(1rem+env(safe-area-inset-bottom,0px))]",
        "pointer-events-none",
        phase === "out" && "editor-greet-toast--out",
      )}
      role="status"
      aria-live="polite"
      onAnimationEnd={() => {
        if (phase === "out") setPhase("hidden");
      }}
    >
      <div className="pointer-events-auto mx-auto w-full max-w-lg md:mr-16">
        <div className="editor-greet-card relative overflow-hidden rounded-2xl border border-pink-300/50 bg-gradient-to-br from-rose-50 via-pink-50 to-fuchsia-50 shadow-lg shadow-pink-500/15 dark:border-pink-400/25 dark:from-fuchsia-950/90 dark:via-rose-950/85 dark:to-purple-950/90 dark:shadow-pink-900/30">
          <div className="pointer-events-none absolute inset-0 editor-greet-shimmer" aria-hidden />

          <Flower className="absolute -top-1 left-3 h-7 w-7 text-pink-400/80" delay="0s" />
          <Flower className="absolute top-2 right-10 h-5 w-5 text-fuchsia-400/70" delay="0.4s" />
          <Flower className="absolute bottom-2 left-14 h-6 w-6 text-rose-400/65" delay="0.8s" />
          <Flower className="absolute -bottom-1 right-4 h-8 w-8 text-pink-300/75" delay="1.1s" />

          <div className="relative flex items-start gap-3 p-3.5 sm:p-4">
            <div className="editor-greet-ring-wrap shrink-0 mt-0.5">
              <Ring className="h-12 w-12" />
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-pink-600/80 dark:text-pink-300/80">
                Për ty sot
              </p>
              <p className="mt-1 text-[15px] sm:text-base font-semibold leading-snug text-rose-950 dark:text-pink-50 tracking-tight">
                {message}
              </p>
            </div>
            <button
              type="button"
              onClick={dismiss}
              className="shrink-0 rounded-full p-1.5 text-pink-700/55 hover:bg-pink-200/50 hover:text-pink-800 dark:text-pink-200/60 dark:hover:bg-pink-400/15 dark:hover:text-pink-100 transition-colors"
              aria-label="Mbyll"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
