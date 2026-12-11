import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { Link } from "wouter";
import { Award, ChevronUp, CreditCard, FileText, HelpCircle, LogOut, Shield, User, X } from "lucide-react";
import { useTranslation } from "@/i18n/context";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { KmcheckLogo } from "@/components/logo";
import { CountryNavMenuGroups } from "@/components/nav-country-menu";
import { dashboardPath } from "@/lib/dashboard-nav";
import { prefetchNavMenuAssets } from "@/lib/nav-assets";
import { cn } from "@/lib/utils";

const MobileMenuToggle = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    open: boolean;
    isDarkNav: boolean;
    label: string;
  }
>(({ open, isDarkNav, label, className, ...props }, ref) => (
  <button
    ref={ref}
    type="button"
    aria-label={label}
    aria-expanded={open}
    className={cn(
      "md:hidden relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full touch-manipulation [-webkit-tap-highlight-color:transparent] transition-colors duration-150 active:scale-95",
      // Sit above the sheet overlay so the X can close without waiting for the arm delay.
      open ? "z-[120] bg-primary/12 text-primary" : "z-auto",
      !open && (isDarkNav
        ? "text-white/85 [@media(hover:hover)]:hover:bg-white/10 [@media(hover:hover)]:hover:text-white"
        : "text-foreground/70 [@media(hover:hover)]:hover:bg-muted/90 [@media(hover:hover)]:hover:text-foreground"),
      className,
    )}
    {...props}
  >
    <span className="relative block h-3.5 w-[17px]" aria-hidden>
      <span
        className={cn(
          "absolute left-0 block h-[1.5px] w-[17px] rounded-full bg-current transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]",
          open ? "top-1/2 -translate-y-1/2 rotate-45" : "top-0",
        )}
      />
      <span
        className={cn(
          "absolute left-0 top-1/2 block h-[1.5px] w-[17px] -translate-y-1/2 rounded-full bg-current transition-opacity duration-75",
          open ? "opacity-0" : "opacity-100",
        )}
      />
      <span
        className={cn(
          "absolute left-0 block h-[1.5px] w-[17px] rounded-full bg-current transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]",
          open ? "top-1/2 -translate-y-1/2 -rotate-45" : "bottom-0",
        )}
      />
    </span>
  </button>
));
MobileMenuToggle.displayName = "MobileMenuToggle";

function MenuLink({
  href,
  active,
  onNavigate,
  children,
}: {
  href: string;
  active?: boolean;
  onNavigate: () => void;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={cn(
        "flex min-h-11 items-center border-b border-border/40 text-[15px] font-medium touch-manipulation",
        active ? "text-primary" : "text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

type NavbarMobileMenuProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  language: string;
  isDarkNav: boolean;
  isOnPage: (seg: string) => boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  isAdmin: boolean;
  user?: {
    name?: string | null;
    email?: string | null;
    avatarUrl?: string | null;
  } | null;
  onLogout: () => void;
};

export function NavbarMobileMenu({
  open,
  onOpenChange,
  language,
  isDarkNav,
  isOnPage,
  isLoaded,
  isSignedIn,
  isAdmin,
  user,
  onLogout,
}: NavbarMobileMenuProps) {
  const { t } = useTranslation();
  const [accountOpen, setAccountOpen] = useState(false);
  const openedByTouchRef = useRef(false);
  const close = () => onOpenChange(false);
  const displayName = user?.name?.trim() || user?.email?.split("@")[0] || "";
  const avatarInitial = displayName?.[0]?.toUpperCase() || <User className="h-3.5 w-3.5" />;

  useEffect(() => {
    if (!open) setAccountOpen(false);
  }, [open]);

  const siteLinks = [
    { href: `/${language}/how-it-works`, seg: "how-it-works" as const, label: t("nav_how_it_works") },
    { href: `/${language}/pricing`, seg: "pricing" as const, label: t("pricing") },
    { href: `/${language}/faq`, seg: "faq" as const, label: t("nav_faq") },
  ];

  return (
    <>
      <MobileMenuToggle
        open={open}
        isDarkNav={isDarkNav}
        label={open ? t("nav_close_menu") : t("nav_open_menu")}
        onPointerDown={(event) => {
          prefetchNavMenuAssets();
          if (event.pointerType === "touch") {
            event.preventDefault();
            openedByTouchRef.current = true;
            onOpenChange(!open);
          }
        }}
        onPointerUp={() => {
          // Clear after the synthetic click window so the next activation is not swallowed.
          window.setTimeout(() => { openedByTouchRef.current = false; }, 320);
        }}
        onPointerCancel={() => { openedByTouchRef.current = false; }}
        onPointerLeave={() => { openedByTouchRef.current = false; }}
        onClick={() => {
          if (openedByTouchRef.current) {
            openedByTouchRef.current = false;
            return;
          }
          onOpenChange(!open);
        }}
      />
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        speed="fast"
        overlayClassName="z-[110]"
        className={cn(
          "z-[110] w-[min(300px,88vw)] gap-0 p-0 flex flex-col overflow-hidden [&>button]:hidden",
          "h-[100dvh] max-h-[100dvh] border-l border-border/60 bg-background shadow-xl shadow-black/15",
        )}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border/50 px-4">
          <Link href={`/${language}`} onClick={close} className="flex items-center">
            <KmcheckLogo className="h-7" syncDecode />
          </Link>
          <button
            type="button"
            onClick={close}
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground active:bg-muted"
            aria-label={t("nav_close_menu")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain [-webkit-overflow-scrolling:touch]">
          <div className="px-4 pt-4 pb-3">
            <Button
              className="mx-auto flex h-11 w-full rounded-xl text-[15px] font-semibold"
              asChild
            >
              <Link href={`/${language}`} onClick={close} className="justify-center">
                {t("check_vin")}
              </Link>
            </Button>
          </div>

          <nav className="px-4" aria-label="Site">
            {siteLinks.map(({ href, seg, label }) => (
              <MenuLink
                key={seg}
                href={href}
                active={isOnPage(seg)}
                onNavigate={close}
              >
                {label}
              </MenuLink>
            ))}
          </nav>

          <div className="px-4 pt-4 pb-3">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {t("nav_country")}
            </p>
            <CountryNavMenuGroups
              language={language}
              layout="grid"
              isActive={(slug) => isOnPage(`cars/${slug}`)}
              onNavigate={close}
            />
          </div>
        </div>

        <div className="shrink-0 border-t border-border/50 px-4 pt-3 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
          {!isLoaded ? (
            <div className="h-16 rounded-xl bg-muted/60 animate-pulse" aria-hidden />
          ) : isSignedIn ? (
            <div className="space-y-2.5">
              <div className={cn("grid gap-2", isAdmin ? "grid-cols-2" : "grid-cols-1")}>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 w-full rounded-lg text-[13px] font-medium justify-center gap-1.5"
                  asChild
                >
                  <Link href={dashboardPath(language)} onClick={close}>
                    <FileText className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    {t("my_reports")}
                  </Link>
                </Button>
                {isAdmin ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 w-full rounded-lg text-[13px] font-medium justify-center gap-1.5"
                    asChild
                  >
                    <Link href="/adminx" onClick={close}>
                      <Shield className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      {t("admin")}
                    </Link>
                  </Button>
                ) : null}
              </div>

              <div className="relative flex items-center gap-2.5 min-w-0">
                <Avatar className="h-9 w-9 shrink-0">
                  <AvatarImage src={user?.avatarUrl ?? undefined} />
                  <AvatarFallback className="bg-primary/10 text-primary text-sm font-bold">
                    {avatarInitial}
                  </AvatarFallback>
                </Avatar>

                <div className="relative min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setAccountOpen((v) => !v)}
                    aria-expanded={accountOpen}
                    aria-haspopup="menu"
                    className={cn(
                      "flex w-full min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-left touch-manipulation",
                      "active:bg-muted/60",
                      accountOpen && "bg-muted/40",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      {user?.name?.trim() ? (
                        <p className="truncate text-sm font-semibold leading-tight">{user.name}</p>
                      ) : null}
                      <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
                    </div>
                    <ChevronUp
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
                        accountOpen ? "rotate-0" : "rotate-180",
                      )}
                      aria-hidden
                    />
                  </button>

                  {accountOpen ? (
                    <div
                      role="menu"
                      className={cn(
                        "absolute bottom-full left-0 right-0 z-20 mb-2 overflow-hidden",
                        "rounded-xl border border-border/70 bg-popover shadow-lg shadow-black/10",
                        "ring-1 ring-black/5 dark:ring-white/10",
                      )}
                    >
                      <div className="p-1">
                        <Link
                          href={dashboardPath(language, "account")}
                          role="menuitem"
                          onClick={() => {
                            setAccountOpen(false);
                            close();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[13px] font-medium text-foreground touch-manipulation active:bg-muted"
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted/70 text-muted-foreground">
                            <User className="h-3.5 w-3.5" />
                          </span>
                          {t("account")}
                        </Link>
                        <Link
                          href={dashboardPath(language, "loyalty")}
                          role="menuitem"
                          onClick={() => {
                            setAccountOpen(false);
                            close();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[13px] font-medium text-foreground touch-manipulation active:bg-muted"
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted/70 text-muted-foreground">
                            <Award className="h-3.5 w-3.5" />
                          </span>
                          {t("loyalty_nav")}
                        </Link>
                        <Link
                          href={`/${language}/purchases`}
                          role="menuitem"
                          onClick={() => {
                            setAccountOpen(false);
                            close();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[13px] font-medium text-foreground touch-manipulation active:bg-muted"
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted/70 text-muted-foreground">
                            <CreditCard className="h-3.5 w-3.5" />
                          </span>
                          {t("purchases_title")}
                        </Link>
                        <Link
                          href={dashboardPath(language, "help")}
                          role="menuitem"
                          onClick={() => {
                            setAccountOpen(false);
                            close();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[13px] font-medium text-foreground touch-manipulation active:bg-muted"
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted/70 text-muted-foreground">
                            <HelpCircle className="h-3.5 w-3.5" />
                          </span>
                          {t("help_title")}
                        </Link>
                      </div>
                      <div className="border-t border-border/50 p-1">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountOpen(false);
                            onLogout();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-[13px] font-medium text-red-600 touch-manipulation active:bg-red-500/10 dark:text-red-400"
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-red-500/10 text-red-600 dark:text-red-400">
                            <LogOut className="h-3.5 w-3.5" />
                          </span>
                          {t("logout")}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                className="h-10 rounded-lg text-sm font-medium"
                asChild
              >
                <Link href={`/${language}/sign-in`} onClick={close} className="justify-center">
                  {t("sign_in")}
                </Link>
              </Button>
              <Button className="h-10 rounded-lg text-sm font-semibold" asChild>
                <Link href={`/${language}/sign-up`} onClick={close} className="justify-center">
                  {t("sign_up")}
                </Link>
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
    </>
  );
}
