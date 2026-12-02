import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Database, RefreshCw, Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { fetchWorkspaceBootstrap, recheckDatabaseSchema } from "@/lib/saas.functions";
import type { OrganizationMembership, OrgRole, WorkspaceBootstrapData } from "@/lib/saas-types";
import { usePreferences } from "./preferences";

interface SaasContextValue {
  bootstrap: WorkspaceBootstrapData | null;
  loading: boolean;
  error: string | null;
  activeMembership: OrganizationMembership | null;
  activeOrgId: string | null;
  activeRole: OrgRole | null;
  switchOrganization: (orgId: string) => void;
  refreshBootstrap: () => Promise<void>;
}

const SaasContext = createContext<SaasContextValue>({
  bootstrap: null,
  loading: false,
  error: null,
  activeMembership: null,
  activeOrgId: null,
  activeRole: null,
  switchOrganization: () => {},
  refreshBootstrap: async () => {},
});

const ACTIVE_ORG_STORAGE_KEY = "ai_operator_active_org_id";

export function SaasProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [bootstrap, setBootstrap] = useState<WorkspaceBootstrapData | null>(null);
  const [preferredOrgId, setPreferredOrgId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = sessionStorage.getItem(ACTIVE_ORG_STORAGE_KEY);
        if (saved) setPreferredOrgId(saved);
      } catch {
        // Ignore restricted iframe storage
      }
    }
  }, []);

  const refreshBootstrap = useCallback(async () => {
    if (!user) {
      setBootstrap(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWorkspaceBootstrap({
        data: preferredOrgId ? { organizationId: preferredOrgId } : undefined,
      });
      setBootstrap(data);
      if (data.activeOrganizationId && typeof window !== "undefined") {
        try {
          sessionStorage.setItem(ACTIVE_ORG_STORAGE_KEY, data.activeOrganizationId);
        } catch {
          // Ignore storage error
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load workspace data.");
    } finally {
      setLoading(false);
    }
  }, [user, preferredOrgId]);

  useEffect(() => {
    if (!authLoading) {
      void refreshBootstrap();
    }
  }, [authLoading, refreshBootstrap]);

  const switchOrganization = useCallback((orgId: string) => {
    setPreferredOrgId(orgId);
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem(ACTIVE_ORG_STORAGE_KEY, orgId);
      } catch {
        // Ignore
      }
    }
  }, []);

  const activeMembership =
    bootstrap?.memberships.find((m) => m.organization.id === bootstrap.activeOrganizationId) ??
    bootstrap?.memberships[0] ??
    null;

  return (
    <SaasContext.Provider
      value={{
        bootstrap,
        loading,
        error,
        activeMembership,
        activeOrgId: activeMembership?.organization.id ?? null,
        activeRole: activeMembership?.role ?? null,
        switchOrganization,
        refreshBootstrap,
      }}
    >
      {children}
    </SaasContext.Provider>
  );
}

export function useSaas() {
  return useContext(SaasContext);
}

export function DatabaseMigrationBanner() {
  const { bootstrap, refreshBootstrap } = useSaas();
  const { t } = usePreferences();
  const [checking, setChecking] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);

  if (!bootstrap || bootstrap.schema.ready) return null;

  async function handleRecheck() {
    setChecking(true);
    try {
      await recheckDatabaseSchema();
      await refreshBootstrap();
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="notice flex flex-wrap items-start gap-3 border-amber-500/40 bg-amber-500/5">
      <Database size={18} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-bold">
          {t(
            "Supabase SQL migratsiyasi kutilmoqda",
            "Supabase database migrations required",
            "Требуется применить SQL-миграции Supabase",
          )}
        </p>
        <p className="text-xs leading-6 text-muted-foreground">
          {t(
            "AI Operator 2.0 jadvallari (46 ta ko‘p tashkilotli jadval, pgvector RAG, RLS va CRM) loyihangizga qo‘llanishi uchun Supabase SQL Editor orqali supabase/ALL_IN_ONE_MIGRATION.sql faylini ishga tushiring.",
            "Run supabase/ALL_IN_ONE_MIGRATION.sql in your Supabase SQL Editor (or run supabase/deploy.sh) to activate all 46 multi-tenant tables, pgvector RAG, and RLS policies.",
            "Выполните supabase/ALL_IN_ONE_MIGRATION.sql в Supabase SQL Editor (или supabase/deploy.sh), чтобы активировать все 46 таблиц, pgvector RAG и политики RLS.",
          )}
        </p>
        <p className="text-[11px] text-muted-foreground tabular-nums">
          {t("Kutilayotgan jadvallar:", "Missing tables:", "Ожидаемые таблицы:")}{" "}
          {bootstrap.schema.missingTables.length}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void navigator.clipboard.writeText("supabase/ALL_IN_ONE_MIGRATION.sql").then(() => {
              setCopiedPath(true);
              setTimeout(() => setCopiedPath(false), 2000);
            });
          }}
        >
          {copiedPath ? <Check size={14} /> : <Copy size={14} />}
          {copiedPath ? t("Nusxalandi", "Copied", "Скопировано") : "ALL_IN_ONE_MIGRATION.sql"}
        </Button>
        <Button type="button" size="sm" onClick={() => void handleRecheck()} disabled={checking}>
          <RefreshCw size={14} className={checking ? "animate-spin" : ""} />
          {t("Qayta tekshirish", "Recheck DB", "Проверить БД")}
        </Button>
      </div>
    </div>
  );
}
