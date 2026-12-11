import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger,
} from "@/components/ui/accordion";
import {
  DollarSign, CheckCircle2, XCircle, AlertTriangle, Search, ChevronLeft, ChevronRight,
  CreditCard, Trash2, Copy, Check, ExternalLink, Wallet, Receipt,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import { isFullAdmin } from "@/lib/admin-staff";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

type PaymentMethod = "paypal" | "pok" | "credit" | "free";

type AdminTransaction = {
  id: number;
  userId: string;
  userEmail: string | null;
  userName?: string | null;
  vin: string | null;
  amount: number;
  currency: string;
  status: string;
  kind?: string | null;
  paypalOrderId: string | null;
  pokOrderId?: string | null;
  paymentMethod?: PaymentMethod | null;
  providerOrderId?: string | null;
  couponCode: string | null;
  discountAmount: number | null;
  vinLookupId: number | null;
  createdAt: string;
  estimatedProcessorFee?: number;
  estimatedApiFee?: number;
  estimatedNetProfit?: number;
};

type Summary = {
  totalRevenue: number;
  totalNetRevenue?: number;
  totalProcessorFees?: number;
  totalApiFees?: number;
  totalNetProfit?: number;
  counts: Record<string, number>;
};

type TransactionPage = {
  items: AdminTransaction[];
  total: number;
  page: number;
  limit: number;
  summary: Summary;
};

const STATUS_OPTIONS = ["", "completed", "failed", "refunded", "revoked", "voided"] as const;
const METHOD_OPTIONS = ["", "pok", "paypal", "credit", "free"] as const;

const STATUS_CONFIG: Record<string, {
  label: string;
  variant: "default" | "secondary" | "destructive" | "outline";
  className?: string;
  icon: React.ReactNode;
}> = {
  completed: {
    label: "Completed",
    variant: "default",
    className: "bg-emerald-600 hover:bg-emerald-600 text-white border-0",
    icon: <CheckCircle2 className="h-3 w-3" />,
  },
  failed: {
    label: "Failed",
    variant: "destructive",
    icon: <XCircle className="h-3 w-3" />,
  },
  refunded: {
    label: "Refunded",
    variant: "outline",
    icon: <AlertTriangle className="h-3 w-3" />,
  },
  revoked: {
    label: "Revoked",
    variant: "outline",
    className: "border-orange-400 text-orange-600 dark:text-orange-400",
    icon: <XCircle className="h-3 w-3" />,
  },
  voided: {
    label: "Voided",
    variant: "outline",
    className: "border-muted-foreground/40 text-muted-foreground",
    icon: <Trash2 className="h-3 w-3" />,
  },
};

function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status] ?? { label: status, variant: "outline" as const, icon: null };
  return (
    <Badge variant={cfg.variant} className={cn("inline-flex items-center gap-1 w-fit text-[11px] shrink-0", cfg.className)}>
      {cfg.icon}
      {cfg.label}
    </Badge>
  );
}

function PaymentMethodBadge({ method }: { method: PaymentMethod | null | undefined }) {
  if (method === "pok") {
    return (
      <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-semibold border-violet-400/70 text-violet-700 dark:text-violet-300">
        POK
      </Badge>
    );
  }
  if (method === "paypal") {
    return (
      <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-semibold border-sky-400/70 text-sky-700 dark:text-sky-300">
        PayPal
      </Badge>
    );
  }
  if (method === "credit") {
    return (
      <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-semibold">
        Credit
      </Badge>
    );
  }
  if (method === "free") {
    return (
      <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-semibold">
        Free
      </Badge>
    );
  }
  return <span className="text-muted-foreground">—</span>;
}

function resolvePaymentMethod(tx: AdminTransaction): PaymentMethod | null {
  if (tx.paymentMethod) return tx.paymentMethod;
  if (tx.pokOrderId) return "pok";
  if (tx.paypalOrderId) return "paypal";
  if (tx.kind === "credit_redemption") return "credit";
  if (tx.amount === 0) return "free";
  return "paypal";
}

function resolveProviderOrderId(tx: AdminTransaction): string | null {
  return tx.providerOrderId ?? tx.pokOrderId ?? tx.paypalOrderId ?? null;
}

function fmtAmount(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtMoney(amount: number, currency = "EUR"): string {
  const code = (currency || "EUR").toUpperCase();
  const symbol = code === "EUR" ? "€" : code === "USD" ? "$" : `${code} `;
  return `${symbol}${fmtAmount(amount)}`;
}

function fmtFee(n: number | undefined | null): string {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "€0.00";
  return `€${fmtAmount(v)}`;
}

function formatTxDate(iso: string): { day: string; time: string } {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }),
    time: d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }),
  };
}

function kindLabel(kind: string | null | undefined): string {
  switch (kind) {
    case "credit_pack": return "Credit pack";
    case "credit_redemption": return "Credit redeem";
    case "vin_report": return "VIN report";
    default: return kind ? kind.replace(/_/g, " ") : "Payment";
  }
}

function netProfitFor(tx: AdminTransaction): number | null {
  if (!(tx.status === "completed" || tx.status === "revoked")) return null;
  if (!(Number(tx.amount) > 0)) return null;
  if (Number.isFinite(Number(tx.estimatedNetProfit))) return Number(tx.estimatedNetProfit);
  const pay = Number(tx.estimatedProcessorFee) || 0;
  const api = Number(tx.estimatedApiFee) || 0;
  return Math.max(0, (Number(tx.amount) || 0) - pay - api);
}

function useTransactions(page: number, status: string, search: string, method: string) {
  const params = new URLSearchParams({ page: String(page), limit: "50" });
  if (status) params.set("status", status);
  if (search) params.set("search", search);
  if (method) params.set("method", method);

  return useQuery<TransactionPage>({
    queryKey: ["/api/admin/transactions", page, status, search, method],
    queryFn: async () => {
      const r = await fetch(`${basePath}/api/admin/transactions?${params}`, { credentials: "include" });
      if (!r.ok) throw new Error("Failed to fetch transactions");
      return r.json();
    },
  });
}

function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
      title={label ?? "Copy"}
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        });
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
    </Button>
  );
}

function KpiStrip({
  summary,
  loading,
}: {
  summary?: Summary;
  loading: boolean;
}) {
  const counts = summary?.counts ?? {};
  const net = summary
    ? Number(
        summary.totalNetProfit
          ?? Math.max(
            0,
            summary.totalRevenue
              - (summary.totalProcessorFees ?? 0)
              - (summary.totalApiFees ?? 0),
          ),
      )
    : null;

  const items = [
    {
      label: "Bruto",
      value: summary ? fmtMoney(summary.totalRevenue) : "—",
      hint: summary
        ? `Fees €${fmtAmount(Number(summary.totalProcessorFees ?? 0))} · API €${fmtAmount(Number(summary.totalApiFees ?? 0))}`
        : null,
      icon: <DollarSign className="h-4 w-4" />,
      tone: {
        card: "from-emerald-500/[0.10] via-card to-card border-emerald-500/20",
        bar: "from-emerald-500/80 via-emerald-500 to-emerald-400/40",
        icon: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
        value: "text-emerald-800 dark:text-emerald-300",
        glow: "bg-emerald-500/[0.12]",
      },
    },
    {
      label: "Net profit",
      value: net != null ? fmtMoney(net) : "—",
      hint: "After processor + API",
      icon: <Receipt className="h-4 w-4" />,
      tone: {
        card: "from-primary/[0.10] via-card to-card border-primary/20",
        bar: "from-primary/80 via-primary to-primary/40",
        icon: "bg-primary/15 text-primary border-primary/20",
        value: "text-primary",
        glow: "bg-primary/[0.12]",
      },
    },
    {
      label: "Completed",
      value: loading ? "—" : String(counts.completed ?? 0),
      hint: "Fulfilled payments",
      icon: <CheckCircle2 className="h-4 w-4" />,
      tone: {
        card: "from-sky-500/[0.08] via-card to-card border-sky-500/15",
        bar: "from-sky-500/70 via-sky-500/80 to-sky-400/30",
        icon: "bg-sky-500/12 text-sky-700 dark:text-sky-400 border-sky-500/20",
        value: "text-foreground",
        glow: "bg-sky-500/[0.10]",
      },
    },
    {
      label: "Failed / Revoked",
      value: loading ? "—" : String((counts.failed ?? 0) + (counts.revoked ?? 0)),
      hint: `${counts.failed ?? 0} failed · ${counts.revoked ?? 0} revoked`,
      icon: <XCircle className="h-4 w-4" />,
      tone: {
        card: "from-rose-500/[0.08] via-card to-card border-rose-500/15",
        bar: "from-rose-500/70 via-rose-500/75 to-rose-400/30",
        icon: "bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/20",
        value: "text-rose-700 dark:text-rose-400",
        glow: "bg-rose-500/[0.10]",
      },
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {items.map((item) => (
        <div
          key={item.label}
          className={cn(
            "relative overflow-hidden rounded-2xl border bg-gradient-to-br shadow-sm",
            "dark:shadow-[0_8px_28px_-16px_rgba(0,0,0,0.55)]",
            item.tone.card,
          )}
        >
          <div aria-hidden className={cn("absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r", item.tone.bar)} />
          <div
            aria-hidden
            className={cn("pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full blur-2xl", item.tone.glow)}
          />
          <div className="relative z-[1] p-3.5 sm:p-4 min-w-0">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {item.label}
              </p>
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border shadow-sm",
                  item.tone.icon,
                )}
              >
                {item.icon}
              </span>
            </div>
            {loading ? (
              <Skeleton className="h-8 w-28" />
            ) : (
              <p className={cn("text-2xl sm:text-[1.7rem] font-black tabular-nums tracking-tight truncate leading-none", item.tone.value)}>
                {item.value}
              </p>
            )}
            {item.hint ? (
              <p className="mt-2 text-[11px] text-muted-foreground leading-snug line-clamp-2">
                {item.hint}
              </p>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function FailedTxnCleanup() {
  const queryClient = useQueryClient();
  const [purgeDays, setPurgeDays] = useState(7);
  const [purging, setPurging] = useState(false);
  const [purgeResult, setPurgeResult] = useState<number | null>(null);

  const handlePurge = async () => {
    setPurging(true);
    setPurgeResult(null);
    try {
      const resp = await fetch(`${basePath}/api/admin/transactions/purge-failed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days: purgeDays }),
        credentials: "include",
      });
      const data = await resp.json() as { deleted?: number };
      setPurgeResult(data.deleted ?? 0);
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/transactions"] });
    } catch {
      setPurgeResult(0);
    } finally {
      setPurging(false);
    }
  };

  return (
    <Accordion type="single" collapsible className="rounded-2xl border border-border/70 bg-gradient-to-b from-card to-muted/20 px-4 shadow-sm">
      <AccordionItem value="cleanup" className="border-0">
        <AccordionTrigger className="py-3.5 hover:no-underline">
          <div className="flex items-center gap-2.5 text-sm font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-border/60 bg-muted/60 text-muted-foreground">
              <Trash2 className="h-3.5 w-3.5" />
            </span>
            Failed transaction cleanup
          </div>
        </AccordionTrigger>
        <AccordionContent className="pb-4">
          <p className="text-xs text-muted-foreground mb-3 leading-relaxed">
            Permanently delete failed records older than the selected period. Completed and refunded payments are not affected.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Select value={String(purgeDays)} onValueChange={(v) => { setPurgeDays(Number(v)); setPurgeResult(null); }}>
              <SelectTrigger className="w-full sm:w-[180px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">Older than 1 week</SelectItem>
                <SelectItem value="30">Older than 1 month</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="destructive" size="sm" onClick={handlePurge} disabled={purging} className="gap-1.5">
              <Trash2 className="h-3.5 w-3.5" />
              {purging ? "Purging…" : "Purge failed"}
            </Button>
            {purgeResult !== null && (
              <span className="text-sm text-muted-foreground">
                {purgeResult === 0 ? "Nothing to purge" : `${purgeResult} deleted`}
              </span>
            )}
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5 border-b border-border/50 last:border-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground shrink-0 pt-0.5">
        {label}
      </dt>
      <dd className="text-sm text-right min-w-0 break-all">{children}</dd>
    </div>
  );
}

function TransactionDetailSheet({
  tx,
  open,
  onOpenChange,
  fullAdmin,
  onVoid,
}: {
  tx: AdminTransaction | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fullAdmin: boolean;
  onVoid: (tx: AdminTransaction) => void;
}) {
  if (!tx) return null;
  const method = resolvePaymentMethod(tx);
  const orderId = resolveProviderOrderId(tx);
  const net = netProfitFor(tx);
  const when = formatTxDate(tx.createdAt);
  const pay = Number(tx.estimatedProcessorFee) || 0;
  const api = Number(tx.estimatedApiFee) || 0;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
        <SheetHeader className="space-y-2 text-left pr-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={tx.status} />
            <PaymentMethodBadge method={method} />
          </div>
          <SheetTitle className="text-xl tabular-nums tracking-tight">
            {fmtMoney(tx.amount, tx.currency)}
          </SheetTitle>
          <SheetDescription>
            #{tx.id} · {when.day} · {when.time}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-5">
          <section className="rounded-2xl border border-border/60 bg-gradient-to-b from-muted/35 to-muted/10 px-3.5 py-1 shadow-sm">
            <p className="pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Payment
            </p>
            <dl>
              <DetailRow label="Amount">{fmtMoney(tx.amount, tx.currency)}</DetailRow>
              {tx.discountAmount ? (
                <DetailRow label="Discount">−{fmtMoney(tx.discountAmount, tx.currency)}</DetailRow>
              ) : null}
              {tx.couponCode ? (
                <DetailRow label="Coupon">
                  <span className="font-mono text-xs bg-background px-1.5 py-0.5 rounded border border-border/60">
                    {tx.couponCode}
                  </span>
                </DetailRow>
              ) : null}
              {(tx.status === "completed" || tx.status === "revoked") && Number(tx.amount) > 0 ? (
                <>
                  <DetailRow label="Processor fee">{fmtFee(pay)}</DetailRow>
                  <DetailRow label="API fee">{fmtFee(api)}</DetailRow>
                  <DetailRow label="Net">
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {fmtFee(net)}
                    </span>
                  </DetailRow>
                </>
              ) : null}
              {tx.kind ? <DetailRow label="Kind">{kindLabel(tx.kind)}</DetailRow> : null}
            </dl>
          </section>

          <section className="rounded-2xl border border-border/60 bg-gradient-to-b from-muted/35 to-muted/10 px-3.5 py-1 shadow-sm">
            <p className="pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Customer
            </p>
            <dl>
              <DetailRow label="Name">
                {tx.userName ? (
                  <Link href={`/adminx/users/${tx.userId}`} className="text-primary hover:underline font-medium">
                    {tx.userName}
                  </Link>
                ) : "—"}
              </DetailRow>
              <DetailRow label="Email">
                <div className="flex items-center justify-end gap-1 min-w-0">
                  <Link
                    href={`/adminx/users/${tx.userId}`}
                    className="text-primary hover:underline truncate max-w-[14rem]"
                  >
                    {tx.userEmail ?? tx.userId}
                  </Link>
                  {tx.userEmail ? <CopyButton value={tx.userEmail} label="Copy email" /> : null}
                </div>
              </DetailRow>
              <DetailRow label="VIN">
                {tx.vin ? (
                  <div className="flex items-center justify-end gap-1">
                    <Link
                      href={`/adminx/vin/${encodeURIComponent(tx.vin)}`}
                      className="font-mono text-xs text-primary hover:underline"
                    >
                      {tx.vin}
                    </Link>
                    <CopyButton value={tx.vin} label="Copy VIN" />
                  </div>
                ) : "—"}
              </DetailRow>
              {tx.vinLookupId ? (
                <DetailRow label="Lookup">
                  <span className="font-mono text-xs">#{tx.vinLookupId}</span>
                </DetailRow>
              ) : null}
            </dl>
          </section>

          <section className="rounded-2xl border border-border/60 bg-gradient-to-b from-muted/35 to-muted/10 px-3.5 py-1 shadow-sm">
            <p className="pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Provider
            </p>
            <dl>
              <DetailRow label="Method"><PaymentMethodBadge method={method} /></DetailRow>
              <DetailRow label="Order ID">
                {orderId ? (
                  <div className="flex items-center justify-end gap-1 min-w-0">
                    <span className="font-mono text-[11px] break-all">{orderId}</span>
                    <CopyButton value={orderId} label="Copy order ID" />
                  </div>
                ) : "—"}
              </DetailRow>
            </dl>
          </section>

          {fullAdmin ? (
            <div className="pt-1">
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 px-2.5 text-xs text-destructive border-destructive/30 hover:bg-destructive/10"
                onClick={() => onVoid(tx)}
              >
                <Trash2 className="h-3 w-3" />
                Void
              </Button>
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default function AdminTransactions() {
  const { user: me } = useAuth();
  const fullAdmin = isFullAdmin(me);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [method, setMethod] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<AdminTransaction | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AdminTransaction | null>(null);
  const [deleting, setDeleting] = useState(false);

  const queryClient = useQueryClient();
  const { data, isLoading } = useTransactions(page, status, search, method);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const summary = data?.summary;
  const items = useMemo(
    () => (data?.items ?? []).filter((tx) => tx.status !== "pending"),
    [data?.items],
  );
  const rangeStart = data && data.total > 0 ? (data.page - 1) * data.limit + 1 : 0;
  const rangeEnd = data ? Math.min(data.page * data.limit, data.total) : 0;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearch(searchInput.replace(/\s+/g, ""));
    setPage(1);
  };

  const handleStatusChip = (val: string) => {
    setStatus(val);
    setPage(1);
  };

  const handleMethodChange = (val: string) => {
    setMethod(val === "all" ? "" : val);
    setPage(1);
  };

  const handleDeleteConfirm = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      const r = await fetch(`${basePath}/api/admin/transactions/${confirmDelete.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!r.ok) throw new Error("Delete failed");
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/transactions"] });
      if (selected?.id === confirmDelete.id) setSelected(null);
    } finally {
      setDeleting(false);
      setConfirmDelete(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Transactions</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Payment ledger across all users
            {!isLoading && data ? (
              <span className="text-foreground/80"> · {data.total.toLocaleString()} recorded</span>
            ) : null}
          </p>
        </div>
      </div>

      <KpiStrip summary={summary} loading={isLoading} />

      <Card className="relative overflow-hidden rounded-2xl border-border/70 bg-gradient-to-b from-card to-card/80 shadow-sm dark:shadow-[0_12px_40px_-24px_rgba(0,0,0,0.65)]">
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-primary/60 via-primary to-primary/30"
        />
        <CardHeader className="relative pb-3 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-start gap-3 min-w-0">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary shadow-sm shadow-primary/5">
                <Wallet className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <CardTitle className="text-base tracking-tight">Ledger</CardTitle>
                <CardDescription>
                  {isLoading
                    ? "Loading…"
                    : data && data.total > 0
                      ? `Showing ${rangeStart}–${rangeEnd} of ${data.total.toLocaleString()}`
                      : "No matching transactions"}
                </CardDescription>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-muted/35 border border-border/50 w-fit max-w-full">
            {STATUS_OPTIONS.map((s) => {
              const active = status === s;
              const label = s ? (STATUS_CONFIG[s]?.label ?? s) : "All";
              return (
                <button
                  key={s || "all"}
                  type="button"
                  onClick={() => handleStatusChip(s)}
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    active
                      ? "bg-background text-foreground shadow-sm border border-border/70"
                      : "text-muted-foreground hover:text-foreground border border-transparent",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <form onSubmit={handleSearch} className="flex gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-9 h-9"
                  placeholder="Search name, email, VIN, or order ID…"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </div>
              <Button type="submit" variant="secondary" size="sm" className="h-9 shrink-0">
                Search
              </Button>
            </form>
            <Select value={method || "all"} onValueChange={handleMethodChange}>
              <SelectTrigger className="w-full sm:w-40 h-9">
                <SelectValue placeholder="All methods" />
              </SelectTrigger>
              <SelectContent>
                {METHOD_OPTIONS.map((m) => (
                  <SelectItem key={m || "all"} value={m || "all"}>
                    {m === "pok" ? "POK"
                      : m === "paypal" ? "PayPal"
                        : m === "credit" ? "Credit"
                          : m === "free" ? "Free"
                            : "All methods"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>

        <CardContent className="pt-0 space-y-4">
          <div className="rounded-xl border border-border/60 bg-background/50 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent bg-muted/30">
                  <TableHead className="whitespace-nowrap text-[11px] uppercase tracking-wide">Date</TableHead>
                  <TableHead className="text-[11px] uppercase tracking-wide">User</TableHead>
                  <TableHead className="text-[11px] uppercase tracking-wide">VIN</TableHead>
                  <TableHead className="text-[11px] uppercase tracking-wide">Amount</TableHead>
                  <TableHead className="text-[11px] uppercase tracking-wide">Net</TableHead>
                  <TableHead className="text-[11px] uppercase tracking-wide">Method</TableHead>
                  <TableHead className="text-[11px] uppercase tracking-wide">Status</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 8 }).map((_, i) => (
                    <TableRow key={i}>
                      {Array.from({ length: 8 }).map((_, j) => (
                        <TableCell key={j}><Skeleton className="h-4 w-16" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-14 text-muted-foreground">
                      <div className="flex flex-col items-center gap-2">
                        <CreditCard className="h-8 w-8 opacity-30" />
                        <p className="text-sm">No transactions found</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((tx) => {
                    const methodResolved = resolvePaymentMethod(tx);
                    const net = netProfitFor(tx);
                    const when = formatTxDate(tx.createdAt);
                    return (
                      <TableRow
                        key={tx.id}
                        className="cursor-pointer hover:bg-primary/[0.03] transition-colors"
                        onClick={() => setSelected(tx)}
                      >
                        <TableCell className="whitespace-nowrap">
                          <div className="leading-tight">
                            <p className="text-xs font-medium text-foreground">{when.day}</p>
                            <p className="text-[10px] text-muted-foreground tabular-nums">{when.time}</p>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs max-w-[180px]">
                          {tx.userName ? (
                            <div className="min-w-0">
                              <p className="truncate font-medium">{tx.userName}</p>
                              <p className="truncate text-muted-foreground">{tx.userEmail ?? tx.userId}</p>
                            </div>
                          ) : (
                            <span className="truncate block">{tx.userEmail ?? tx.userId}</span>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-[11px]">
                          {tx.vin ?? <span className="text-muted-foreground">—</span>}
                        </TableCell>
                        <TableCell>
                          <div className="leading-tight">
                            <p className="tabular-nums text-sm font-semibold">
                              {fmtMoney(tx.amount, tx.currency)}
                            </p>
                            {tx.couponCode ? (
                              <span className="inline-block mt-0.5 font-mono text-[10px] text-muted-foreground bg-muted px-1 rounded">
                                {tx.couponCode}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          {net != null ? (
                            <Badge
                              variant="outline"
                              className="text-[10px] px-1.5 py-0 font-semibold border-emerald-500/45 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10"
                            >
                              {fmtFee(net)}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <PaymentMethodBadge method={methodResolved} />
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={tx.status} />
                        </TableCell>
                        <TableCell>
                          {fullAdmin ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDelete(tx);
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : (
                            <ExternalLink className="h-3.5 w-3.5 text-muted-foreground/50" />
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                Page {page} of {totalPages}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {fullAdmin ? <FailedTxnCleanup /> : null}

      <TransactionDetailSheet
        tx={selected}
        open={!!selected}
        onOpenChange={(open) => { if (!open) setSelected(null); }}
        fullAdmin={fullAdmin}
        onVoid={(tx) => setConfirmDelete(tx)}
      />

      <AlertDialog open={!!confirmDelete} onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Void transaction?</AlertDialogTitle>
            <AlertDialogDescription>
              This marks the transaction as voided and hides it from the default list. The record is kept for audit.
              {confirmDelete?.vin && (
                <> The client will no longer see a purchase for VIN <span className="font-mono font-semibold">{confirmDelete.vin}</span>.</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={deleting}
              onClick={handleDeleteConfirm}
            >
              {deleting ? "Voiding…" : "Void"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
