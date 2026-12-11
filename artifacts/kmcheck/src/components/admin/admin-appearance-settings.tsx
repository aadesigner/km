import { Check, Palette } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAdminTheme } from "@/components/admin/admin-theme-provider";
import { ADMIN_THEMES, type AdminThemeId } from "@/lib/admin-theme";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function AdminAppearanceSettings() {
  const { themeId, setThemeId, canChangeTheme } = useAdminTheme();

  return (
    <Card className="border-border/60 shadow-sm overflow-hidden">
      <CardHeader className="pb-3 bg-gradient-to-br from-primary/8 via-transparent to-transparent">
        <CardTitle className="flex items-center gap-2 text-base">
          <Palette className="h-4 w-4 text-primary" />
          Admin theme
        </CardTitle>
        <CardDescription>
          Skins the admin shell only. Editors always use Bloom. Night mode stays on the floating control.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {ADMIN_THEMES.map((theme) => {
            const active = themeId === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                disabled={!canChangeTheme}
                onClick={() => setThemeId(theme.id as AdminThemeId)}
                className={cn(
                  "group relative text-left rounded-2xl border p-3.5 transition-all",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary/50 bg-primary/5 shadow-sm ring-1 ring-primary/25"
                    : "border-border/70 bg-card hover:border-primary/30 hover:bg-muted/30",
                  !canChangeTheme && "opacity-80 cursor-not-allowed",
                )}
              >
                <div className="flex items-center gap-1.5 mb-3">
                  {theme.swatches.map((color) => (
                    <span
                      key={color}
                      className="h-7 flex-1 rounded-lg border border-black/5 shadow-inner"
                      style={{ background: color }}
                    />
                  ))}
                </div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm tracking-tight">{theme.name}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{theme.vibe}</p>
                  </div>
                  {active ? (
                    <span className="shrink-0 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
        {!canChangeTheme ? (
          <p className="text-xs text-muted-foreground">
            Your role is locked to <span className="font-semibold text-foreground">Bloom</span>.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Theme preference is saved in this browser. Editors always see Bloom.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
