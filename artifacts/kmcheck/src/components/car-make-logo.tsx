import { useState } from "react";
import { Car } from "lucide-react";
import {
  isCarMakeLogoFailed,
  markCarMakeLogoFailed,
  resolveCarMakeLogoUrl,
} from "@/lib/car-make-logo";
import { cn } from "@/lib/utils";

type CarMakeLogoProps = {
  make: string | null | undefined;
  alt?: string;
  className?: string;
  imgClassName?: string;
  iconClassName?: string;
  /** Prefer immediate paint for checkout hero (default lazy). */
  priority?: boolean;
  /** Show generic car icon when make/logo unavailable. Default true. */
  showFallback?: boolean;
};

function FallbackMark({
  alt,
  className,
  iconClassName,
}: {
  alt?: string;
  className?: string;
  iconClassName?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-center bg-primary/10 text-primary shrink-0",
        className,
      )}
      aria-hidden={alt ? undefined : true}
      role={alt ? "img" : undefined}
      aria-label={alt}
    >
      <Car className={cn("h-[45%] w-[45%]", iconClassName)} />
    </div>
  );
}

/**
 * Manufacturer mark for a decoded make. Falls back to a car icon if the
 * remote logo is missing/failed. Failed URLs are remembered for the session.
 */
export function CarMakeLogo({
  make,
  alt,
  className,
  imgClassName,
  iconClassName,
  priority = false,
  showFallback = true,
}: CarMakeLogoProps) {
  const src = resolveCarMakeLogoUrl(make);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const dead =
    !src ||
    failedSrc === src ||
    isCarMakeLogoFailed(src);

  if (dead) {
    if (!showFallback) return null;
    return (
      <FallbackMark
        alt={alt}
        className={className}
        iconClassName={iconClassName}
      />
    );
  }

  return (
    <div
      className={cn(
        "flex items-center justify-center bg-muted/40 dark:bg-white/[0.06] shrink-0 overflow-hidden",
        className,
      )}
    >
      <img
        src={src}
        alt={alt ?? make ?? ""}
        className={cn("max-h-[72%] max-w-[72%] object-contain", imgClassName)}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        referrerPolicy="no-referrer"
        draggable={false}
        onError={() => {
          markCarMakeLogoFailed(src);
          setFailedSrc(src);
        }}
      />
    </div>
  );
}
