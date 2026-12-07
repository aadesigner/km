import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useTranslation } from "@/i18n/context";
import { Button } from "@/components/ui/button";
import {
  applyConsentDefaults,
  consentAcceptAll,
  consentRejectNonEssential,
  readStoredConsent,
  updateGoogleConsent,
} from "@/lib/consent-mode";
import { isPublicAnalyticsPath } from "@/lib/analytics-scope";

/**
 * Cookie / Consent Mode v2 banner for public marketing pages.
 * Defaults are denied until Accept; Reject keeps ads/analytics denied.
 */
export function CookieConsentBanner() {
  const { t, language } = useTranslation();
  const [location] = useLocation();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    applyConsentDefaults();
    if (!isPublicAnalyticsPath(location)) {
      setVisible(false);
      return;
    }
    setVisible(readStoredConsent() == null);
  }, [location]);

  if (!visible) return null;

  const privacyHref = `/${language}/privacy#cookies`;

  const accept = () => {
    updateGoogleConsent(consentAcceptAll());
    setVisible(false);
  };

  const reject = () => {
    updateGoogleConsent(consentRejectNonEssential());
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-label={t("cookie_consent_title")}
      className="fixed inset-x-0 bottom-0 z-[200] p-3 sm:p-4 pointer-events-none"
    >
      <div className="pointer-events-auto mx-auto max-w-3xl rounded-2xl border border-border bg-background/95 shadow-xl shadow-black/15 backdrop-blur-sm px-4 py-4 sm:px-5 sm:py-4">
        <p className="text-sm font-semibold text-foreground">{t("cookie_consent_title")}</p>
        <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">
          {t("cookie_consent_body")}{" "}
          <Link href={privacyHref} className="underline underline-offset-2 text-foreground/90 hover:text-foreground">
            {t("cookies")}
          </Link>
          .
        </p>
        <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" size="sm" onClick={reject} className="sm:min-w-[8.5rem]">
            {t("cookie_consent_reject")}
          </Button>
          <Button type="button" size="sm" onClick={accept} className="sm:min-w-[8.5rem]">
            {t("cookie_consent_accept")}
          </Button>
        </div>
      </div>
    </div>
  );
}
