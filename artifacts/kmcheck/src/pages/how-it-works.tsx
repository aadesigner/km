import { useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "@/i18n/context";
import { useLocation, Link } from "wouter";
import { motion, useReducedMotion } from "framer-motion";
import { EnterReveal } from "@/components/enter-reveal";
import { SEOHead, usePageSeo } from "@/components/seo";
import { Button } from "@/components/ui/button";
import { HeroVinForm } from "@/components/hero-vin-form";
import { WhatWeCheckSection } from "@/components/what-we-check-section";
import { useAuth } from "@/lib/auth-context";
import { redirectGuestForVinCheckout } from "@/lib/checkout-vin-flow";
import { useLightMotion } from "@/hooks/use-light-motion";
import { Zap, RotateCcw, Globe2 } from "lucide-react";
import { cn } from "@/lib/utils";

const VIN_EXAMPLE = "WAUZZZ8K9NA123456";
const DEMO_VEHICLE = "Audi A4";
const DEMO_YEAR = "2014";

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

function VinStage({ animate }: { animate: boolean }) {
  const chars = VIN_EXAMPLE.split("");
  return (
    <div className="flex flex-col gap-2.5 sm:h-full sm:justify-between sm:gap-4">
      {/* Mobile: compact mono line — per-cell grid only from sm up */}
      <p className="truncate font-mono text-[13px] font-semibold tracking-wide text-foreground sm:hidden">
        <span className="text-primary">{VIN_EXAMPLE.slice(0, 3)}</span>
        {VIN_EXAMPLE.slice(3)}
      </p>
      <div className="hidden flex-nowrap gap-1 overflow-hidden sm:flex" aria-hidden>
        {chars.map((ch, i) => (
          <motion.span
            key={`${ch}-${i}`}
            initial={animate ? { opacity: 0.15, y: 6 } : false}
            whileInView={animate ? { opacity: 1, y: 0 } : undefined}
            viewport={{ once: true, amount: 0.6 }}
            transition={{ delay: 0.04 + i * 0.028, duration: 0.35, ease: EASE }}
            className={cn(
              "inline-flex h-8 w-5 shrink-0 items-center justify-center rounded-[4px] border font-mono text-[11px] font-semibold",
              i < 3
                ? "border-primary/30 bg-primary/10 text-primary"
                : "border-border/80 bg-background/80 text-foreground/80 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/85",
            )}
          >
            {ch}
          </motion.span>
        ))}
      </div>
      <p className="text-[12px] leading-snug text-muted-foreground sm:text-[13px]">
        <span className="font-medium text-foreground">{DEMO_VEHICLE}</span>
        <span className="px-1.5 text-muted-foreground/35" aria-hidden>
          ·
        </span>
        <span className="font-mono tabular-nums">{DEMO_YEAR}</span>
      </p>
    </div>
  );
}

function ScanStage({ sources, animate }: { sources: string[]; animate: boolean }) {
  return (
    <ul className="flex h-full flex-col justify-center gap-2.5">
      {sources.map((src, i) => (
        <motion.li
          key={src}
          initial={animate ? { opacity: 0, x: -8 } : false}
          whileInView={animate ? { opacity: 1, x: 0 } : undefined}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ delay: 0.08 + i * 0.07, duration: 0.35, ease: EASE }}
          className="flex items-center gap-2.5"
        >
          <span className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-primary/35 bg-primary/10">
            <motion.span
              initial={animate ? { scale: 0 } : false}
              whileInView={animate ? { scale: 1 } : undefined}
              viewport={{ once: true }}
              transition={{ delay: 0.18 + i * 0.07, type: "spring", stiffness: 420, damping: 22 }}
              className="text-[10px] font-bold text-primary"
            >
              ✓
            </motion.span>
          </span>
          <span className="min-w-0 flex-1 truncate text-[13px] text-foreground/75 dark:text-white/70">
            {src}
          </span>
          <span className="hidden h-1 flex-1 max-w-[4.5rem] overflow-hidden rounded-full bg-muted dark:bg-white/10 sm:block">
            <motion.span
              initial={animate ? { scaleX: 0 } : false}
              whileInView={animate ? { scaleX: 1 } : undefined}
              viewport={{ once: true }}
              transition={{ delay: 0.2 + i * 0.07, duration: 0.55, ease: EASE }}
              className="block h-full origin-left rounded-full bg-primary/70"
            />
          </span>
        </motion.li>
      ))}
    </ul>
  );
}

function ReportStage({
  rows,
  animate,
}: {
  rows: Array<{ label: string; value: string; tone?: "warn" | "ok" | "neutral" }>;
  animate: boolean;
}) {
  return (
    <div className="flex h-full flex-col justify-center">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <p className="truncate text-[13px] font-medium text-foreground">
          {DEMO_VEHICLE}
          <span className="ml-1.5 font-mono text-[12px] font-normal text-muted-foreground">{DEMO_YEAR}</span>
        </p>
        <span className="shrink-0 font-mono text-[10px] tracking-wider text-muted-foreground/70">
          {VIN_EXAMPLE.slice(0, 8)}…
        </span>
      </div>
      <dl className="overflow-hidden rounded-xl border border-border/70 bg-background/70 dark:border-white/10 dark:bg-black/20">
        {rows.map(({ label, value, tone = "neutral" }, i) => (
          <motion.div
            key={label}
            initial={animate ? { opacity: 0, y: 6 } : false}
            whileInView={animate ? { opacity: 1, y: 0 } : undefined}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ delay: 0.06 + i * 0.05, duration: 0.3, ease: EASE }}
            className={cn(
              "grid grid-cols-[1fr_auto] items-baseline gap-3 px-3 py-2",
              i < rows.length - 1 && "border-b border-border/60 dark:border-white/[0.06]",
            )}
          >
            <dt className="text-[12px] text-muted-foreground">{label}</dt>
            <dd
              className={cn(
                "font-mono text-[12px] font-semibold tabular-nums",
                tone === "warn" && "text-amber-600 dark:text-amber-300",
                tone === "ok" && "text-primary",
                tone === "neutral" && "text-foreground",
              )}
            >
              {value}
            </dd>
          </motion.div>
        ))}
      </dl>
    </div>
  );
}

export default function HowItWorks() {
  const { t, language } = useTranslation();
  const [, setLocation] = useLocation();
  const { isSignedIn } = useAuth();
  const [vin, setVin] = useState("");
  const [vinError, setVinError] = useState("");
  const lightMotion = useLightMotion();
  const reduceMotion = useReducedMotion();
  const animate = !lightMotion && !reduceMotion;
  const seo = usePageSeo("how_it_works");

  const scanSources = useMemo(
    () => [
      t("auction_history"),
      t("accident_history"),
      t("mileage_verification"),
      t("theft_records"),
    ],
    [t],
  );

  const reportRows = useMemo(
    () => [
      { label: t("mileage"), value: "248,600 km", tone: "warn" as const },
      { label: t("mock_label_accidents"), value: t("wwc_preview_accidents_status"), tone: "warn" as const },
      { label: t("mock_label_salvage"), value: t("report_clean"), tone: "ok" as const },
      { label: t("mock_label_stolen"), value: t("report_not_stolen"), tone: "ok" as const },
    ],
    [t],
  );

  const steps = useMemo(
    () => [
      {
        n: "01",
        title: t("hiw_step1_title"),
        desc: t("hiw_step1_desc"),
        kind: "vin" as const,
      },
      {
        n: "02",
        title: t("hiw_step2_title"),
        desc: t("hiw_step2_desc"),
        kind: "scan" as const,
      },
      {
        n: "03",
        title: t("hiw_step3_title"),
        desc: t("hiw_step3_desc"),
        kind: "report" as const,
      },
    ],
    [t],
  );

  const trustStrip = useMemo(
    () => [
      { icon: Zap, label: t("hiw_trust_speed"), desc: t("pricing_compare_instant") },
      { icon: Globe2, label: t("hiw_trust_official"), desc: t("pricing_compare_official") },
      { icon: RotateCcw, label: t("hiw_trust_refund"), desc: t("money_back_desc") },
    ],
    [t],
  );

  const handleCheck = (e: FormEvent) => {
    e.preventDefault();
    const v = vin.trim().toUpperCase();
    if (!v) {
      setVinError(t("vin_error_required"));
      return;
    }
    if (v.length !== 17) {
      setVinError(t("vin_error_length"));
      return;
    }
    setVinError("");
    if (!isSignedIn) {
      const authPath = redirectGuestForVinCheckout(v, language);
      if (authPath) {
        setLocation(authPath);
        return;
      }
    }
    sessionStorage.setItem("checkout_vin", v);
    setLocation(`/${language}/checkout`);
  };

  return (
    <div className="min-h-screen bg-background">
      <SEOHead
        title={seo.title}
        description={seo.description}
        lang={seo.lang}
        canonicalPath={seo.canonicalPath}
      />

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-border/60 px-4 py-14 md:py-20">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_55%_at_50%_-8%,hsl(var(--primary)/0.12),transparent_62%)]" />
        <EnterReveal y={14} className="relative mx-auto max-w-3xl text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-primary">
            {t("hiw_badge")}
          </p>
          <h1 className="mt-4 text-3xl font-extrabold leading-[1.08] tracking-tight sm:text-4xl md:text-[2.85rem]">
            {t("hiw_title")}
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            {t("hiw_subtitle")}
          </p>
        </EnterReveal>
      </section>

      {/* Steps grid */}
      <section className="relative overflow-hidden border-b border-border/60 px-4 py-14 md:py-24">
        {/* Theme-aware wash — soft in light, deep in dark */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-emerald-50/90 via-background to-background dark:from-emerald-950/35 dark:via-[#070b14] dark:to-background" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_55%_40%_at_50%_0%,hsl(var(--primary)/0.12),transparent_70%)] dark:bg-[radial-gradient(ellipse_55%_40%_at_50%_0%,rgba(34,197,94,0.14),transparent_70%)]" />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.4] dark:opacity-[0.25]"
          style={{
            backgroundImage:
              "radial-gradient(hsl(var(--foreground) / 0.05) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
            maskImage: "radial-gradient(ellipse 70% 55% at 50% 30%, #000 10%, transparent 75%)",
          }}
        />

        <div className="relative mx-auto max-w-6xl">
          <EnterReveal inView y={12} className="mx-auto mb-8 max-w-2xl text-center md:mb-12">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary md:text-xs">
              {t("home_badge_3_steps")}
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground md:text-base">
              {t("how_it_works_desc")}
            </p>
          </EnterReveal>

          {/* Desktop connector */}
          <div className="relative mb-3 hidden md:block" aria-hidden>
            <div className="absolute left-[16.5%] right-[16.5%] top-1/2 h-px -translate-y-1/2 bg-border/80 dark:bg-white/10" />
            <motion.div
              className="absolute left-[16.5%] top-1/2 h-px origin-left -translate-y-1/2 bg-gradient-to-r from-primary via-primary/70 to-primary"
              initial={animate ? { scaleX: 0 } : { scaleX: 1 }}
              whileInView={{ scaleX: 1 }}
              viewport={{ once: true, amount: 0.8 }}
              transition={{ duration: 0.9, ease: EASE, delay: 0.15 }}
              style={{ width: "67%" }}
            />
            <div className="relative grid grid-cols-3">
              {steps.map((s) => (
                <div key={s.n} className="flex justify-center">
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-primary bg-background shadow-[0_0_0_4px_hsl(var(--background))] dark:bg-[#070b14] dark:shadow-[0_0_0_4px_#070b14]" />
                </div>
              ))}
            </div>
          </div>

          <ol className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-3 md:gap-6">
            {steps.map((step, i) => (
              <motion.li
                key={step.n}
                initial={animate ? { opacity: 0, y: 22 } : false}
                whileInView={animate ? { opacity: 1, y: 0 } : undefined}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ delay: 0.08 + i * 0.1, duration: 0.45, ease: EASE }}
                whileHover={animate ? { y: -4 } : undefined}
                className="group relative flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/90 shadow-[0_10px_40px_-28px_rgba(15,23,42,0.35)] backdrop-blur-sm transition-[border-color,box-shadow] duration-300 hover:border-primary/35 hover:shadow-[0_18px_50px_-28px_hsl(var(--primary)/0.35)] dark:border-white/10 dark:bg-white/[0.035] dark:shadow-none dark:hover:border-primary/40"
              >
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />

                {/* Visual stage */}
                <div
                  className={cn(
                    "relative border-b border-border/60 bg-muted/35 px-4 py-3.5 dark:border-white/[0.07] dark:bg-black/25 sm:px-6 sm:py-5",
                    step.kind === "vin"
                      ? "min-h-0 sm:min-h-[12.5rem]"
                      : "min-h-[10.5rem] sm:min-h-[12.5rem]",
                  )}
                >
                  <div className="mb-2 flex items-center justify-between sm:mb-3">
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-primary">
                      {step.n}
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
                      {t(`hiw_step${i + 1}_label`)}
                    </span>
                  </div>
                  {step.kind === "vin" && <VinStage animate={animate} />}
                  {step.kind === "scan" && <ScanStage sources={scanSources} animate={animate} />}
                  {step.kind === "report" && <ReportStage rows={reportRows} animate={animate} />}
                </div>

                {/* Copy */}
                <div className="flex flex-1 flex-col px-4 py-4 sm:px-6 sm:py-6">
                  <h3 className="text-base font-semibold tracking-tight text-foreground sm:text-lg md:text-[1.15rem]">
                    {step.title}
                  </h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground sm:mt-2 sm:text-[14px]">
                    {step.desc}
                  </p>
                </div>
              </motion.li>
            ))}
          </ol>
        </div>
      </section>

      <WhatWeCheckSection autoRotate />

      {/* Trust */}
      <section className="relative overflow-hidden border-b border-border/60 bg-muted/30 px-4 py-12 dark:bg-[#060a12] md:py-16">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.08),transparent)]" />
        <EnterReveal
          inView
          y={10}
          className="relative mx-auto grid max-w-5xl gap-6 sm:grid-cols-3 sm:gap-0"
        >
          {trustStrip.map(({ icon: Icon, label, desc }, i) => (
            <div
              key={label}
              className={cn(
                "flex gap-3.5 rounded-xl border border-border/70 bg-card/80 p-4 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:px-7 dark:border-white/10 dark:bg-white/[0.03] sm:dark:bg-transparent",
                i > 0 && "sm:border-l sm:border-border/70 dark:sm:border-white/10",
              )}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" strokeWidth={2} />
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-foreground">{label}</p>
                <p className="text-[13px] leading-relaxed text-muted-foreground">{desc}</p>
              </div>
            </div>
          ))}
        </EnterReveal>
      </section>

      {/* CTA */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[hsl(142,80%,26%)] via-primary to-[hsl(158,76%,28%)] px-4 py-16 dark:from-[hsl(142,72%,20%)] dark:via-[hsl(142,72%,30%)] dark:to-[hsl(158,70%,24%)] md:py-24">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_80%_50%,rgba(255,255,255,0.12),transparent)]" />
        <div className="absolute inset-0 bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:32px_32px] opacity-[0.04]" />

        <EnterReveal inView y={14} className="relative z-10 mx-auto max-w-2xl space-y-8 text-center">
          <div className="space-y-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/70">
              {t("instant_digital_report")}
            </p>
            <h2 className="text-3xl font-extrabold leading-tight text-white sm:text-4xl md:text-5xl">
              {t("hiw_cta_title")}
            </h2>
            <p className="mx-auto max-w-lg text-sm leading-relaxed text-white/70 sm:text-base">
              {t("hiw_cta_subtitle")}
            </p>
          </div>

          <HeroVinForm
            vin={vin}
            onVinChange={(v) => {
              setVin(v);
              setVinError("");
            }}
            onSubmit={handleCheck}
            error={vinError}
            placeholder={t("vin_placeholder")}
            helpVariant="on-dark"
            className="max-w-xl"
          />

          <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button
              asChild
              variant="outline"
              size="lg"
              className="h-11 border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white"
            >
              <Link href={`/${language}/pricing`}>{t("see_whats_included")}</Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="h-11 border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white"
            >
              <Link href={`/${language}/free-vin-decoder`}>{t("free_decoder_nav_link")}</Link>
            </Button>
          </div>
        </EnterReveal>
      </section>
    </div>
  );
}
