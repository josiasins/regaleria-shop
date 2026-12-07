import {
  ArrowLeft,
  ArrowClockwise,
  Barcode,
  ChartLineUp,
  CheckCircle,
  ClockCounterClockwise,
  CreditCard,
  DotsSixVertical,
  FileText,
  Gear,
  GlobeHemisphereWest,
  Gift,
  Heart,
  House,
  EnvelopeSimple,
  Keyboard,
  List,
  ListBullets,
  MagnifyingGlass,
  MinusCircle,
  Moon,
  Package,
  PencilSimple,
  PlusCircle,
  Printer,
  Receipt,
  ShoppingBag,
  ShoppingCartSimple,
  SignOut,
  Sparkle,
  SquaresFour,
  Storefront,
  Sun,
  Trash,
  Truck,
  TrendUp,
  Users,
  Wallet
} from "@phosphor-icons/react";
import { clsx } from "clsx";
import { formatCalendarDate, toDateTimeInput as toDateTimeLocal } from "./dates";
import { formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { analyzePurchaseWithOpenAi } from "./aiClient";
import { isCloudCatalogEnabled, subscribeToCloudCatalog } from "./catalogCloud";
import { generateCatalogProductImage } from "./catalogImageCloud";
import { codeAlreadyUsed } from "./catalogCodes";
import { uploadProductImage } from "./fileStorage";
import { generateProductEnrichment } from "./productEnrichmentCloud";
import { createReceiptPdf, formatMoney } from "./receipt";
import { calculatePurchaseTotals, changePurchaseLineDiscount, formatPurchaseAmount, formatPurchaseMoney, parsePurchaseAmount, roundPurchaseMoney } from "./purchaseAmounts";
import { sameOperationalValue } from "./operationalSync";
import { loadCurrentAppRole } from "./securityCloud";
import { StorefrontShop, StorefrontStudio } from "./StorefrontExperience";
import { normalizeProductCommerce } from "./storefrontMerchandising";
import { OnlineOrders } from "./OnlineOrders";
import { subscribeToCloudOrders } from "./commerceCloud";
import { canManageOperationalRecords, canSeeFinancials, flushOperationalState, receiveCloudProducts, receiveCloudOrders, resetOperationalSession, salePaidAmount, salePaymentEntries, salePaymentStatus, useStore } from "./store";
import { isCloudOperationsEnabled } from "./operationalCloud";
import { isSupabaseConfigured, supabase } from "./supabaseClient";
import type { CapitalEntryType, CashShiftAuditUpdateInput, Customer, Expense, ImportProductRow, OperationAuditEntry, PaymentMethod, Product, ProductUpdateInput, PurchaseDocumentType, PurchaseLine, PurchaseReceipt, Role, SaleAuditUpdateInput, SaleLine, SalePaymentStatus, StockMovementType, Supplier } from "./types";
import type { Session } from "@supabase/supabase-js";

const sections = [
  { id: "panel", label: "Panel", icon: ChartLineUp },
  { id: "ventas", label: "Ventas", icon: ShoppingCartSimple },
  { id: "pedidos", label: "Pedidos online", icon: GlobeHemisphereWest },
  { id: "stock", label: "Productos y stock", icon: Package },
  { id: "compras", label: "Compras", icon: Truck },
  { id: "clientes", label: "Clientes", icon: Users },
  { id: "proveedores", label: "Proveedores", icon: Truck },
  { id: "presupuestos", label: "Presupuestos", icon: FileText },
  { id: "pagos", label: "Transferencias", icon: CreditCard },
  { id: "gastos", label: "Gastos", icon: Wallet },
  { id: "tesoreria", label: "Tesoreria", icon: Receipt },
  { id: "capital", label: "Capital", icon: TrendUp },
  { id: "catalogo", label: "Catalogo", icon: Storefront },
  { id: "web", label: "Web publica", icon: GlobeHemisphereWest },
  { id: "reportes", label: "Reportes", icon: ChartLineUp },
  { id: "sistema", label: "Configuracion", icon: Gear }
] as const;

type Section = (typeof sections)[number]["id"];
type StockPage = "control" | "alta" | "movimiento" | "variante" | "importacion" | "historial";
type SalesPage = "mostrador" | "cobros" | "turnos" | "recientes" | "auditoria" | "ayuda";
type PurchasePage = "factura" | "precarga" | "recientes" | "editar" | "eliminadas" | "historial" | "cuentas" | "pago";
type PurchaseVatInputMode = "con_iva" | "sin_iva";
type PurchaseReceiptView = "lista" | "comprobantes";
type PurchasePaymentState = "pagada" | "parcial" | "pendiente";
type ContactPage = "lista" | "nuevo" | "editar" | "eliminados" | "historial";
type QuotePage = "nuevo" | "lista";
type TransferPage = "cargar" | "comprobantes";
type ExpensePage = "cargar" | "recientes" | "editar" | "eliminados" | "historial" | "resumen" | "cierre";
type SettingsPage = "roles" | "operativa" | "categorias" | "sincronizacion" | "atajos";
type InterfaceTheme = "dia" | "noche";

const stockMovementLabels: Record<StockMovementType, string> = {
  ingreso: "Ingreso",
  venta: "Venta",
  ajuste: "Ajuste",
  devolucion: "Devolucion",
  perdida_rotura: "Perdida o rotura"
};

const sectionGroups: { title: string; ids: Section[] }[] = [
  { title: "Operacion", ids: ["panel", "ventas", "pedidos", "stock", "compras"] },
  { title: "Personas", ids: ["clientes", "proveedores"] },
  { title: "Finanzas", ids: ["presupuestos", "pagos", "gastos", "tesoreria", "capital"] },
  { title: "Catalogo y web", ids: ["catalogo", "web"] },
  { title: "Analisis", ids: ["reportes"] },
  { title: "Configuracion", ids: ["sistema"] }
];

const roleLabels: Record<Role, string> = {
  dueno: "Dueño",
  administrador: "Administrador",
  encargado: "Encargado",
  cajero: "Cajero"
};

const paymentMethodLabels: Record<PaymentMethod, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  otro: "Otro"
};

function fromDateTimeLocal(value: string, fallback: string) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

function toDateInputValue(value = new Date()) {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function BrandMark({ className = "brand-mark", label = "Regaleria Shop", src = "/brand/regaleria-shop-gift-mark.svg" }: { className?: string; label?: string; src?: string }) {
  return <img className={className} src={src} alt={label} />;
}

const allSectionIds = sections.map((section) => section.id);
const themeStorageKey = "regaleria-interface-theme";
const internalSectionStorageKey = "regaleria-internal-section";
const purchaseDraftStorageKey = "regaleria-purchase-draft-v1";

type PurchaseDraft = {
  purchasePage: "factura" | "precarga";
  documentType: PurchaseDocumentType;
  documentNumber: string;
  purchaseDate: string;
  purchaseProductQuery: string;
  supplierChoice: string;
  newSupplierName: string;
  variantId: string;
  quantity: number;
  unitCost: number;
  vatInputMode: PurchaseVatInputMode;
  vatRate: number;
  shippingCost: number;
  shippingNote: string;
  discountAmount: number;
  discountReason: string;
  totalAdjustment: number;
  lines: PurchaseLine[];
  aiExpected: string;
  aiSource: string;
  aiFileName: string;
  aiDraftLines: PurchaseLine[];
};

function getInitialInterfaceTheme(): InterfaceTheme {
  if (typeof window === "undefined") return "dia";
  try {
    return window.localStorage.getItem(themeStorageKey) === "noche" ? "noche" : "dia";
  } catch {
    return "dia";
  }
}

function getInitialSection(): Section {
  if (typeof window === "undefined") return "panel";
  try {
    const saved = window.localStorage.getItem(internalSectionStorageKey);
    return allSectionIds.includes(saved as Section) ? saved as Section : "panel";
  } catch {
    return "panel";
  }
}

function loadPurchaseDraft(): PurchaseDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(purchaseDraftStorageKey);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Partial<PurchaseDraft>;
    if (!draft.documentType || !draft.purchaseDate) return null;
    return {
      purchasePage: draft.purchasePage === "precarga" ? "precarga" : "factura",
      documentType: draft.documentType,
      documentNumber: draft.documentNumber ?? "",
      purchaseDate: draft.purchaseDate,
      purchaseProductQuery: draft.purchaseProductQuery ?? "",
      supplierChoice: draft.supplierChoice ?? "nuevo",
      newSupplierName: draft.newSupplierName ?? "",
      variantId: draft.variantId ?? "",
      quantity: Math.max(draft.quantity ?? 1, 1),
      unitCost: Math.max(draft.unitCost ?? 0, 0),
      vatInputMode: draft.vatInputMode === "sin_iva" ? "sin_iva" : "con_iva",
      vatRate: [0, 10.5, 21, 27].includes(draft.vatRate ?? 21) ? draft.vatRate ?? 21 : 21,
      shippingCost: Math.max(draft.shippingCost ?? 0, 0),
      shippingNote: draft.shippingNote ?? "",
      discountAmount: draft.discountAmount ?? 0,
      discountReason: draft.discountReason ?? "",
      totalAdjustment: draft.totalAdjustment ?? 0,
      lines: Array.isArray(draft.lines) ? draft.lines : [],
      aiExpected: draft.aiExpected ?? "",
      aiSource: draft.aiSource ?? "",
      aiFileName: draft.aiFileName ?? "",
      aiDraftLines: Array.isArray(draft.aiDraftLines) ? draft.aiDraftLines : []
    };
  } catch {
    return null;
  }
}

function savePurchaseDraft(draft: PurchaseDraft) {
  try {
    window.localStorage.setItem(purchaseDraftStorageKey, JSON.stringify(draft));
  } catch {
    // Si el navegador no permite almacenamiento, la compra sigue funcionando.
  }
}

function clearPurchaseDraft() {
  try {
    window.localStorage.removeItem(purchaseDraftStorageKey);
  } catch {
    // Nada que limpiar si el navegador bloqueo el almacenamiento local.
  }
}

export function App() {
  if (isPublicWebsite()) return <PublicSite />;

  return (
    <AuthGate>
      <InternalApp />
    </AuthGate>
  );
}

function useCatalogSync() {
  const initializeCatalog = useStore((state) => state.initializeCatalog);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const refresh = useCallback(async () => {
    await initializeCatalog();
    setUpdateAvailable(false);
  }, [initializeCatalog]);

  useEffect(() => {
    if (!isCloudCatalogEnabled()) return;
    void refresh();
    const unsubscribeCatalog = subscribeToCloudCatalog((products) => {
      receiveCloudProducts(products);
    });
    let wasHidden = document.visibilityState === "hidden";
    const notifyWhenReturning = () => {
      if (document.visibilityState === "hidden") {
        wasHidden = true;
        return;
      }
      if (wasHidden) setUpdateAvailable(true);
      wasHidden = false;
    };
    document.addEventListener("visibilitychange", notifyWhenReturning);
    return () => {
      document.removeEventListener("visibilitychange", notifyWhenReturning);
      unsubscribeCatalog();
    };
  }, [refresh]);

  return { updateAvailable, refresh };
}

function isPublicWebsite() {
  const hostname = window.location.hostname.toLowerCase();
  const publicDomain = String(import.meta.env.VITE_PUBLIC_DOMAIN || "regaleriashop.com").toLowerCase();
  return hostname === publicDomain || hostname === `www.${publicDomain}` || new URLSearchParams(window.location.search).get("preview") === "public";
}

function shouldRequireInternalLogin() {
  return import.meta.env.MODE !== "test";
}

function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [appRole, setAppRole] = useState<Role | null>(null);
  const [isLoading, setIsLoading] = useState(shouldRequireInternalLogin());
  const observedUserId = useRef<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const requiresLogin = shouldRequireInternalLogin();
  const sessionUserId = session?.user.id ?? null;
  const setRole = useStore((state) => state.setRole);

  useEffect(() => {
    if (!requiresLogin || !supabase) {
      setIsLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      observedUserId.current = data.session?.user.id ?? null;
      setSession(data.session);
      setIsLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const nextUserId = nextSession?.user.id ?? null;
      if (observedUserId.current !== nextUserId) {
        resetOperationalSession();
        setAppRole(null);
      }
      observedUserId.current = nextUserId;
      setSession(nextSession);
    });
    return () => data.subscription.unsubscribe();
  }, [requiresLogin]);

  useEffect(() => {
    if (!requiresLogin || !sessionUserId) return;
    let alive = true;
    setIsLoading(true);
    loadCurrentAppRole().then((role) => {
      if (!alive) return;
      setAppRole(role);
      if (role) setRole(role);
      setIsLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [requiresLogin, sessionUserId, setRole]);

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setMessage("Ingresando...");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setMessage(error ? "Email o contraseña incorrectos." : "");
  };

  const signInWithGoogle = async () => {
    if (!supabase) return;
    setMessage("Abriendo Google...");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin,
        queryParams: {
          prompt: "select_account"
        }
      }
    });
    if (error) setMessage("Google todavia no esta configurado en Supabase.");
  };

  const signOut = async () => {
    await supabase?.auth.signOut({ scope: "local" });
  };

  if (!requiresLogin) return <>{children}</>;

  if (!isSupabaseConfigured) {
    return (
      <main className="auth-screen">
        <section className="auth-card">
          <BrandMark />
          <h1>Sistema interno</h1>
          <p>Falta configurar Supabase para activar el ingreso seguro.</p>
        </section>
      </main>
    );
  }

  if (isLoading) {
    return (
      <main className="auth-screen">
        <section className="auth-card">
          <BrandMark />
          <h1>Sistema interno</h1>
          <p>Verificando acceso...</p>
        </section>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="auth-screen">
        <form className="auth-card" onSubmit={signIn}>
          <BrandMark />
          <span>Regaleria Shop</span>
          <h1>Sistema interno</h1>
          <p>Ingresá con una cuenta autorizada del negocio.</p>
          <button className="google-action" type="button" onClick={signInWithGoogle}>
            <GlobeHemisphereWest size={19} />
            Ingresar con Google
          </button>
          <div className="auth-divider"><span>o con email</span></div>
          <label>
            Email
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
          </label>
          <label>
            Contraseña
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
          </label>
          <button className="primary-action full" type="submit">Ingresar</button>
          {message && <strong className="auth-message">{message}</strong>}
        </form>
      </main>
    );
  }

  if (!appRole) {
    return (
      <main className="auth-screen">
        <section className="auth-card">
          <BrandMark />
          <span>Regaleria Shop</span>
          <h1>Cuenta no autorizada</h1>
          <p>El sistema interno solo acepta cuentas habilitadas por el dueño.</p>
          <strong className="auth-message">{session.user.email || "Cuenta sin email"}</strong>
          <button className="primary-action full" type="button" onClick={signOut}>Salir y elegir otra cuenta</button>
        </section>
      </main>
    );
  }

  return (
    <>
      <button className="auth-session-button" type="button" onClick={signOut} title="Cerrar sesion" aria-label="Cerrar sesion">
        <SignOut size={18} weight="bold" />
        <span>Salir</span>
      </button>
      {children}
    </>
  );
}

function PublicSite() {
  useCatalogSync();

  return (
    <main className="public-site">
      <StorefrontShop />
    </main>
  );
}

function InternalApp() {
  const { updateAvailable, refresh } = useCatalogSync();
  useEffect(() => {
    document.title = "Regaleria | Gestión";
  }, []);

  useEffect(() => subscribeToCloudOrders((onlineOrders) => {
    receiveCloudOrders(onlineOrders);
  }), []);

  const [section, setSection] = useState<Section>(getInitialSection);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [interfaceTheme, setInterfaceTheme] = useState<InterfaceTheme>(getInitialInterfaceTheme);
  const role = useStore((state) => state.activeRole);
  const operationsLoaded = useStore((state) => state.operationsLoaded);
  const persistenceStatus = useStore((state) => state.persistenceStatus);
  const persistenceMessage = useStore((state) => state.persistenceMessage);
  const setRole = useStore((state) => state.setRole);
  const rolePermissions = useStore((state) => state.rolePermissions);
  const canSwitchRolesForTest = import.meta.env.MODE === "test";
  const allowedSections = rolePermissions[role].filter((id): id is Section => allSectionIds.includes(id as Section) && ((id !== "capital" && id !== "tesoreria") || role === "dueno"));

  const navigate = (nextSection: Section) => {
    setSection(nextSection);
    setIsMobileNavOpen(false);
    if (nextSection !== "catalogo") setEditingProductId(null);
  };
  const toggleGroup = (title: string) => {
    setCollapsedGroups((current) => ({ ...current, [title]: !current[title] }));
  };
  const toggleInterfaceTheme = () => {
    setInterfaceTheme((current) => (current === "noche" ? "dia" : "noche"));
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "F2" && allowedSections.includes("ventas")) {
        event.preventDefault();
        navigate("ventas");
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.getElementById("global-search")?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [allowedSections]);

  useEffect(() => {
    if (!allowedSections.includes(section)) setSection("panel");
  }, [allowedSections, section]);

  useEffect(() => {
    try {
      window.localStorage.setItem(themeStorageKey, interfaceTheme);
    } catch {
      // La preferencia visual es local; si el navegador la bloquea, la app sigue funcionando.
    }
  }, [interfaceTheme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(internalSectionStorageKey, section);
    } catch {
      // La ubicacion es una preferencia local; no bloquea el uso del sistema.
    }
  }, [section]);

  return (
    !operationsLoaded && isCloudOperationsEnabled() ? (
      <main className="auth-screen"><section className="auth-card">
        <BrandMark /><h1>Datos del negocio</h1>
        <p role="status">{persistenceMessage || "Cargando los datos guardados…"}</p>
        {persistenceStatus !== "loading" && <button className="primary-action" onClick={() => void refresh()}>Reintentar carga segura</button>}
        <p>Las operaciones se habilitan cuando la base confirma la lectura.</p><PersistenceNotice />
      </section></main>
    ) : <div className={clsx("app-shell", interfaceTheme === "noche" && "theme-night")}>
      <button className="mobile-menu-button" onClick={() => setIsMobileNavOpen(true)} aria-label="Abrir menu">
        <span className="mobile-menu-trigger" aria-hidden="true">
          <List size={22} weight="regular" />
        </span>
        <BrandMark className="mobile-menu-logo" label="" />
        <span className="mobile-menu-balance" aria-hidden="true" />
      </button>
      {isMobileNavOpen && <button className="mobile-nav-backdrop" onClick={() => setIsMobileNavOpen(false)} aria-label="Cerrar menu" />}
      <aside className={clsx("sidebar", isMobileNavOpen && "open")}>
        <div className="brand-lockup">
          <BrandMark className="sidebar-brand-symbol" label="" />
          <button className="mobile-menu-close" onClick={() => setIsMobileNavOpen(false)} aria-label="Cerrar menu">
            <MinusCircle size={20} />
          </button>
        </div>
        <nav>
          {sectionGroups.map((group) => {
            const items = group.ids.map((id) => sections.find((item) => item.id === id)).filter((item): item is (typeof sections)[number] => Boolean(item && allowedSections.includes(item.id)));
            if (!items.length) return null;
            const isCollapsed = Boolean(collapsedGroups[group.title]);
            return (
              <div className={clsx("nav-group", isCollapsed && "collapsed")} key={group.title}>
                <button
                  className="nav-group-toggle"
                  onClick={() => toggleGroup(group.title)}
                  aria-expanded={!isCollapsed}
                  aria-label={isCollapsed ? "Expandir grupo" : "Comprimir grupo"}
                  title={`${isCollapsed ? "Expandir" : "Comprimir"} ${group.title}`}
                >
                  <span>{group.title}</span>
                  {isCollapsed ? <PlusCircle size={15} /> : <MinusCircle size={15} />}
                </button>
                {!isCollapsed && (
                  <div className="nav-group-items">
                    {items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button key={item.id} className={clsx("nav-item", section === item.id && "active")} onClick={() => navigate(item.id)}>
                          <Icon size={20} weight="duotone" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="role-box">
          <label>
            Rol de la cuenta
            <select value={role} disabled={!canSwitchRolesForTest} onChange={(event) => setRole(event.target.value as typeof role)}>
              <option value="dueno">Dueño</option>
              <option value="administrador">Administrador</option>
              <option value="encargado">Encargado</option>
              <option value="cajero">Cajero</option>
            </select>
          </label>
          <span>{roleLabels[role]}</span>
        </div>
      </aside>
      <main>
        <Header section={section} onNavigate={navigate} allowedSections={allowedSections} interfaceTheme={interfaceTheme} onToggleTheme={toggleInterfaceTheme} updateAvailable={updateAvailable} onRefresh={refresh} />
        <PersistenceNotice />
        {section === "panel" && <Dashboard />}
        {section === "ventas" && <Sales />}
        {section === "pedidos" && <OnlineOrders />}
        {section === "stock" && <Stock onEditProduct={(productId) => {
          setEditingProductId(productId);
          navigate("catalogo");
        }} />}
        {section === "compras" && <Purchases />}
        {section === "clientes" && <Customers />}
        {section === "proveedores" && <Suppliers />}
        {section === "presupuestos" && <Quotes />}
        {section === "pagos" && <Transfers />}
        {section === "gastos" && <Expenses />}
        {section === "tesoreria" && <Treasury />}
        {section === "capital" && <Capital />}
        {section === "catalogo" && <Catalog editingProductId={editingProductId} onEditProduct={setEditingProductId} onBack={() => setEditingProductId(null)} />}
        {section === "web" && <StorefrontStudio />}
        {section === "reportes" && <Reports />}
        {section === "sistema" && <System />}
      </main>
    </div>
  );
}

function Header({
  section,
  onNavigate,
  allowedSections,
  interfaceTheme,
  onToggleTheme,
  updateAvailable,
  onRefresh
}: {
  section: Section;
  onNavigate: (section: Section) => void;
  allowedSections: Section[];
  interfaceTheme: InterfaceTheme;
  onToggleTheme: () => void;
  updateAvailable: boolean;
  onRefresh: () => Promise<void>;
}) {
  const { products, customers, suppliers, sales, onlineOrders } = useStore();
  const persistenceStatus = useStore((state) => state.persistenceStatus);
  const activeSales = sales.filter((sale) => !sale.deletedAt);
  const [search, setSearch] = useState("");
  const pending = useStore((state) =>
    [
      ...state.products,
      ...state.sales,
      ...state.quotes,
      ...state.transfers,
      ...state.expenses.filter((expense) => !expense.deletedAt),
      ...state.movements,
      ...state.onlineOrders,
      ...state.purchaseReceipts,
      ...state.capitalEntries.filter((entry) => !entry.deletedAt),
      ...state.customers,
      ...state.suppliers.filter((supplier) => !supplier.deletedAt),
      ...state.cashShifts
    ].filter((item) => item.syncStatus !== "sincronizado").length
  );
  const title = sections.find((item) => item.id === section)?.label ?? "Panel";
  const searchResults = search.trim()
    ? [
        ...products.flatMap((product) => product.variants.map((variant) => ({
          label: `${product.name} · ${variant.name}`,
          meta: `${variant.sku || variant.barcode || "Sin codigo"} · ${product.description || product.category}`,
          search: productVariantSearchText(product, variant),
          section: "catalogo" as Section
        }))),
        ...customers.map((customer) => ({ label: customer.name, meta: "Cliente", section: "clientes" as Section })),
        ...suppliers.filter((supplier) => !supplier.deletedAt).map((supplier) => ({ label: supplier.name, meta: "Proveedor", section: "proveedores" as Section })),
        ...activeSales.map((sale) => ({ label: sale.receiptNumber, meta: sale.customerName ?? "Venta", section: "ventas" as Section })),
        ...onlineOrders.map((order) => ({ label: order.number, meta: `${order.customerName} · Pedido web`, section: "pedidos" as Section }))
      ]
        .filter((item) => allowedSections.includes(item.section))
        .filter((item) => `${item.label} ${item.meta} ${"search" in item ? item.search : ""}`.toLowerCase().includes(search.trim().toLowerCase()))
        .slice(0, 6)
    : [];
  return (
    <header className="topbar">
      <div>
        <p>Plataforma online preparada para offline parcial</p>
        <h1>{title}</h1>
      </div>
      <div className="topbar-actions">
        <label className="global-search">
          <MagnifyingGlass size={17} />
          <input id="global-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar producto, codigo, cliente, proveedor o venta" />
          {searchResults.length > 0 && (
            <div className="global-results">
              {searchResults.map((item) => (
                <button key={`${item.section}-${item.label}`} onClick={() => {
                  onNavigate(item.section);
                  setSearch("");
                }}>
                  <strong>{item.label}</strong>
                  <span>{item.meta}</span>
                </button>
              ))}
            </div>
          )}
        </label>
        <button className="theme-toggle" type="button" onClick={onToggleTheme} aria-label={interfaceTheme === "noche" ? "Activar modo dia" : "Activar modo noche"} title={interfaceTheme === "noche" ? "Modo dia" : "Modo noche"}>
          {interfaceTheme === "noche" ? <Sun size={18} weight="duotone" /> : <Moon size={18} weight="duotone" />}
          <span>{interfaceTheme === "noche" ? "Dia" : "Noche"}</span>
        </button>
        <button className={clsx("sync-pill", pending ? "syncing" : updateAvailable ? "update-available" : "synced")} onClick={() => void onRefresh()} title={updateAvailable ? "Revisar actualizaciones sin salir de esta pantalla" : "Revisar datos ahora"}>
          <ArrowClockwise size={18} />
          {persistenceStatus === "error" ? "Guardado sin confirmar" : persistenceStatus === "conflict" ? "Revisar conflicto" : persistenceStatus === "saving" ? "Confirmando guardado" : pending ? `Sincronizando ${pending} cambio${pending === 1 ? "" : "s"}` : updateAvailable ? "Revisar actualizaciones" : "Todo actualizado"}
        </button>
      </div>
    </header>
  );
}

function PersistenceNotice() {
  const status = useStore((state) => state.persistenceStatus);
  const message = useStore((state) => state.persistenceMessage);
  const recovery = useStore((state) => state.recoveryAvailable);
  const role = useStore((state) => state.activeRole);
  const download = async (legacy = false) => {
    const { data } = await supabase!.auth.getSession();
    const key = legacy ? "regaleria-operational-safety-backup" : `regaleria-operations-v2:${data.session?.user.id}`;
    const raw = window.localStorage.getItem(key);
    if (!raw) return;
    const url = URL.createObjectURL(new Blob([raw], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = `regaleria-cambios-conservados-${new Date().toISOString().slice(0,10)}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  if (!isCloudOperationsEnabled()) return null;
  return <>
    {status !== "ready" && status !== "loading" && <div className="persistence-notice" role={status === "error" || status === "conflict" ? "alert" : "status"}>
      <span>{message}</span>
      {status !== "saving" && <button className="secondary-action" onClick={() => void flushOperationalState()}>Reintentar guardado</button>}
      <button className="secondary-action" onClick={() => void download()}>Descargar cambios pendientes</button>
    </div>}
    {recovery && role === "dueno" && <div className="persistence-notice" role="status"><span>Hay una copia antigua conservada para revisión. La base actual se mantiene como referencia.</span><button className="secondary-action" onClick={() => void download(true)}>Descargar copia antigua</button><button className="secondary-action" onClick={() => useStore.setState({ recoveryAvailable: false })}>Ocultar aviso</button></div>}
  </>;
}

function Dashboard() {
  const { sales, expenses, products, transfers, onlineOrders, activeRole } = useStore();
  const activeSales = sales.filter((sale) => !sale.deletedAt);
  const totalSales = activeSales.reduce((sum, sale) => sum + sale.total, 0);
  const totalMargin = activeSales.reduce((sum, sale) => sum + sale.margin, 0);
  const totalExpenses = expenses.filter((expense) => !expense.deletedAt).reduce((sum, expense) => sum + expense.amount, 0);
  const lowStock = products.flatMap((product) => product.variants.filter((variant) => variant.stock <= variant.lowStockAt).map((variant) => `${product.name} (${variant.name})`));
  const pendingTransfers = transfers.filter((transfer) => transfer.status === "pendiente");
  const activeOnlineOrders = onlineOrders.filter((order) => order.status !== "cancelado");
  const pendingOnlineOrders = activeOnlineOrders.filter((order) => order.status !== "entregado");
  const onlineSales = activeOnlineOrders.reduce((sum, order) => sum + order.total, 0);

  return (
    <section className="workspace">
      <div className="metric-grid">
        <Metric label="Ventas del periodo" value={formatMoney(totalSales)} icon={<Receipt size={24} />} />
        <Metric label="Margen estimado" value={canSeeFinancials(activeRole) ? formatMoney(totalMargin) : "Restringido"} icon={<TrendUp size={24} />} />
        <Metric label="Gastos cargados" value={canSeeFinancials(activeRole) ? formatMoney(totalExpenses) : "Restringido"} icon={<Wallet size={24} />} />
        <Metric label="Transferencias pendientes" value={String(pendingTransfers.length)} icon={<CreditCard size={24} />} />
        <Metric label="Pedidos web activos" value={String(pendingOnlineOrders.length)} icon={<GlobeHemisphereWest size={24} />} />
        <Metric label="Ventas online" value={formatMoney(onlineSales)} icon={<ShoppingBag size={24} />} />
      </div>
      <div className="split">
        <Panel title="Decisiones sugeridas">
          <Decision tone="urgent" title="Reponer stock critico" text={lowStock.length ? lowStock.slice(0, 3).join(", ") : "No hay productos bajo minimo."} />
          <Decision tone="calm" title="Confirmar transferencias" text={`${pendingTransfers.length} comprobante(s) necesitan revision antes de cerrar caja.`} />
          <Decision tone="growth" title="Preparar catalogo online" text={`${products.filter((product) => product.publishable).length} productos ya estan marcados como publicables.`} />
        </Panel>
        <Panel title="Ultimas ventas">
          <DataList
            items={activeSales.slice(0, 5).map((sale) => ({
              title: sale.receiptNumber,
              meta: sale.customerName ?? sale.type,
              value: formatMoney(sale.total)
            }))}
          />
        </Panel>
      </div>
    </section>
  );
}

function Sales() {
  const products = useStore((state) => state.products);
  const customers = useStore((state) => state.customers);
  const sales = useStore((state) => state.sales);
  const storedCashShifts = useStore((state) => state.cashShifts);
  const cashShifts = useMemo(() => storedCashShifts.filter((shift) => !shift.deletedAt), [storedCashShifts]);
  const salesAuditEntries = useStore((state) => state.salesAuditEntries);
  const activeRole = useStore((state) => state.activeRole);
  const rolePermissions = useStore((state) => state.rolePermissions);
  const addDetailedSale = useStore((state) => state.addDetailedSale);
  const addSalePayment = useStore((state) => state.addSalePayment);
  const openCashShift = useStore((state) => state.openCashShift);
  const closeCashShift = useStore((state) => state.closeCashShift);
  const updateSaleWithAudit = useStore((state) => state.updateSaleWithAudit);
  const deleteSaleWithAudit = useStore((state) => state.deleteSaleWithAudit);
  const restoreSaleWithAudit = useStore((state) => state.restoreSaleWithAudit);
  const updateShiftWithAudit = useStore((state) => state.updateShiftWithAudit);
  const deleteShiftWithAudit = useStore((state) => state.deleteShiftWithAudit);
  const restoreShiftWithAudit = useStore((state) => state.restoreShiftWithAudit);
  const canDiscount = rolePermissions[activeRole].includes("descuentos");
  const isOwner = activeRole === "dueno";
  const [salesPage, setSalesPage] = useState<SalesPage>("mostrador");
  const [initialCash, setInitialCash] = useState(0);
  const [shiftNote, setShiftNote] = useState("");
  const [declaredClosingCash, setDeclaredClosingCash] = useState(0);
  const [closingNote, setClosingNote] = useState("");
  const [customerChoice, setCustomerChoice] = useState("consumidor_final");
  const [newCustomerName, setNewCustomerName] = useState("");
  const [detailDiscount, setDetailDiscount] = useState(0);
  const [detailPayment, setDetailPayment] = useState<PaymentMethod>("efectivo");
  const [detailPaymentStatus, setDetailPaymentStatus] = useState<SalePaymentStatus>("pagada");
  const [detailInitialPayment, setDetailInitialPayment] = useState(0);
  const [detailNote, setDetailNote] = useState("");
  const [detailLines, setDetailLines] = useState<SaleLine[]>([]);
  const [salesProductQuery, setSalesProductQuery] = useState("");
  const [salesCategory, setSalesCategory] = useState("todas");
  const [pendingSaleId, setPendingSaleId] = useState("");
  const [pendingPaymentAmount, setPendingPaymentAmount] = useState(0);
  const [pendingPaymentMethod, setPendingPaymentMethod] = useState<PaymentMethod>("efectivo");
  const [pendingPaymentNote, setPendingPaymentNote] = useState("");
  const [paymentMessage, setPaymentMessage] = useState("");
  const [auditSaleId, setAuditSaleId] = useState(sales[0]?.id ?? "");
  const [auditShiftId, setAuditShiftId] = useState(cashShifts[0]?.id ?? "");
  const [saleAuditDraft, setSaleAuditDraft] = useState<SaleAuditUpdateInput>({
    customerName: "",
    discount: 0,
    paymentMethod: "efectivo",
    internalNote: "",
    createdAt: ""
  });
  const [shiftAuditDraft, setShiftAuditDraft] = useState<CashShiftAuditUpdateInput>({
    openedAt: "",
    initialCash: 0,
    note: "",
    closedAt: "",
    declaredClosingCash: 0,
    closingNote: ""
  });
  const [auditReason, setAuditReason] = useState("");
  const [auditMessage, setAuditMessage] = useState("");

  const activeSales = sales.filter((sale) => !sale.deletedAt);
  const activeShift = cashShifts.find((shift) => !shift.closedAt);
  const displayedShift = activeShift ?? cashShifts[0];
  const shiftSales = displayedShift ? activeSales.filter((sale) => sale.shiftId === displayedShift.id) : [];
  const shiftPayments = displayedShift
    ? activeSales.flatMap(salePaymentEntries).filter((payment) => payment.shiftId === displayedShift.id)
    : [];
  const shiftPaymentTotal = (method: PaymentMethod) => shiftPayments
    .filter((payment) => payment.paymentMethod === method)
    .reduce((sum, payment) => sum + payment.amount, 0);
  const shiftCashSales = shiftPaymentTotal("efectivo");
  const shiftTransferSales = shiftPaymentTotal("transferencia");
  const shiftCardSales = shiftPaymentTotal("tarjeta");
  const shiftOtherSales = shiftPaymentTotal("otro");
  const expectedClosingCash = (displayedShift?.initialCash ?? 0) + shiftCashSales;
  const activeCustomers = customers.filter((customer) => !customer.deletedAt);
  const pendingSales = activeSales.filter((sale) => salePaymentStatus(sale) !== "pagada");
  const pendingSale = pendingSales.find((sale) => sale.id === pendingSaleId) ?? pendingSales[0];
  const pendingBalance = pendingSale ? Math.max(pendingSale.total - salePaidAmount(pendingSale), 0) : 0;
  const auditSale = activeSales.find((sale) => sale.id === auditSaleId);
  const auditShift = cashShifts.find((shift) => shift.id === auditShiftId);
  const deletedAuditEntries = salesAuditEntries.filter((entry) => entry.action === "eliminacion");
  const salesCategories = useMemo(
    () => Array.from(new Set(products.map((product) => product.category).filter(Boolean))).sort((a, b) => a.localeCompare(b, "es")),
    [products]
  );
  const salesCatalogRows = useMemo(() => {
    const normalizedQuery = salesProductQuery.trim().toLocaleLowerCase();
    return products.flatMap((product) => product.variants
      .filter((variant) => salesCategory === "todas" || product.category === salesCategory)
      .filter((variant) => !normalizedQuery || productVariantSearchText(product, variant).includes(normalizedQuery))
      .map((variant) => ({ product, variant }))
    );
  }, [products, salesCategory, salesProductQuery]);
  const detailItemCount = detailLines.reduce((sum, line) => sum + line.quantity, 0);

  useEffect(() => {
    if (!isOwner && salesPage === "auditoria") setSalesPage("mostrador");
  }, [isOwner, salesPage]);
  useEffect(() => {
    if (!activeSales.some((sale) => sale.id === auditSaleId)) setAuditSaleId(activeSales[0]?.id ?? "");
  }, [activeSales, auditSaleId]);
  useEffect(() => {
    if (!cashShifts.some((shift) => shift.id === auditShiftId)) setAuditShiftId(cashShifts[0]?.id ?? "");
  }, [auditShiftId, cashShifts]);
  useEffect(() => {
    if (!auditSale) return;
    setSaleAuditDraft({
      customerName: auditSale.customerName ?? "Consumidor final",
      discount: auditSale.discount,
      paymentMethod: auditSale.paymentMethod,
      internalNote: auditSale.internalNote ?? "",
      createdAt: toDateTimeLocal(auditSale.createdAt)
    });
  }, [auditSale?.id]);
  useEffect(() => {
    if (!auditShift) return;
    setShiftAuditDraft({
      openedAt: toDateTimeLocal(auditShift.openedAt),
      initialCash: auditShift.initialCash,
      note: auditShift.note,
      closedAt: toDateTimeLocal(auditShift.closedAt),
      declaredClosingCash: auditShift.declaredClosingCash ?? 0,
      closingNote: auditShift.closingNote ?? ""
    });
  }, [auditShift?.id]);

  const finishAuditAction = (ok: boolean, success: string) => {
    setAuditMessage(ok ? success : "No se pudo completar. Revisa rol, motivo, sesion y datos.");
    if (ok) {
      setAuditReason("");
    }
  };
  const hasAuditFields = () => {
    if (activeRole !== "dueno") {
      setAuditMessage("Solo el dueño puede anular, corregir o restaurar.");
      return false;
    }
    if (auditReason.trim().length < 5) {
      setAuditMessage("Escribi un motivo de al menos 5 caracteres.");
      return false;
    }
    return true;
  };
  useEffect(() => {
    if (activeShift) setDeclaredClosingCash(activeShift.initialCash + shiftCashSales);
  }, [activeShift?.id, shiftCashSales]);
  const openShift = () => {
    const shift = openCashShift(initialCash, activeRole, shiftNote);
    if (shift) {
      setInitialCash(0);
      setShiftNote("");
      setDeclaredClosingCash(shift.initialCash);
      setSalesPage("mostrador");
    }
  };
  const closeShift = () => {
    if (!activeShift) return;
    const closed = closeCashShift(activeShift.id, declaredClosingCash, activeRole, closingNote);
    if (closed) {
      setClosingNote("");
      setDeclaredClosingCash(0);
      setSalesPage("recientes");
    }
  };
  const detailTotal = saleLineTotal(detailLines) - detailDiscount;
  const detailInitialPaymentAmount = detailPaymentStatus === "pagada"
    ? Math.max(detailTotal, 0)
    : detailPaymentStatus === "pendiente"
      ? 0
      : Math.min(Math.max(detailInitialPayment, 0), Math.max(detailTotal, 0));
  const addSaleVariant = (product: Product, variant: Product["variants"][number]) => {
    const currentQuantity = detailLines.find((line) => line.variantId === variant.id)?.quantity ?? 0;
    if (variant.stock <= currentQuantity) return;
    setDetailLines((current) => mergeLine(current, buildUiSaleLine(product, variant, 1)));
  };
  const changeDetailLineQuantity = (variantId: string, quantity: number) => {
    const selected = findProductVariant(products, variantId);
    if (!selected || quantity < 1 || quantity > selected.variant.stock) return;
    setDetailLines((current) => current.map((line) => line.variantId === variantId ? { ...line, quantity } : line));
  };
  const submitDetailedSale = () => {
    const customerName = resolveCustomerName(activeCustomers, customerChoice, newCustomerName);
    const sale = addDetailedSale({
      shiftId: activeShift?.id ?? "",
      customerName,
      lines: detailLines,
      discount: detailDiscount,
      paymentMethod: detailPayment,
      paymentStatus: detailPaymentStatus,
      initialPaymentAmount: detailInitialPaymentAmount,
      internalNote: detailNote
    });
    if (sale) {
      setCustomerChoice("consumidor_final");
      setNewCustomerName("");
      setDetailLines([]);
      setDetailDiscount(0);
      setDetailPaymentStatus("pagada");
      setDetailInitialPayment(0);
      setDetailNote("");
      setSalesPage("recientes");
    }
  };
  const chooseDetailPaymentStatus = (status: SalePaymentStatus) => {
    setDetailPaymentStatus(status);
    if (status === "pendiente") setDetailInitialPayment(0);
    if (status === "parcial") setDetailInitialPayment(0);
  };
  const choosePendingSale = (saleId: string) => {
    const sale = pendingSales.find((item) => item.id === saleId);
    setPendingSaleId(saleId);
    setPendingPaymentAmount(sale ? Math.max(sale.total - salePaidAmount(sale), 0) : 0);
    setPaymentMessage("");
  };
  const registerPendingPayment = () => {
    if (!activeShift || !pendingSale || pendingPaymentAmount <= 0 || pendingPaymentAmount > pendingBalance) return;
    const updated = addSalePayment(pendingSale.id, {
      amount: pendingPaymentAmount,
      paymentMethod: pendingPaymentMethod,
      note: pendingPaymentNote,
      shiftId: activeShift.id,
      requestedBy: activeRole
    });
    if (!updated) {
      setPaymentMessage("No se pudo registrar el cobro. Revisa el saldo y el turno abierto.");
      return;
    }
    setPaymentMessage(updated.paymentStatus === "pagada" ? "Cobro registrado: la venta quedó pagada." : "Cobro parcial registrado y auditado.");
    setPendingPaymentNote("");
    const nextBalance = Math.max(updated.total - salePaidAmount(updated), 0);
    setPendingPaymentAmount(nextBalance);
    if (updated.paymentStatus === "pagada") {
      const nextPending = pendingSales.find((sale) => sale.id !== updated.id);
      setPendingSaleId(nextPending?.id ?? "");
      setPendingPaymentAmount(nextPending ? Math.max(nextPending.total - salePaidAmount(nextPending), 0) : 0);
    }
  };
  const saveSaleAudit = async () => {
    if (!auditSale) return;
    if (!hasAuditFields()) return;
    const ok = await updateSaleWithAudit(
        auditSale.id,
        { ...saleAuditDraft, createdAt: fromDateTimeLocal(saleAuditDraft.createdAt, auditSale.createdAt) },
        auditReason,
        activeRole
      );
    finishAuditAction(ok, "Venta corregida y registrada en auditoria.");
  };
  const removeSaleAudit = async () => {
    if (!auditSale) return;
    if (!hasAuditFields()) return;
    finishAuditAction(await deleteSaleWithAudit(auditSale.id, auditReason, activeRole), "Venta anulada, stock devuelto e historial guardado.");
  };
  const saveShiftAudit = async () => {
    if (!auditShift) return;
    if (!hasAuditFields()) return;
    const ok = await updateShiftWithAudit(
        auditShift.id,
        {
          ...shiftAuditDraft,
          openedAt: fromDateTimeLocal(shiftAuditDraft.openedAt, auditShift.openedAt),
          closedAt: shiftAuditDraft.closedAt ? fromDateTimeLocal(shiftAuditDraft.closedAt, auditShift.closedAt ?? auditShift.openedAt) : undefined
        },
        auditReason,
        activeRole
      );
    finishAuditAction(ok, "Turno corregido y registrado en auditoria.");
  };
  const removeShiftAudit = async () => {
    if (!auditShift) return;
    if (!hasAuditFields()) return;
    finishAuditAction(await deleteShiftWithAudit(auditShift.id, auditReason, activeRole), "Turno quitado del listado operativo e historial guardado.");
  };
  const restoreAuditEntry = async (entryId: string, entityType: "venta" | "turno") => {
    if (!hasAuditFields()) return;
    const ok = entityType === "venta"
      ? await restoreSaleWithAudit(entryId, auditReason, activeRole)
      : await restoreShiftWithAudit(entryId, auditReason, activeRole);
    finishAuditAction(ok, entityType === "venta" ? "Venta restaurada y stock aplicado nuevamente." : "Turno restaurado.");
  };
  const salesTabs: { id: SalesPage; label: string; icon: typeof Receipt }[] = [
    { id: "mostrador", label: "Punto de venta", icon: ShoppingCartSimple },
    { id: "cobros", label: "Cobros pendientes", icon: CreditCard },
    { id: "turnos", label: "Turnos", icon: Wallet },
    { id: "recientes", label: "Ventas del turno", icon: ClockCounterClockwise },
    ...(isOwner ? [{ id: "auditoria" as const, label: "Auditoria", icon: PencilSimple }] : []),
    { id: "ayuda", label: "Ayuda", icon: Keyboard }
  ];

  return (
    <section className={clsx("workspace", salesPage === "mostrador" && "sales-pos-page")}>
      <div className="sales-workspace">
        <div className="sales-topbar" aria-label="Secciones de ventas">
          {salesTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button key={tab.id} className={clsx("sales-tab", salesPage === tab.id && "active")} onClick={() => setSalesPage(tab.id)}>
                <Icon size={18} weight="duotone" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        {salesPage !== "mostrador" && <Panel title="Estado de turno">
          <div className="shift-strip">
            <div>
              <span>{activeShift ? activeShift.number : displayedShift ? `${displayedShift.number} cerrado` : "Turno sin abrir"}</span>
              <strong>{activeShift ? `Efectivo inicial ${formatMoney(activeShift.initialCash)}` : "Abrir turno antes de vender"}</strong>
            </div>
            <div>
              <span>Venta en efectivo del turno</span>
              <strong>{formatMoney(shiftCashSales)}</strong>
            </div>
            <button className="secondary-action" onClick={() => setSalesPage("turnos")}>
              <Wallet size={18} /> {activeShift ? "Ver turno" : "Ir a turno"}
            </button>
          </div>
        </Panel>}
      {salesPage === "mostrador" && (
      <div className="sales-stack">
          {activeShift ? (
            <div className="pos-active-shift">
              <div><strong>{activeShift.number}</strong><span>Turno abierto · Efectivo inicial {formatMoney(activeShift.initialCash)}</span></div>
              <button className="text-action" onClick={() => setSalesPage("turnos")}>Ver turno</button>
            </div>
          ) : (
            <div className="pos-shift-warning">
              <div><strong>Turno cerrado</strong><span>Abrí un turno y declará el efectivo inicial para poder confirmar ventas.</span></div>
              <button className="secondary-action" onClick={() => setSalesPage("turnos")}><Wallet size={18} /> Abrir turno</button>
            </div>
          )}
        <div className="pos-layout">
          <section className="pos-catalog" aria-label="Catalogo para la venta">
            <header className="pos-section-heading">
              <div><span>Catálogo</span><h2>Productos</h2></div>
              <strong>{salesCatalogRows.length} opciones</strong>
            </header>
            <div className="pos-product-filters">
              <label className="search-field">
                <MagnifyingGlass size={18} />
                <input value={salesProductQuery} onChange={(event) => setSalesProductQuery(event.target.value)} placeholder="Buscar por producto, SKU o código" aria-label="Buscar producto para la venta" />
              </label>
              <label>
                <span className="sr-only">Categoría</span>
                <select value={salesCategory} onChange={(event) => setSalesCategory(event.target.value)} aria-label="Filtrar productos por categoría">
                  <option value="todas">Todas las categorías</option>
                  {salesCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>
            </div>
            <div className="pos-product-table" tabIndex={0} aria-label="Lista desplazable de productos para la venta">
              <div className="pos-product-head"><span>Producto</span><span>SKU</span><span>Stock</span><span>Precio</span><span /></div>
              {salesCatalogRows.map(({ product, variant }) => {
                const inCart = detailLines.find((line) => line.variantId === variant.id)?.quantity ?? 0;
                return (
                  <div className="pos-product-row" key={variant.id}>
                    <div className="pos-product-name">
                      {product.imageUrl ? <img src={product.imageUrl} alt="" /> : <span className="pos-product-placeholder"><Package size={18} /></span>}
                      <div><strong>{product.name}{product.variants.length > 1 ? ` · ${variant.name}` : ""}</strong><span>{product.category}</span></div>
                    </div>
                    <span className="pos-sku">{variant.sku || variant.barcode || "Sin código"}</span>
                    <span className={clsx("pos-stock", variant.stock <= variant.lowStockAt && "warning")}>{variant.stock}</span>
                    <strong className="pos-price">{formatMoney(variant.price)}</strong>
                    <button className="pos-add-button" onClick={() => addSaleVariant(product, variant)} disabled={!activeShift || variant.stock <= inCart} aria-label={`Agregar ${product.name} ${variant.name}`}>
                      <PlusCircle size={18} /> <span>Agregar</span>
                    </button>
                  </div>
                );
              })}
              {!salesCatalogRows.length && <div className="pos-empty-products">No hay productos que coincidan con la búsqueda.</div>}
            </div>
          </section>

          <section className="pos-current-sale" aria-label="Venta actual">
            <header className="pos-section-heading sale-heading">
              <div><span>Comprobante interno</span><h2>Venta actual</h2></div>
              <strong>{detailItemCount} {detailItemCount === 1 ? "artículo" : "artículos"}</strong>
            </header>
            <div className="pos-customer-row">
              <label>
                Cliente
                <select value={customerChoice} onChange={(event) => setCustomerChoice(event.target.value)}>
                  <option value="consumidor_final">Consumidor final</option>
                  {activeCustomers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
                  <option value="nuevo">Agregar cliente rápido</option>
                </select>
              </label>
              {customerChoice === "nuevo" && (
                <label>
                  Nuevo cliente
                  <input value={newCustomerName} onChange={(event) => setNewCustomerName(event.target.value)} placeholder="Nombre del cliente" />
                </label>
              )}
            </div>

            <div className="pos-cart-area">
              <CartLines
                lines={detailLines}
                onRemove={(variant) => setDetailLines((current) => current.filter((line) => line.variantId !== variant))}
                onChangeQuantity={changeDetailLineQuantity}
              />
            </div>

            <div className="pos-total-block">
              <div><span>Subtotal</span><strong>{formatMoney(saleLineTotal(detailLines))}</strong></div>
              <label>
                Descuento
                <input type="number" min={0} value={detailDiscount} disabled={!canDiscount} onChange={(event) => setDetailDiscount(Number(event.target.value))} />
              </label>
              <div className="pos-grand-total"><span>Total</span><strong>{formatMoney(Math.max(detailTotal, 0))}</strong></div>
            </div>

            <div className="pos-payment-block">
              <span className="field-label">Estado del cobro</span>
              <div className="payment-status-control" role="group" aria-label="Estado de cobro de la venta">
                <button type="button" className={clsx(detailPaymentStatus === "pagada" && "active")} onClick={() => chooseDetailPaymentStatus("pagada")}>Pagada</button>
                <button type="button" className={clsx(detailPaymentStatus === "parcial" && "active")} onClick={() => chooseDetailPaymentStatus("parcial")}>Pago parcial</button>
                <button type="button" className={clsx(detailPaymentStatus === "pendiente" && "active")} onClick={() => chooseDetailPaymentStatus("pendiente")}>Pendiente</button>
              </div>
              {detailPaymentStatus !== "pendiente" && (
                <>
                  <span className="field-label">Medio de pago</span>
                  <div className="pos-payment-methods" role="group" aria-label="Medio de pago">
                    {(Object.entries(paymentMethodLabels) as [PaymentMethod, string][]).map(([method, label]) => (
                      <button key={method} type="button" className={clsx(detailPayment === method && "active")} onClick={() => setDetailPayment(method)}>{label}</button>
                    ))}
                  </div>
                </>
              )}
              {detailPaymentStatus === "parcial" && (
                <label>
                  Cobrado ahora
                  <input type="number" min={0.01} max={Math.max(detailTotal, 0)} value={detailInitialPayment} onChange={(event) => setDetailInitialPayment(Number(event.target.value))} placeholder="Importe recibido" />
                </label>
              )}
              <details className="pos-more-details">
                <summary>Agregar nota interna</summary>
                <label>
                  Nota interna
                  <input value={detailNote} onChange={(event) => setDetailNote(event.target.value)} placeholder="Dato para el equipo, no sale en comprobante" />
                </label>
              </details>
            </div>

            <button className="pos-confirm-sale" onClick={submitDetailedSale} disabled={!activeShift || !detailLines.length || detailDiscount > saleLineTotal(detailLines) || (detailPaymentStatus === "parcial" && detailInitialPaymentAmount <= 0)}>
              <CheckCircle size={20} /> {detailPaymentStatus === "pendiente" ? "Confirmar venta pendiente" : detailPaymentStatus === "parcial" ? `Confirmar con pago parcial · ${formatMoney(detailInitialPaymentAmount)}` : `Confirmar venta · ${formatMoney(Math.max(detailTotal, 0))}`}
            </button>
          </section>
        </div>
      </div>
      )}
      {salesPage === "cobros" && (
        <div className="sales-narrow-view">
          <div className="command-header">
            <div><span>Cuentas por cobrar</span><h2>Cobros pendientes</h2><p>{pendingSales.length} venta(s) con saldo.</p></div>
          </div>
          <Panel title="Registrar cobro">
            {pendingSales.length ? (
              <div className="pending-payment-form">
                <label>
                  Venta pendiente
                  <select value={pendingSale?.id ?? ""} onChange={(event) => choosePendingSale(event.target.value)}>
                    {pendingSales.map((sale) => {
                      const balance = Math.max(sale.total - salePaidAmount(sale), 0);
                      return <option key={sale.id} value={sale.id}>{sale.receiptNumber} · {sale.customerName ?? "Consumidor final"} · Saldo {formatMoney(balance)}</option>;
                    })}
                  </select>
                </label>
                <div className="pending-payment-balance"><span>Saldo pendiente</span><strong>{formatMoney(pendingBalance)}</strong></div>
                <label>
                  Cobro ahora
                  <input type="number" min={0.01} max={pendingBalance} value={pendingPaymentAmount} onChange={(event) => setPendingPaymentAmount(Number(event.target.value))} />
                </label>
                <label>
                  Medio de pago
                  <select value={pendingPaymentMethod} onChange={(event) => setPendingPaymentMethod(event.target.value as PaymentMethod)}>
                    {Object.entries(paymentMethodLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="pending-payment-note">
                  Nota del cobro
                  <input value={pendingPaymentNote} onChange={(event) => setPendingPaymentNote(event.target.value)} placeholder="Referencia o comprobante" />
                </label>
                <button className="primary-action" onClick={registerPendingPayment} disabled={!activeShift || !pendingSale || pendingPaymentAmount <= 0 || pendingPaymentAmount > pendingBalance}>
                  <Wallet size={19} /> Registrar cobro
                </button>
                {paymentMessage && <span className="audit-inline-message" role="status">{paymentMessage}</span>}
              </div>
            ) : <div className="empty-lines">No hay ventas con saldo pendiente.</div>}
          </Panel>
        </div>
      )}
      {salesPage === "turnos" && (
        <div className="sales-turns-grid">
          <div className="sales-stack">
            <Panel title="Abrir turno de caja">
              <div className="form-grid one compact">
                <label>
                  Efectivo inicial
                  <input type="number" min={0} value={initialCash} onChange={(event) => setInitialCash(Number(event.target.value))} />
                </label>
                <label>
                  Nota del turno
                  <input value={shiftNote} onChange={(event) => setShiftNote(event.target.value)} placeholder="Responsable, caja fisica, observaciones" />
                </label>
                <button className="primary-action" onClick={openShift} disabled={initialCash < 0 || Boolean(activeShift)}>
                  <Wallet size={19} /> {activeShift ? "Turno abierto" : "Abrir turno"}
                </button>
                <span className="muted-text">Este turno es operativo de mostrador. Caja central y tesoreria se controlan aparte.</span>
              </div>
            </Panel>
            <Panel title="Cerrar turno">
              <div className="form-grid one compact">
                <label>
                  Efectivo contado al cierre
                  <input type="number" min={0} value={declaredClosingCash} onChange={(event) => setDeclaredClosingCash(Number(event.target.value))} disabled={!activeShift} />
                </label>
                <label>
                  Nota de cierre
                  <input value={closingNote} onChange={(event) => setClosingNote(event.target.value)} placeholder="Diferencias, responsable, observaciones" disabled={!activeShift} />
                </label>
                <button className="primary-action" onClick={closeShift} disabled={!activeShift || declaredClosingCash < 0}>
                  <Receipt size={18} /> Cerrar turno
                </button>
                <span className="muted-text">Esperado: {formatMoney(expectedClosingCash)}. Diferencia: {formatMoney(declaredClosingCash - expectedClosingCash)}.</span>
              </div>
            </Panel>
          </div>
          <div className="sales-stack">
            <Panel title="Turno actual">
              <DataList
                items={[
                  { title: displayedShift?.number ?? "Sin turno abierto", meta: displayedShift ? `${displayedShift.closedAt ? "Cerrado" : "Abierto"} por ${roleLabels[displayedShift.openedBy]} · ${formatDistanceToNow(new Date(displayedShift.openedAt), { addSuffix: true, locale: es })}` : "Todavia no se declaro efectivo inicial.", value: displayedShift ? formatMoney(displayedShift.initialCash) : "$0" },
                  { title: "Efectivo vendido", meta: `${shiftSales.length} venta(s) del turno`, value: formatMoney(shiftCashSales) },
                  { title: "Efectivo esperado", meta: "Inicial declarado + ventas en efectivo.", value: formatMoney(expectedClosingCash) }
                ]}
              />
            </Panel>
            <Panel title="Historial de turnos">
              <DataList
                items={cashShifts.slice(0, 8).map((shift) => ({
                  title: shift.number,
                  meta: `${shift.closedAt ? "Cerrado" : "Abierto"} · ${new Date(shift.openedAt).toLocaleString("es-AR")} · ${shift.note || "Sin nota"}`,
                  value: shift.closedAt ? formatMoney(shift.declaredClosingCash ?? 0) : formatMoney(shift.initialCash)
                }))}
              />
            </Panel>
          </div>
        </div>
      )}
      {salesPage === "auditoria" && isOwner && (
        <div className="audit-workspace">
          <Panel title="Motivo de auditoria">
            <div className="form-grid two">
              <label>
                Motivo
                <input value={auditReason} onChange={(event) => setAuditReason(event.target.value)} placeholder="Ej: error de carga, control de caja" />
              </label>
              <div className="audit-status" role="status">
                {auditMessage || "Cada accion queda registrada con fecha, rol, antes y despues."}
              </div>
            </div>
          </Panel>
          <div className="audit-grid">
            <Panel title="Auditar venta">
              <div className="form-grid one compact">
                <label>
                  Venta
                  <select value={auditSaleId} onChange={(event) => setAuditSaleId(event.target.value)}>
                    {activeSales.map((sale) => (
                      <option key={sale.id} value={sale.id}>
                        {sale.receiptNumber} · {sale.customerName ?? "Consumidor final"} · {formatMoney(sale.total)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="form-grid two">
                  <label>
                    Cliente
                    <input value={saleAuditDraft.customerName} onChange={(event) => setSaleAuditDraft((current) => ({ ...current, customerName: event.target.value }))} />
                  </label>
                  <label>
                    Fecha y hora
                    <input type="datetime-local" value={saleAuditDraft.createdAt} onChange={(event) => setSaleAuditDraft((current) => ({ ...current, createdAt: event.target.value }))} />
                  </label>
                </div>
                <div className="form-grid two">
                  <label>
                    Medio de pago
                    <select value={saleAuditDraft.paymentMethod} onChange={(event) => setSaleAuditDraft((current) => ({ ...current, paymentMethod: event.target.value as PaymentMethod }))}>
                      <option value="efectivo">Efectivo</option>
                      <option value="transferencia">Transferencia</option>
                      <option value="tarjeta">Tarjeta</option>
                      <option value="otro">Otro</option>
                    </select>
                  </label>
                  <label>
                    Descuento
                    <input type="number" min={0} value={saleAuditDraft.discount} onChange={(event) => setSaleAuditDraft((current) => ({ ...current, discount: Number(event.target.value) }))} />
                  </label>
                </div>
                <label>
                  Nota interna
                  <input value={saleAuditDraft.internalNote} onChange={(event) => setSaleAuditDraft((current) => ({ ...current, internalNote: event.target.value }))} />
                </label>
                {auditSale && (
                  <div className="audit-readonly">
                    <span>{auditSale.lines.map((line) => `${line.name} x${line.quantity}`).join(" · ")}</span>
                    <strong>Total actual {formatMoney(auditSale.total)}</strong>
                  </div>
                )}
                <div className="audit-actions">
                  <button className="primary-action" onClick={saveSaleAudit} disabled={!auditSale}>
                    <CheckCircle size={18} /> Guardar correccion
                  </button>
                  <button className="secondary-action danger" onClick={removeSaleAudit} disabled={!auditSale}>
                    <Trash size={18} /> Anular venta
                  </button>
                </div>
                {auditMessage && <span className="audit-inline-message">{auditMessage}</span>}
              </div>
            </Panel>
            <Panel title="Auditar turno">
              <div className="form-grid one compact">
                <label>
                  Turno
                  <select value={auditShiftId} onChange={(event) => setAuditShiftId(event.target.value)}>
                    {cashShifts.map((shift) => (
                      <option key={shift.id} value={shift.id}>
                        {shift.number} · {shift.closedAt ? "Cerrado" : "Abierto"} · {formatMoney(shift.initialCash)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="form-grid two">
                  <label>
                    Apertura
                    <input type="datetime-local" value={shiftAuditDraft.openedAt} onChange={(event) => setShiftAuditDraft((current) => ({ ...current, openedAt: event.target.value }))} />
                  </label>
                  <label>
                    Efectivo inicial
                    <input type="number" min={0} value={shiftAuditDraft.initialCash} onChange={(event) => setShiftAuditDraft((current) => ({ ...current, initialCash: Number(event.target.value) }))} />
                  </label>
                </div>
                <label>
                  Nota de apertura
                  <input value={shiftAuditDraft.note} onChange={(event) => setShiftAuditDraft((current) => ({ ...current, note: event.target.value }))} />
                </label>
                <div className="form-grid two">
                  <label>
                    Cierre
                    <input type="datetime-local" value={shiftAuditDraft.closedAt} onChange={(event) => setShiftAuditDraft((current) => ({ ...current, closedAt: event.target.value }))} />
                  </label>
                  <label>
                    Efectivo contado
                    <input type="number" min={0} value={shiftAuditDraft.declaredClosingCash ?? 0} onChange={(event) => setShiftAuditDraft((current) => ({ ...current, declaredClosingCash: Number(event.target.value) }))} />
                  </label>
                </div>
                <label>
                  Nota de cierre
                  <input value={shiftAuditDraft.closingNote ?? ""} onChange={(event) => setShiftAuditDraft((current) => ({ ...current, closingNote: event.target.value }))} />
                </label>
                <div className="audit-actions">
                  <button className="primary-action" onClick={saveShiftAudit} disabled={!auditShift}>
                    <CheckCircle size={18} /> Guardar turno
                  </button>
                  <button className="secondary-action danger" onClick={removeShiftAudit} disabled={!auditShift}>
                    <Trash size={18} /> Borrar turno
                  </button>
                </div>
              </div>
            </Panel>
          </div>
          <Panel title="Historial de auditoria y restauracion">
            <div className="table audit-table">
              {salesAuditEntries.map((entry) => (
                <div className="table-row audit-row" key={entry.id}>
                  <div>
                    <strong>{entry.entityNumber} · {entry.entityType} · {entry.action}</strong>
                    <span>{new Date(entry.createdAt).toLocaleString("es-AR")} · {roleLabels[entry.performedBy]} · {entry.reason}</span>
                  </div>
                  <span>{entry.before ? "Con respaldo" : "Sin respaldo"}</span>
                  <strong>{entry.after ? "Actualizado" : "Archivado"}</strong>
                  {deletedAuditEntries.some((deleted) => deleted.id === entry.id) ? (
                    <button className="secondary-action" onClick={() => restoreAuditEntry(entry.id, entry.entityType)}>
                      <ArrowClockwise size={18} /> Restaurar
                    </button>
                  ) : (
                    <span className="muted-text">Registrado</span>
                  )}
                </div>
              ))}
              {!salesAuditEntries.length && <div className="empty-lines">Todavia no hay correcciones, anulaciones ni restauraciones registradas.</div>}
            </div>
          </Panel>
        </div>
      )}
      {salesPage === "ayuda" && (
        <Panel title="Ayuda de mostrador">
          <DataList
            items={[
              { title: "Buscar producto", meta: "Filtra por nombre, SKU o codigo de barra antes de cobrar.", value: "Caja" },
              { title: "Turno separado", meta: "El efectivo inicial del turno no es tesoreria ni caja central.", value: activeShift ? "Abierto" : "Pendiente" },
              { title: "Ventas del turno", meta: "La vista de ventas muestra solo lo registrado dentro del turno activo o seleccionado.", value: String(shiftSales.length) },
              { title: "F2", meta: "Vuelve directo a Ventas desde cualquier pantalla.", value: "Atajo" },
              { title: "Ctrl/Cmd + K", meta: "Abre la busqueda global del sistema.", value: "Atajo" }
            ]}
          />
        </Panel>
      )}
      {salesPage === "recientes" && (
        <Panel title={displayedShift ? `Ventas del turno ${displayedShift.number}` : "Ventas del turno"}>
          <div className="shift-summary">
            <span>Efectivo {formatMoney(shiftCashSales)}</span>
            <span>Transferencia {formatMoney(shiftTransferSales)}</span>
            <span>Tarjeta {formatMoney(shiftCardSales)}</span>
            <span>Otro {formatMoney(shiftOtherSales)}</span>
            <strong>Esperado en efectivo {formatMoney(expectedClosingCash)}</strong>
          </div>
          <div className="table">
            {shiftSales.map((sale) => (
              <div className="table-row" key={sale.id}>
                <div>
                  <strong>{sale.receiptNumber}</strong>
                  <span>{[sale.customerName ?? "Consumidor final", new Date(sale.createdAt).toLocaleString("es-AR"), sale.lines.map((line) => line.name).join(", ")].join(" · ")}</span>
                  {sale.internalNote && <span>{sale.internalNote}</span>}
                </div>
                <span className={clsx("payment-chip", salePaymentStatus(sale))}>{salePaymentStatus(sale) === "pagada" ? "Pagada" : salePaymentStatus(sale) === "parcial" ? "Pago parcial" : "Pendiente"}</span>
                <div className="sale-payment-total"><span>{formatMoney(salePaidAmount(sale))} de {formatMoney(sale.total)}</span><strong>{formatMoney(sale.total)}</strong></div>
                <button className="icon-button" title="Imprimir PDF" onClick={() => createReceiptPdf(sale)}>
                  <Printer size={18} />
                </button>
              </div>
            ))}
            {!shiftSales.length && <div className="empty-lines">Todavia no hay ventas registradas en este turno.</div>}
          </div>
        </Panel>
      )}
      </div>
    </section>
  );
}

function ProductVariantPicker({ label, searchLabel, products, variantId, onChange }: { label: string; searchLabel: string; products: Product[]; variantId: string; onChange: (variantId: string) => void }) {
  const [query, setQuery] = useState("");
  const options = products.flatMap((product) =>
    product.variants.map((variant) => ({
      product,
      variant,
      label: `${product.name} - ${variant.name}`,
      search: productVariantSearchText(product, variant)
    }))
  );
  const filtered = options.filter((option) => option.search.includes(query.trim().toLowerCase())).slice(0, 30);
  const visibleOptions = filtered.length ? filtered : options.slice(0, 30);
  const selectedStillVisible = visibleOptions.some((option) => option.variant.id === variantId);

  return (
    <div className="product-picker">
      <label>
        {searchLabel}
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nombre, descripcion, SKU o codigo" />
      </label>
      <label>
        {label}
        <select value={selectedStillVisible ? variantId : ""} onChange={(event) => onChange(event.target.value)}>
          {!selectedStillVisible && <option value="">Elegir producto</option>}
          {visibleOptions.map(({ product, variant, label }) => (
            <option key={variant.id} value={variant.id}>
              {label} · {variant.sku || variant.barcode || "Sin codigo"} · Stock {variant.stock}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Stock({ onEditProduct }: { onEditProduct: (productId: string) => void }) {
  const products = useStore((state) => state.products);
  const categories = useStore((state) => state.categories);
  const movements = useStore((state) => state.movements);
  const addProduct = useStore((state) => state.addProduct);
  const updateVariant = useStore((state) => state.updateVariant);
  const importProducts = useStore((state) => state.importProducts);
  const adjustStockBatch = useStore((state) => state.adjustStockBatch);
  const voidStockMovementBatch = useStore((state) => state.voidStockMovementBatch);
  const addVariant = useStore((state) => state.addVariant);
  const activeRole = useStore((state) => state.activeRole);
  const canSeeSupplier = activeRole === "dueno" || activeRole === "administrador";
  const [stockPage, setStockPage] = useState<StockPage>("control");
  const [query, setQuery] = useState("");
  const [stockStatusFilter, setStockStatusFilter] = useState<"todos" | "normal" | "bajo" | "agotado">("todos");
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyType, setHistoryType] = useState<StockMovementType | "todos">("todos");
  const [historyPeriod, setHistoryPeriod] = useState<"todos" | "7" | "30" | "90">("todos");
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(20);
  const [newProduct, setNewProduct] = useState({
    name: "",
    category: "",
    supplier: "",
    description: "",
    publishable: true,
    imageUrl: "",
    imageUrls: [] as string[],
    seoTitle: "",
    seoDescription: "",
    variantName: "Unico",
    sku: "",
    barcode: "",
    stock: 1,
    lowStockAt: 3,
    cost: 0,
    price: 0
  });
  const [batchLines, setBatchLines] = useState(() => [{ id: crypto.randomUUID(), variantId: products[0]?.variants[0]?.id ?? "", actualStock: products[0]?.variants[0]?.stock ?? 0 }]);
  const [batchProductQueries, setBatchProductQueries] = useState<Record<string, string>>({});
  const [batchReason, setBatchReason] = useState("");
  const [correctionOfOperationId, setCorrectionOfOperationId] = useState<string | undefined>();
  const [movementStatus, setMovementStatus] = useState("");
  const [expandedOperationId, setExpandedOperationId] = useState<string | null>(null);
  const [historyAuditReason, setHistoryAuditReason] = useState("");
  const [historyAuditStatus, setHistoryAuditStatus] = useState("");
  const [variantDraftId, setVariantDraftId] = useState(products[0]?.variants[0]?.id ?? "");
  const variantDraftFound = products.flatMap((product) => product.variants).find((variant) => variant.id === variantDraftId);
  const [variantDraft, setVariantDraft] = useState({
    name: variantDraftFound?.name ?? "",
    sku: variantDraftFound?.sku ?? "",
    barcode: variantDraftFound?.barcode ?? "",
    lowStockAt: variantDraftFound?.lowStockAt ?? 0,
    cost: variantDraftFound?.cost ?? 0,
    price: variantDraftFound?.price ?? 0
  });
  const [importText, setImportText] = useState("");
  const [importedCount, setImportedCount] = useState(0);
  const [productSaveStatus, setProductSaveStatus] = useState("");
  const [isSavingNewProduct, setIsSavingNewProduct] = useState(false);
  const [pendingProductId, setPendingProductId] = useState<string>();
  const [createdProductName, setCreatedProductName] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newProductImageStatus, setNewProductImageStatus] = useState("");
  const [isUploadingNewProductImages, setIsUploadingNewProductImages] = useState(false);
  const [variantMode, setVariantMode] = useState<"editar" | "crear">("editar");
  const [newVariant, setNewVariant] = useState({
    productId: products[0]?.id ?? "",
    name: "",
    sku: "",
    barcode: "",
    stock: 0,
    lowStockAt: 3,
    cost: 0,
    price: 0
  });
  const historyVariants = useMemo(
    () => new Map(products.flatMap((product) => product.variants.map((variant) => [variant.id, `${product.name} - ${variant.name}`]))),
    [products]
  );
  const stockVariants = useMemo(
    () => products.flatMap((product) => product.variants.map((variant) => ({ product, variant }))),
    [products]
  );
  const availableCategories = useMemo(
    () => Array.from(new Map(
      [...categories, ...products.map((product) => product.category)]
        .map((category) => category.trim())
        .filter((category) => category && category.toLocaleLowerCase() !== "sin categoria")
        .map((category) => [category.toLocaleLowerCase(), category])
    ).values()),
    [categories, products]
  );
  const filteredMovements = useMemo(() => {
    const normalizedQuery = historyQuery.trim().toLowerCase();
    const minimumDate = historyPeriod === "todos" ? null : Date.now() - Number(historyPeriod) * 24 * 60 * 60 * 1000;
    return movements.filter((item) => {
      const variantName = historyVariants.get(item.variantId) ?? "Variante no encontrada";
      return (
        (!normalizedQuery || `${variantName} ${item.reason}`.toLowerCase().includes(normalizedQuery)) &&
        (historyType === "todos" || item.type === historyType) &&
        (!minimumDate || new Date(item.createdAt).getTime() >= minimumDate)
      );
    });
  }, [historyPeriod, historyQuery, historyType, historyVariants, movements]);
  const historyOperations = useMemo(() => {
    const groups = new Map<string, { id: string; number: string; reason: string; createdAt: string; lines: typeof filteredMovements; voided: boolean; correctionOfOperationId?: string }>();
    for (const item of filteredMovements) {
      const id = item.operationId ?? item.id;
      const current = groups.get(id);
      if (current) {
        current.lines.push(item);
        current.voided = current.voided && Boolean(item.voidedAt);
      } else {
        groups.set(id, {
          id,
          number: item.operationNumber ?? "Movimiento individual",
          reason: item.reason,
          createdAt: item.createdAt,
          lines: [item],
          voided: Boolean(item.voidedAt),
          correctionOfOperationId: item.correctionOfOperationId
        });
      }
    }
    return Array.from(groups.values()).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [filteredMovements]);
  const visibleOperations = historyOperations.slice(0, visibleHistoryCount);
  const updateHistoryFilter = (update: () => void) => {
    update();
    setVisibleHistoryCount(20);
  };
  const [variantStatus, setVariantStatus] = useState("");

  useEffect(() => {
    const found = products.flatMap((product) => product.variants).find((variant) => variant.id === variantDraftId);
    if (!found) return;
    setVariantDraft({
      name: found.name,
      sku: found.sku,
      barcode: found.barcode,
      lowStockAt: found.lowStockAt,
      cost: found.cost,
      price: found.price
    });
  }, [products, variantDraftId]);

  useEffect(() => {
    if (!stockVariants.length) return;
    setBatchLines((current) => {
      if (current.length !== 1 || current[0].variantId) return current;
      return [{ ...current[0], variantId: stockVariants[0].variant.id, actualStock: stockVariants[0].variant.stock }];
    });
  }, [stockVariants]);

  const inventoryRows = useMemo(() => products.map((product) => {
    const totalStock = product.variants.reduce((sum, variant) => sum + variant.stock, 0);
    const totalCost = product.variants.reduce((sum, variant) => sum + variant.stock * variant.cost, 0);
    const hasLowStock = product.variants.some((variant) => variant.stock > 0 && variant.stock <= variant.lowStockAt);
    const status: "normal" | "bajo" | "agotado" = totalStock <= 0 ? "agotado" : hasLowStock ? "bajo" : "normal";
    const primaryVariant = product.variants[0];
    return { product, totalStock, totalCost, status, primaryVariant };
  }), [products]);
  const filteredInventoryRows = inventoryRows.filter(({ product, status }) => {
    const value = query.trim().toLowerCase();
    const matchesQuery = !value || (
      product.name.toLowerCase().includes(value) ||
      product.category.toLowerCase().includes(value) ||
      product.supplier.toLowerCase().includes(value) ||
      product.description.toLowerCase().includes(value) ||
      product.variants.some((variant) =>
        [variant.name, variant.sku, variant.barcode].some((field) => field.toLowerCase().includes(value))
      )
    );
    return matchesQuery && (stockStatusFilter === "todos" || status === stockStatusFilter);
  });
  const inventoryValuation = inventoryRows.reduce((sum, row) => sum + row.totalCost, 0);

  const confirmProduct = async (product: Product) => {
    const confirmed = await flushOperationalState();
    const storedProduct = useStore.getState().products.find((item) => item.id === product.id);
    if (!confirmed && storedProduct?.syncStatus !== "sincronizado") {
      setProductSaveStatus(useStore.getState().persistenceMessage || "El alta sigue pendiente de confirmación. Podés reintentar el mismo guardado.");
      return;
    }
    setCreatedProductName(product.name);
    setPendingProductId(undefined);
    setProductSaveStatus("");
    setNewCategoryName("");
    setNewProductImageStatus("");
    setNewProduct({
      name: "", category: "", supplier: "", description: "", publishable: true,
      imageUrl: "", imageUrls: [], seoTitle: "", seoDescription: "", variantName: "Unico",
      sku: "", barcode: "", stock: 1, lowStockAt: 3, cost: 0, price: 0
    });
    setQuery("");
    setStockStatusFilter("todos");
    setStockPage("control");
  };
  const submitProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingNewProduct || isUploadingNewProductImages || !canSeeSupplier) return;
    if (pendingProductId) {
      const pendingProduct = useStore.getState().products.find((product) => product.id === pendingProductId);
      if (!pendingProduct) {
        setProductSaveStatus("Revisá la carga de datos antes de reintentar el alta.");
        return;
      }
      setIsSavingNewProduct(true);
      setProductSaveStatus("Confirmando el guardado...");
      try { await confirmProduct(pendingProduct); }
      finally { setIsSavingNewProduct(false); }
      return;
    }
    if (!newProduct.name.trim() || !newProduct.sku.trim() || !Number.isFinite(newProduct.price) || newProduct.price <= 0) {
      setProductSaveStatus("Completá el nombre, un SKU único y un precio mayor a cero.");
      return;
    }
    if ([newProduct.stock, newProduct.lowStockAt, newProduct.cost].some((value) => !Number.isFinite(value) || value < 0)) {
      setProductSaveStatus("El stock, el mínimo y el costo deben ser números iguales o mayores a cero.");
      return;
    }
    if (codeAlreadyUsed(products, newProduct.sku, newProduct.barcode)) {
      setProductSaveStatus("El SKU o código de barras ya está en uso. Cambialo para crear el producto.");
      return;
    }
    const resolvedCategory = newProduct.category === "__new" ? newCategoryName.trim() : newProduct.category;
    if (newProduct.category === "__new" && !resolvedCategory) {
      setProductSaveStatus("Escribi el nombre de la nueva categoria.");
      return;
    }
    setIsSavingNewProduct(true);
    setProductSaveStatus("Confirmando el guardado...");
    try {
      const product = await addProduct({
        name: newProduct.name,
        category: resolvedCategory || "Sin categoria",
        supplier: newProduct.supplier || "Sin proveedor",
        description: newProduct.description,
        publishable: newProduct.publishable,
        imageUrl: newProduct.imageUrl,
        imageUrls: newProduct.imageUrls,
        seoTitle: newProduct.seoTitle,
        seoDescription: newProduct.seoDescription,
        slug: slugify(newProduct.name),
        variant: {
          name: newProduct.variantName || "Unico",
          sku: newProduct.sku,
          barcode: newProduct.barcode,
          stock: newProduct.stock,
          lowStockAt: newProduct.lowStockAt,
          cost: newProduct.cost,
          price: newProduct.price
        }
      });
      if (!product) {
        setProductSaveStatus("No se pudo iniciar el alta. Revisá tus datos y el estado de la conexión.");
        return;
      }
      setPendingProductId(product.id);
      await confirmProduct(product);
    } finally { setIsSavingNewProduct(false); }
  };
  const uploadNewProductPhotos = async (files?: FileList | null) => {
    if (!files?.length) return;
    setIsUploadingNewProductImages(true);
    setNewProductImageStatus(`Subiendo ${files.length} imagen(es)...`);
    const uploaded: string[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      try {
        uploaded.push(await uploadProductImage(`draft-${slugify(newProduct.name || "producto")}`, newProduct.name || "producto", file));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : `No se pudo subir ${file.name}.`);
      }
    }
    if (uploaded.length) {
      setNewProduct((current) => ({
        ...current,
        imageUrl: current.imageUrl || uploaded[0],
        imageUrls: [...current.imageUrls, ...uploaded]
      }));
    }
    setNewProductImageStatus(errors.length ? `${uploaded.length} cargada(s). ${errors[0]}` : `${uploaded.length} imagen(es) guardada(s) en la nube.`);
    setIsUploadingNewProductImages(false);
  };

  const findStockVariant = (variantId: string) => stockVariants.find(({ variant }) => variant.id === variantId);
  const updateBatchLine = (id: string, update: Partial<(typeof batchLines)[number]>) => {
    setBatchLines((current) => current.map((line) => {
      if (line.id !== id) return line;
      const variantId = update.variantId ?? line.variantId;
      const selected = findStockVariant(variantId);
      return { ...line, ...update, actualStock: update.variantId ? selected?.variant.stock ?? 0 : update.actualStock ?? line.actualStock };
    }));
  };
  const addBatchLine = () => {
    const unused = stockVariants.find(({ variant }) => !batchLines.some((line) => line.variantId === variant.id)) ?? stockVariants[0];
    if (!unused) return;
    setBatchLines((current) => [...current, { id: crypto.randomUUID(), variantId: unused.variant.id, actualStock: unused.variant.stock }]);
  };
  const submitMovementBatch = () => {
    const result = adjustStockBatch({
      reason: batchReason,
      lines: batchLines.map(({ variantId, actualStock }) => ({ variantId, actualStock })),
      correctionOfOperationId
    });
    if (!result) {
      setMovementStatus("No hay diferencias para registrar o hay un producto repetido.");
      return;
    }
    setMovementStatus(`${result[0].operationNumber} guardado con ${result.length} ajuste(s).`);
    setBatchReason("");
    setCorrectionOfOperationId(undefined);
    setBatchLines([{ id: crypto.randomUUID(), variantId: stockVariants[0]?.variant.id ?? "", actualStock: stockVariants[0]?.variant.stock ?? 0 }]);
    setStockPage("historial");
  };
  const startBatchCorrection = (operation: (typeof historyOperations)[number]) => {
    if (!operation.lines[0].operationId) return;
    setBatchLines(operation.lines.map((line) => {
      const current = findStockVariant(line.variantId);
      return { id: crypto.randomUUID(), variantId: line.variantId, actualStock: current?.variant.stock ?? 0 };
    }));
    setBatchReason(`Correccion de ${operation.number}: `);
    setCorrectionOfOperationId(operation.id);
    setMovementStatus(`Vas a crear una correccion nueva vinculada a ${operation.number}. El original no se modifica.`);
    setStockPage("movimiento");
  };
  const voidBatch = (operation: (typeof historyOperations)[number]) => {
    if (!historyAuditReason.trim()) {
      setHistoryAuditStatus("Escribi un motivo de auditoria antes de anular.");
      return;
    }
    if (!window.confirm(`Anular ${operation.number}? El stock se revertira y la operacion quedara en el historial.`)) return;
    const success = voidStockMovementBatch(operation.id, historyAuditReason, activeRole);
    setHistoryAuditStatus(success ? `${operation.number} fue anulado y el historial se conserva.` : "No se pudo anular. Solo el dueño puede hacerlo y el stock no puede quedar negativo.");
    if (success) setHistoryAuditReason("");
  };
  const submitVariant = () => updateVariant({ variantId: variantDraftId, ...variantDraft });
  const submitNewVariant = async () => {
    setVariantStatus("Guardando variante...");
    const saved = await addVariant(newVariant);
    setVariantStatus(saved ? "Variante agregada y sincronizada." : "No se pudo agregar. Revisa el SKU y los datos.");
    if (saved) {
      setNewVariant((current) => ({ ...current, name: "", sku: "", barcode: "", stock: 0, cost: 0, price: 0 }));
    }
  };
  const submitImport = () => {
    const count = importProducts(parseImportRows(importText));
    setImportedCount(count);
    if (count) {
      setImportText("");
      setStockPage("control");
    }
  };
  const startProductAdjustment = (product: Product) => {
    setBatchLines(product.variants.map((variant) => ({ id: crypto.randomUUID(), variantId: variant.id, actualStock: variant.stock })));
    setBatchProductQueries({});
    setBatchReason("");
    setMovementStatus("");
    setCorrectionOfOperationId(undefined);
    setStockPage("movimiento");
  };
  const stockTabs: { id: StockPage; label: string; icon: typeof Package }[] = [
    { id: "control", label: "Productos", icon: Package },
    { id: "alta", label: "Nuevo producto", icon: PlusCircle },
    { id: "movimiento", label: "Ajustar stock", icon: MinusCircle },
    { id: "variante", label: "Variantes", icon: PencilSimple },
    { id: "importacion", label: "Importar", icon: ListBullets },
    { id: "historial", label: "Historial", icon: ClockCounterClockwise }
  ];

  return (
    <section className={clsx("workspace", stockPage === "control" && "stock-control-page")}>
      <div className="stock-workspace">
        <div className="stock-topbar" aria-label="Secciones de stock">
          {stockTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button key={tab.id} className={clsx("stock-tab", stockPage === tab.id && "active")} onClick={() => { setCreatedProductName(""); setStockPage(tab.id); }}>
                <Icon size={18} weight="duotone" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        {stockPage === "control" && (
        <div className="inventory-workspace">
          <header className="command-header inventory-command-header">
            <div>
              <span>Inventario</span>
              <h2>Productos y stock</h2>
              <p>{products.length} producto(s){canSeeSupplier ? ` · Valorización a costo ${formatMoney(inventoryValuation)}` : ""}</p>
            </div>
          </header>
          {createdProductName && <div className="persistence-notice" role="status">Producto guardado: {createdProductName}.</div>}
          <div className="inventory-toolbar">
            <label className="search-field">
              <MagnifyingGlass size={17} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por producto, descripción, SKU o código" />
            </label>
            <label>
              <span className="sr-only">Estado de stock</span>
              <select value={stockStatusFilter} onChange={(event) => setStockStatusFilter(event.target.value as typeof stockStatusFilter)} aria-label="Filtrar por estado de stock">
                <option value="todos">Todos los estados</option>
                <option value="normal">Stock normal</option>
                <option value="bajo">Stock bajo</option>
                <option value="agotado">Agotado</option>
              </select>
            </label>
            <strong>{filteredInventoryRows.length} resultados</strong>
          </div>
          <div className={clsx("inventory-table", canSeeSupplier && "can-see-cost")} tabIndex={0} aria-label="Lista desplazable de productos y stock">
            <div className="inventory-row inventory-head">
              <span>Producto</span><span>Categoría</span>{canSeeSupplier && <span>Costo</span>}<span>Precio</span><span>Stock</span><span>Estado</span><span />
            </div>
            {filteredInventoryRows.map(({ product, totalStock, totalCost, status, primaryVariant }) => (
              <article className="inventory-row" key={product.id}>
                <div className="inventory-product-cell">
                  {product.imageUrl ? <img src={product.imageUrl} alt="" /> : <span className="inventory-image-placeholder"><Package size={18} /></span>}
                  <div><strong>{product.name}</strong><span>{primaryVariant?.sku || primaryVariant?.barcode || "Sin código"}{product.variants.length > 1 ? ` · ${product.variants.length} variantes` : ""}</span></div>
                </div>
                <span className="inventory-category">{product.category || "Sin categoría"}</span>
                {canSeeSupplier && <span className="inventory-cost">{formatMoney(totalCost)}</span>}
                <strong className="inventory-price">{formatMoney(primaryVariant?.price ?? 0)}</strong>
                <span className="inventory-stock">{totalStock}</span>
                <span className={clsx("inventory-status", status)}>{status === "normal" ? "Normal" : status === "bajo" ? "Stock bajo" : "Agotado"}</span>
                <div className="inventory-actions">
                  <button className="text-action" onClick={() => startProductAdjustment(product)}>Ajustar</button>
                  <button className="icon-button" onClick={() => onEditProduct(product.id)} aria-label={`Editar ${product.name}`} title={`Editar ${product.name}`}><PencilSimple size={18} /></button>
                </div>
              </article>
            ))}
            {!filteredInventoryRows.length && <div className="inventory-empty">No hay productos que coincidan con los filtros.</div>}
          </div>
        </div>
        )}
        {stockPage === "alta" && (
          <Panel title="Alta de producto">
            <form className="form-grid one compact" onSubmit={submitProduct} noValidate>
              {!canSeeSupplier && <p role="status">Para agregar productos, ingresá con una cuenta de dueño o administrador.</p>}
              <fieldset className="form-grid one compact product-create-fields" disabled={!canSeeSupplier || isSavingNewProduct || Boolean(pendingProductId)}>
                <label>
                  Producto
                  <input value={newProduct.name} onChange={(event) => setNewProduct({ ...newProduct, name: event.target.value })} placeholder="Ej: Llavero personalizado" />
                </label>
                <div className={clsx("form-grid", canSeeSupplier ? "two" : "one")}>
                  <label>
                    Categoria
                    <select value={newProduct.category} onChange={(event) => setNewProduct({ ...newProduct, category: event.target.value })}>
                      <option value="">Sin categoria</option>
                      {availableCategories.map((category) => (
                        <option key={category} value={category}>{category}</option>
                      ))}
                      <option value="__new">Agregar nueva categoria</option>
                    </select>
                  </label>
                  {newProduct.category === "__new" && (
                    <label>
                      Nueva categoria
                      <input value={newCategoryName} onChange={(event) => setNewCategoryName(event.target.value)} placeholder="Ej: Marroquineria" />
                    </label>
                  )}
                  {canSeeSupplier && <label>
                    Proveedor
                    <input value={newProduct.supplier} onChange={(event) => setNewProduct({ ...newProduct, supplier: event.target.value })} placeholder="Proveedor" />
                  </label>}
                </div>
                <div className="product-photo-uploader">
                  <label className="secondary-action">
                    <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => uploadNewProductPhotos(event.target.files)} />
                    <PlusCircle size={18} /> Agregar fotos
                  </label>
                  <span className="muted-text">{newProductImageStatus || "Podés seleccionar varias imágenes JPG, PNG o WebP."}</span>
                  {newProduct.imageUrls.length > 0 && (
                    <div className="new-product-photo-grid">
                      {newProduct.imageUrls.map((url, index) => (
                        <div key={url}>
                          <img src={url} alt={`Foto ${index + 1}`} />
                          <button type="button" title="Quitar foto" onClick={() => setNewProduct((current) => {
                            const next = current.imageUrls.filter((item) => item !== url);
                            return { ...current, imageUrls: next, imageUrl: next[0] ?? "" };
                          })}><Trash size={16} /></button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <label>
                  Descripcion publicable
                  <input value={newProduct.description} onChange={(event) => setNewProduct({ ...newProduct, description: event.target.value })} placeholder="Texto corto para catalogo" />
                </label>
                <SeoGuidance
                  name={newProduct.name}
                  description={newProduct.description}
                  seoTitle={newProduct.seoTitle}
                  seoDescription={newProduct.seoDescription}
                  onTitleChange={(seoTitle) => setNewProduct({ ...newProduct, seoTitle })}
                  onDescriptionChange={(seoDescription) => setNewProduct({ ...newProduct, seoDescription })}
                />
                <div className="form-grid two">
                  <label>
                    Variante
                    <input value={newProduct.variantName} onChange={(event) => setNewProduct({ ...newProduct, variantName: event.target.value })} />
                  </label>
                  <label>
                    SKU
                    <input value={newProduct.sku} onChange={(event) => setNewProduct({ ...newProduct, sku: event.target.value })} placeholder="Código interno único" />
                  </label>
                </div>
                <label>
                  Codigo de barra
                  <input value={newProduct.barcode} onChange={(event) => setNewProduct({ ...newProduct, barcode: event.target.value })} placeholder="Opcional" />
                </label>
                <div className="form-grid four">
                  <label>
                    Stock
                    <input type="number" min={0} value={newProduct.stock} onChange={(event) => setNewProduct({ ...newProduct, stock: Number(event.target.value) })} />
                  </label>
                  <label>
                    Min.
                    <input type="number" min={0} value={newProduct.lowStockAt} onChange={(event) => setNewProduct({ ...newProduct, lowStockAt: Number(event.target.value) })} />
                  </label>
                  <label>
                    Costo
                    <input type="number" min={0} value={newProduct.cost} onChange={(event) => setNewProduct({ ...newProduct, cost: Number(event.target.value) })} />
                  </label>
                  <label>
                    Precio
                    <input type="number" min={0} value={newProduct.price} onChange={(event) => setNewProduct({ ...newProduct, price: Number(event.target.value) })} />
                  </label>
                </div>
                <label className="check-row">
                  <input type="checkbox" checked={newProduct.publishable} onChange={(event) => setNewProduct({ ...newProduct, publishable: event.target.checked })} />
                  Preparar para catalogo online
                </label>
              </fieldset>
              <button type="submit" className="primary-action" disabled={!canSeeSupplier || isSavingNewProduct || isUploadingNewProductImages}>
                <PlusCircle size={19} /> {pendingProductId ? "Reintentar alta" : "Crear producto"}
              </button>
              {productSaveStatus && <span role={isSavingNewProduct ? "status" : "alert"}>{productSaveStatus}</span>}
              {pendingProductId && !isSavingNewProduct && <span className="muted-text">Si el código quedó duplicado, podés corregirlo desde Variantes y reintentar esta misma alta.</span>}
            </form>
          </Panel>
        )}
        {stockPage === "movimiento" && (
          <Panel title={correctionOfOperationId ? "Corregir movimiento de stock" : "Conteo y ajuste de stock"}>
            <div className="batch-intro">
              <strong>{correctionOfOperationId ? "Correccion segura" : "Una sola operacion, varios productos"}</strong>
              <span>{correctionOfOperationId ? "Se creara un nuevo ajuste vinculado. El movimiento original se conserva para auditoria." : "Cargá el stock real contado. El sistema calcula automaticamente cada suma o resta."}</span>
            </div>
            {stockVariants.length ? <div className="batch-lines" aria-label="Lineas del movimiento de stock">
              {batchLines.map((line, index) => {
                const selected = findStockVariant(line.variantId);
                const difference = line.actualStock - (selected?.variant.stock ?? 0);
                const lineSearch = batchProductQueries[line.id]?.trim().toLowerCase() ?? "";
                const lineOptions = lineSearch ? stockVariants.filter(({ product, variant }) => productVariantSearchText(product, variant).includes(lineSearch)) : stockVariants;
                return (
                  <div className="batch-line" key={line.id}>
                    <div className="batch-line-heading">
                      <strong>Producto {index + 1}</strong>
                      {batchLines.length > 1 && <button className="icon-button danger-icon" title="Quitar producto" aria-label={`Quitar producto ${index + 1}`} onClick={() => setBatchLines((current) => current.filter((item) => item.id !== line.id))}><Trash size={17} /></button>}
                    </div>
                    <label className="batch-product-search">
                      Buscar producto
                      <input value={batchProductQueries[line.id] ?? ""} onChange={(event) => setBatchProductQueries((current) => ({ ...current, [line.id]: event.target.value }))} placeholder="Nombre, descripcion, SKU o codigo" />
                    </label>
                    <label className="batch-product-select">
                      Producto y variante
                      <select value={line.variantId} onChange={(event) => updateBatchLine(line.id, { variantId: event.target.value })}>
                        {(lineOptions.length ? lineOptions : stockVariants).map(({ product, variant }) => <option key={variant.id} value={variant.id}>{product.name} · {variant.name} · {variant.sku || variant.barcode || "Sin codigo"}</option>)}
                      </select>
                    </label>
                    <div className="batch-product-info">
                      <span><small>Codigo</small><strong>{selected?.variant.sku || selected?.variant.barcode || "Sin codigo"}</strong></span>
                      <span><small>Descripcion</small><strong>{selected?.product.description || "Sin descripcion cargada"}</strong></span>
                    </div>
                    <div className="batch-stock-fields">
                      <div><span>Stock actual</span><strong>{selected?.variant.stock ?? 0}</strong></div>
                      <label>Stock real contado<input aria-label={`Stock real producto ${index + 1}`} type="number" min={0} value={line.actualStock} onChange={(event) => updateBatchLine(line.id, { actualStock: Math.max(0, Number(event.target.value)) })} /></label>
                      <div className={clsx("batch-difference", difference > 0 && "positive", difference < 0 && "negative")}>
                        <span>Impacto</span>
                        <strong>{difference > 0 ? `Suma ${difference}` : difference < 0 ? `Resta ${Math.abs(difference)}` : "Sin cambio"}</strong>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div> : <div className="empty-lines">Primero cargá un producto o una variante para poder registrar su conteo.</div>}
            <div className="batch-actions">
              <button className="secondary-action" onClick={addBatchLine} disabled={!stockVariants.length}><PlusCircle size={18} /> Agregar producto</button>
              <label>
                Motivo de la operacion
                <input value={batchReason} onChange={(event) => setBatchReason(event.target.value)} placeholder="Ej: conteo semanal de salon" />
              </label>
              <button className="primary-action" onClick={submitMovementBatch} disabled={!batchLines.length || batchLines.some((line) => !line.variantId) || !batchLines.some((line) => line.actualStock !== (findStockVariant(line.variantId)?.variant.stock ?? 0))}>
                <CheckCircle size={19} /> Registrar operacion de stock
              </button>
            </div>
            {movementStatus && <span className="muted-text batch-status">{movementStatus}</span>}
          </Panel>
        )}
        {stockPage === "variante" && (
          <Panel title={variantMode === "editar" ? "Editar variante" : "Agregar variante"}>
            <div className="segmented-control variant-mode-control" aria-label="Modo de variante">
              <button className={clsx(variantMode === "editar" && "active")} onClick={() => setVariantMode("editar")}>Editar existente</button>
              <button className={clsx(variantMode === "crear" && "active")} onClick={() => setVariantMode("crear")}>Agregar nueva</button>
            </div>
            {variantMode === "editar" ? (
            <div className="form-grid one compact">
              <label>
                Variante
                <select value={variantDraftId} onChange={(event) => setVariantDraftId(event.target.value)}>
                  {variantOptions(products)}
                </select>
              </label>
              <div className="form-grid two">
                <label>
                  Nombre
                  <input value={variantDraft.name} onChange={(event) => setVariantDraft({ ...variantDraft, name: event.target.value })} />
                </label>
                <label>
                  SKU
                  <input value={variantDraft.sku} onChange={(event) => setVariantDraft({ ...variantDraft, sku: event.target.value })} />
                </label>
              </div>
              <label>
                Codigo de barra
                <input value={variantDraft.barcode} onChange={(event) => setVariantDraft({ ...variantDraft, barcode: event.target.value })} />
              </label>
              <div className="form-grid three">
                <label>
                  Min.
                  <input type="number" min={0} value={variantDraft.lowStockAt} onChange={(event) => setVariantDraft({ ...variantDraft, lowStockAt: Number(event.target.value) })} />
                </label>
                <label>
                  Costo
                  <input type="number" min={0} value={variantDraft.cost} onChange={(event) => setVariantDraft({ ...variantDraft, cost: Number(event.target.value) })} />
                </label>
                <label>
                  Precio
                  <input type="number" min={0} value={variantDraft.price} onChange={(event) => setVariantDraft({ ...variantDraft, price: Number(event.target.value) })} />
                </label>
              </div>
              <button className="secondary-action full" onClick={submitVariant} disabled={!variantDraftId || !variantDraft.name.trim() || !variantDraft.sku.trim()}>
                <PencilSimple size={18} /> Guardar variante
              </button>
            </div>
            ) : (
              <div className="form-grid one compact">
                <label>
                  Producto
                  <select value={newVariant.productId} onChange={(event) => setNewVariant({ ...newVariant, productId: event.target.value })}>
                    {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
                  </select>
                </label>
                <div className="form-grid two">
                  <label>Nombre<input value={newVariant.name} onChange={(event) => setNewVariant({ ...newVariant, name: event.target.value })} placeholder="Color, tamaño o modelo" /></label>
                  <label>SKU<input value={newVariant.sku} onChange={(event) => setNewVariant({ ...newVariant, sku: event.target.value })} /></label>
                </div>
                <label>Código de barra<input value={newVariant.barcode} onChange={(event) => setNewVariant({ ...newVariant, barcode: event.target.value })} /></label>
                <div className="form-grid four">
                  <label>Stock<input type="number" min={0} value={newVariant.stock} onChange={(event) => setNewVariant({ ...newVariant, stock: Number(event.target.value) })} /></label>
                  <label>Mínimo<input type="number" min={0} value={newVariant.lowStockAt} onChange={(event) => setNewVariant({ ...newVariant, lowStockAt: Number(event.target.value) })} /></label>
                  <label>Costo<input type="number" min={0} value={newVariant.cost} onChange={(event) => setNewVariant({ ...newVariant, cost: Number(event.target.value) })} /></label>
                  <label>Precio<input type="number" min={0} value={newVariant.price} onChange={(event) => setNewVariant({ ...newVariant, price: Number(event.target.value) })} /></label>
                </div>
                <button className="primary-action" onClick={submitNewVariant} disabled={!newVariant.productId || !newVariant.name.trim() || !newVariant.sku.trim() || newVariant.price <= 0}>
                  <PlusCircle size={18} /> Agregar variante
                </button>
                {variantStatus && <span className="muted-text">{variantStatus}</span>}
              </div>
            )}
          </Panel>
        )}
        {stockPage === "importacion" && (
          <Panel title="Importacion masiva">
            <div className="form-grid one compact">
              <label>
                Productos
                <textarea value={importText} onChange={(event) => setImportText(event.target.value)} placeholder="Nombre;Categoria;Proveedor;SKU;Precio;Costo;Stock" />
              </label>
              <button className="secondary-action full" onClick={submitImport} disabled={!importText.trim()}>
                <PlusCircle size={18} /> Importar productos
              </button>
              <span className="muted-text">{importedCount ? `${importedCount} producto(s) importado(s).` : "Formato: Nombre;Categoria;Proveedor;SKU;Precio;Costo;Stock"}</span>
            </div>
          </Panel>
        )}
        {stockPage === "historial" && (
          <Panel title="Historial de movimientos">
            <div className="history-toolbar">
              <label className="search-field history-search">
                <MagnifyingGlass size={17} />
                <input aria-label="Buscar en historial de stock" value={historyQuery} onChange={(event) => updateHistoryFilter(() => setHistoryQuery(event.target.value))} placeholder="Buscar producto o motivo" />
              </label>
              <label className="history-filter">
                <span>Tipo</span>
                <select value={historyType} onChange={(event) => updateHistoryFilter(() => setHistoryType(event.target.value as StockMovementType | "todos"))}>
                  <option value="todos">Todos los tipos</option>
                  {Object.entries(stockMovementLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
                </select>
              </label>
              <label className="history-filter">
                <span>Periodo</span>
                <select value={historyPeriod} onChange={(event) => updateHistoryFilter(() => setHistoryPeriod(event.target.value as "todos" | "7" | "30" | "90"))}>
                  <option value="todos">Todo el historial</option>
                  <option value="7">Ultimos 7 dias</option>
                  <option value="30">Ultimos 30 dias</option>
                  <option value="90">Ultimos 90 dias</option>
                </select>
              </label>
            </div>
            <div className="history-summary">
              <strong>{filteredMovements.length} movimiento(s)</strong>
              <span>{visibleOperations.length === historyOperations.length ? "Historial completo visible" : `Mostrando ${visibleOperations.length} de ${historyOperations.length} operaciones`}</span>
            </div>
            {activeRole === "dueno" && (
              <div className="stock-audit-bar">
                <label>Motivo de auditoria<input value={historyAuditReason} onChange={(event) => setHistoryAuditReason(event.target.value)} placeholder="Obligatorio para anular un movimiento" /></label>
                <span>Por ahora se confirma con motivo. El codigo de autorizacion se agregara en la siguiente etapa.</span>
              </div>
            )}
            {historyAuditStatus && <div className="audit-status">{historyAuditStatus}</div>}
            {visibleOperations.length ? (
              <div className="movement-list history-list">
                {visibleOperations.map((operation) => {
                  const total = operation.lines.reduce((sum, item) => sum + item.quantity, 0);
                  const isExpanded = expandedOperationId === operation.id;
                  const canAuditOperation = activeRole === "dueno" && Boolean(operation.lines[0].operationId) && !operation.voided;
                  return (
                    <div className={clsx("history-operation", operation.voided && "voided")} key={operation.id}>
                      <div className="history-operation-summary">
                        <div>
                          <strong>{operation.number}</strong>
                          <span>{operation.reason} · {operation.lines.length} producto(s) · {formatDistanceToNow(new Date(operation.createdAt), { addSuffix: true, locale: es })}{operation.voided ? " · Anulado" : ""}</span>
                        </div>
                        <strong className={total > 0 ? "positive" : total < 0 ? "negative" : ""}>{total > 0 ? `+${total}` : total || "0"}</strong>
                      </div>
                      <div className="history-operation-actions">
                        <button className="text-action" onClick={() => setExpandedOperationId((current) => current === operation.id ? null : operation.id)}>{isExpanded ? "Ocultar detalle" : "Ver detalle"}</button>
                        {canAuditOperation && <button className="text-action" onClick={() => startBatchCorrection(operation)}>Corregir</button>}
                        {canAuditOperation && <button className="text-action danger-text" onClick={() => voidBatch(operation)}>Anular</button>}
                      </div>
                      {isExpanded && <div className="history-operation-lines">
                        {operation.lines.map((item) => <div key={item.id}><span>{historyVariants.get(item.variantId) ?? "Variante no encontrada"}</span><strong className={item.quantity > 0 ? "positive" : "negative"}>{item.quantity > 0 ? `+${item.quantity}` : item.quantity}</strong></div>)}
                      </div>}
                    </div>
                  );
                })}
              </div>
            ) : <div className="empty-lines">No hay movimientos que coincidan con estos filtros.</div>}
            {visibleOperations.length < historyOperations.length && (
              <div className="history-actions">
                <button className="secondary-action" onClick={() => setVisibleHistoryCount((count) => Math.min(count + 20, historyOperations.length))}>Cargar 20 mas</button>
                <button className="text-action" onClick={() => setVisibleHistoryCount(historyOperations.length)}>Mostrar todos</button>
              </div>
            )}
          </Panel>
        )}
      </div>
    </section>
  );
}

function Purchases() {
  const products = useStore((state) => state.products);
  const suppliers = useStore((state) => state.suppliers).filter((supplier) => !supplier.deletedAt);
  const purchaseReceipts = useStore((state) => state.purchaseReceipts);
  const supplierPayments = useStore((state) => state.supplierPayments);
  const operationAuditEntries = useStore((state) => state.operationAuditEntries);
  const activeRole = useStore((state) => state.activeRole);
  const addPurchaseReceipt = useStore((state) => state.addPurchaseReceipt);
  const updatePurchaseReceipt = useStore((state) => state.updatePurchaseReceipt);
  const deletePurchaseReceipt = useStore((state) => state.deletePurchaseReceipt);
  const restorePurchaseReceipt = useStore((state) => state.restorePurchaseReceipt);
  const addSupplierPayment = useStore((state) => state.addSupplierPayment);
  const [savedDraft] = useState(loadPurchaseDraft);
  const [purchasePage, setPurchasePage] = useState<PurchasePage>(savedDraft?.purchasePage ?? "factura");
  const [receiptView, setReceiptView] = useState<PurchaseReceiptView>("comprobantes");
  const [editingReceipt, setEditingReceipt] = useState<PurchaseReceipt | null>(null);
  const draftBeforeEdit = useRef<PurchaseDraft | null>(null);
  const [purchaseStatus, setPurchaseStatus] = useState("");
  const [documentType, setDocumentType] = useState<PurchaseDocumentType>(savedDraft?.documentType ?? "factura");
  const [documentNumber, setDocumentNumber] = useState(savedDraft?.documentNumber ?? "");
  const [purchaseDate, setPurchaseDate] = useState(() => savedDraft?.purchaseDate ?? toDateInputValue());
  const [purchaseProductQuery, setPurchaseProductQuery] = useState(savedDraft?.purchaseProductQuery ?? "");
  const [supplierChoice, setSupplierChoice] = useState(savedDraft?.supplierChoice ?? suppliers[0]?.id ?? "nuevo");
  const [newSupplierName, setNewSupplierName] = useState(savedDraft?.newSupplierName ?? "");
  const [variantId, setVariantId] = useState(savedDraft?.variantId ?? products[0]?.variants[0]?.id ?? "");
  const [quantity, setQuantity] = useState(savedDraft?.quantity ?? 1);
  const [unitCost, setUnitCost] = useState(savedDraft?.unitCost ?? products[0]?.variants[0]?.cost ?? 0);
  const [vatInputMode, setVatInputMode] = useState<PurchaseVatInputMode>(savedDraft?.vatInputMode ?? "con_iva");
  const [vatRate, setVatRate] = useState(savedDraft?.vatRate ?? 21);
  const [shippingCost, setShippingCost] = useState(savedDraft?.shippingCost ?? 0);
  const [shippingNote, setShippingNote] = useState(savedDraft?.shippingNote ?? "");
  const [discountAmount, setDiscountAmount] = useState(savedDraft?.discountAmount ?? 0);
  const [discountReason, setDiscountReason] = useState(savedDraft?.discountReason ?? "");
  const [totalAdjustment, setTotalAdjustment] = useState(savedDraft?.totalAdjustment ?? 0);
  const [markPurchasePaid, setMarkPurchasePaid] = useState(false);
  const [purchasePaymentLines, setPurchasePaymentLines] = useState(() => [newPurchasePaymentLine()]);
  const [purchasePaymentStatus, setPurchasePaymentStatus] = useState("");
  const [autoCostPulse, setAutoCostPulse] = useState(false);
  const [lines, setLines] = useState<PurchaseLine[]>(savedDraft?.lines ?? []);
  const [paymentReceiptId, setPaymentReceiptId] = useState("");
  const [registeredPaymentLines, setRegisteredPaymentLines] = useState(() => [newPurchasePaymentLine()]);
  const [registeredPaymentStatus, setRegisteredPaymentStatus] = useState("");
  const [aiExpected, setAiExpected] = useState(savedDraft?.aiExpected ?? "");
  const [aiSource, setAiSource] = useState(savedDraft?.aiSource ?? "");
  const [aiFileName, setAiFileName] = useState(savedDraft?.aiFileName ?? "");
  const [aiDraftLines, setAiDraftLines] = useState<PurchaseLine[]>(savedDraft?.aiDraftLines ?? []);
  const [aiStatus, setAiStatus] = useState("Esperando comprobante.");
  const selected = findProductVariant(products, variantId);
  const isFacturaA = documentType === "factura_a";
  const vatPreview = calculatePurchaseVat(unitCost, quantity, isFacturaA ? vatRate : 0, vatInputMode);
  const purchaseProductOptions = products.flatMap((product) => product.variants.map((variant) => ({ product, variant }))).filter(({ product, variant }) => productVariantSearchText(product, variant).includes(purchaseProductQuery.trim().toLowerCase()));
  const visiblePurchaseProductOptions = purchaseProductOptions.length ? purchaseProductOptions : products.flatMap((product) => product.variants.map((variant) => ({ product, variant })));
  const activePurchaseReceipts = purchaseReceipts.filter((receipt) => !receipt.deletedAt);
  const deletedPurchaseReceipts = purchaseReceipts.filter((receipt) => receipt.deletedAt);
  const purchaseHistory = operationAuditEntries.filter((entry) => entry.entityType === "compra");
  const receiptPaymentStates = useMemo(
    () => getPurchasePaymentStates(activePurchaseReceipts, supplierPayments),
    [activePurchaseReceipts, supplierPayments]
  );
  const totals = calculatePurchaseTotals({ lines, shippingCost, discountAmount, totalAdjustment });
  const purchaseTotal = totals.total;
  const linkedPayments = editingReceipt ? supplierPayments.filter((payment) => payment.receiptId === editingReceipt.id) : [];
  const purchaseSupplier = editingReceipt && linkedPayments.length ? editingReceipt.supplier : resolveSupplierName(suppliers, supplierChoice, newSupplierName);
  const lineDiscountTotal = roundPurchaseMoney(lines.reduce((sum, line) => sum + (line.discountAmount ?? 0), 0));
  const selectedPaymentReceipt = activePurchaseReceipts.find((receipt) => receipt.id === paymentReceiptId);
  const selectedReceiptPayments = supplierPayments.filter((payment) => payment.receiptId === paymentReceiptId);
  const selectedReceiptPaid = selectedReceiptPayments.reduce((sum, payment) => sum + payment.amount, 0);
  const selectedReceiptBalance = Math.max((selectedPaymentReceipt?.total ?? 0) - selectedReceiptPaid, 0);
  const hasPurchaseDraft = Boolean(
    documentNumber.trim() || purchaseProductQuery.trim() || newSupplierName.trim() || lines.length || shippingCost || shippingNote.trim() || discountAmount || discountReason.trim() || totalAdjustment || aiExpected.trim() || aiSource.trim() || aiFileName || aiDraftLines.length
  );
  useEffect(() => {
    if (!variantId) {
      setAutoCostPulse(false);
      return;
    }
    setAutoCostPulse(true);
    const timer = window.setTimeout(() => setAutoCostPulse(false), 650);
    return () => window.clearTimeout(timer);
  }, [variantId]);
  const supplierBalances = suppliers.map((supplier) => {
    const purchasesTotal = activePurchaseReceipts.filter((receipt) => receipt.supplier === supplier.name).reduce((sum, receipt) => sum + receipt.total, 0);
    const paymentsTotal = supplierPayments.filter((payment) => payment.supplier === supplier.name).reduce((sum, payment) => sum + payment.amount, 0);
    return { supplier: supplier.name, balance: purchasesTotal - paymentsTotal, purchasesTotal, paymentsTotal };
  });

  const draft = useMemo<PurchaseDraft>(() => ({
    purchasePage: purchasePage === "precarga" ? "precarga" : "factura",
    documentType, documentNumber, purchaseDate, purchaseProductQuery, supplierChoice, newSupplierName, variantId, quantity, unitCost,
    vatInputMode, vatRate, shippingCost, shippingNote, discountAmount, discountReason, totalAdjustment, lines, aiExpected, aiSource, aiFileName, aiDraftLines
  }), [purchasePage, documentType, documentNumber, purchaseDate, purchaseProductQuery, supplierChoice, newSupplierName, variantId, quantity, unitCost, vatInputMode, vatRate, shippingCost, shippingNote, discountAmount, discountReason, totalAdjustment, lines, aiExpected, aiSource, aiFileName, aiDraftLines]);

  const resetPurchaseForm = (restored?: PurchaseDraft | null) => {
    setEditingReceipt(null);
    setDocumentType(restored?.documentType ?? documentType);
    setDocumentNumber(restored?.documentNumber ?? "");
    setPurchaseDate(restored?.purchaseDate ?? toDateInputValue());
    setPurchaseProductQuery(restored?.purchaseProductQuery ?? "");
    setSupplierChoice(restored?.supplierChoice ?? suppliers[0]?.id ?? "nuevo");
    setNewSupplierName(restored?.newSupplierName ?? "");
    setVariantId(restored?.variantId ?? products[0]?.variants[0]?.id ?? "");
    setQuantity(restored?.quantity ?? 1);
    setUnitCost(restored?.unitCost ?? products[0]?.variants[0]?.cost ?? 0);
    setVatInputMode(restored?.vatInputMode ?? "con_iva");
    setVatRate(restored?.vatRate ?? 21);
    setShippingCost(restored?.shippingCost ?? 0);
    setShippingNote(restored?.shippingNote ?? "");
    setDiscountAmount(restored?.discountAmount ?? 0);
    setDiscountReason(restored?.discountReason ?? "");
    setTotalAdjustment(restored?.totalAdjustment ?? 0);
    setMarkPurchasePaid(false);
    setPurchasePaymentLines([newPurchasePaymentLine()]);
    setPurchasePaymentStatus("");
    setPurchaseStatus("");
    setLines(restored?.lines ?? []);
    if (!restored) clearPurchaseDraft();
  };
  const leaveReceiptEdit = () => {
    resetPurchaseForm(draftBeforeEdit.current);
    draftBeforeEdit.current = null;
  };
  useEffect(() => {
    if (editingReceipt) return;
    if (hasPurchaseDraft) savePurchaseDraft(draft);
    else clearPurchaseDraft();
  }, [draft, editingReceipt, hasPurchaseDraft]);
  useEffect(() => {
    if (!hasPurchaseDraft || editingReceipt) return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [editingReceipt, hasPurchaseDraft]);
  const editReceipt = (receipt: PurchaseReceipt) => {
    const supplier = suppliers.find((item) => item.name.toLowerCase() === receipt.supplier.toLowerCase());
    draftBeforeEdit.current = draft;
    setEditingReceipt(receipt);
    setPurchaseStatus("");
    setVariantId("");
    setPurchaseProductQuery("");
    setQuantity(1);
    setUnitCost(0);
    setDocumentType(receipt.documentType);
    setDocumentNumber(receipt.documentNumber);
    setPurchaseDate(toDateInputValue(new Date(receipt.createdAt)));
    setSupplierChoice(supplier?.id ?? "nuevo");
    setNewSupplierName(supplier ? "" : receipt.supplier);
    setShippingCost(receipt.shippingCost);
    setShippingNote(receipt.shippingNote);
    setDiscountAmount(receipt.discountAmount ?? 0);
    setDiscountReason(receipt.discountReason ?? "");
    setTotalAdjustment(receipt.totalAdjustment ?? 0);
    setLines(receipt.lines);
    setVatInputMode(receipt.lines[0]?.unitCostIncludesVat === false ? "sin_iva" : "con_iva");
    setVatRate(receipt.lines[0]?.vatRate ?? 21);
    setMarkPurchasePaid(false);
    setPurchasePaymentLines([newPurchasePaymentLine()]);
    setPurchasePaymentStatus("");
    setPurchasePage("editar");
  };
  const selectPurchaseProduct = (id: string) => {
    setVariantId(id);
    setUnitCost(visiblePurchaseProductOptions.find(({ variant }) => variant.id === id)?.variant.cost ?? 0);
  };
  const changeLineAmount = (variant: string, change: (line: PurchaseLine) => PurchaseLine) => {
    setLines((current) => current.map((line) => line.variantId === variant ? change(line) : line));
  };
  const addLine = () => {
    if (!selected || !Number.isInteger(quantity) || quantity < 1 || unitCost < 0) return;
    const next = buildPurchaseLine(selected.product, selected.variant, quantity, unitCost, isFacturaA ? vatRate : 0, vatInputMode);
    setLines((current) => mergePurchaseLine(current, next));
    setVariantId("");
    setPurchaseProductQuery("");
    setQuantity(1);
    setUnitCost(0);
  };
  const submitReceipt = () => {
    setPurchaseStatus("");
    if (!totals.valid) return;
    if (editingReceipt && !sameOperationalValue(editingReceipt, useStore.getState().purchaseReceipts.find((receipt) => receipt.id === editingReceipt.id))) {
      setPurchaseStatus("Esta compra cambió mientras la editabas. Volvé a abrirla desde Compras recientes.");
      return;
    }
    const payments = purchasePaymentLines.filter((payment) => payment.amount > 0);
    const paidAmount = payments.reduce((sum, payment) => sum + payment.amount, 0);
    if (markPurchasePaid && roundPurchaseMoney(paidAmount) !== purchaseTotal) {
      setPurchasePaymentStatus(`Los pagos deben sumar ${formatPurchaseMoney(purchaseTotal)} para marcar esta compra como pagada.`);
      return;
    }
    const input = { documentType, documentNumber, purchaseDate, supplier: purchaseSupplier, lines, shippingCost, shippingNote, discountAmount, discountReason, totalAdjustment, payments: markPurchasePaid ? payments : undefined };
    const saved = editingReceipt ? updatePurchaseReceipt(editingReceipt.id, input, activeRole) : addPurchaseReceipt(input);
    if (!saved) {
      setPurchaseStatus(editingReceipt
        ? "No se pudo guardar la corrección. Revisá los permisos, el stock disponible y el gasto asociado."
        : "No se pudo registrar la compra. Revisá el comprobante y los importes.");
      return;
    }
    if (editingReceipt) leaveReceiptEdit();
    else resetPurchaseForm();
    setPurchasePage("recientes");
  };
  const updatePurchasePaymentLine = (id: string, update: Partial<(typeof purchasePaymentLines)[number]>) => {
    setPurchasePaymentLines((current) => current.map((payment) => payment.id === id ? { ...payment, ...update } : payment));
  };
  const updateRegisteredPaymentLine = (id: string, update: Partial<(typeof registeredPaymentLines)[number]>) => {
    setRegisteredPaymentLines((current) => current.map((payment) => payment.id === id ? { ...payment, ...update } : payment));
  };
  const togglePurchasePaid = (paid: boolean) => {
    setMarkPurchasePaid(paid);
    setPurchasePaymentStatus("");
    if (paid) setPurchasePaymentLines([{ ...newPurchasePaymentLine(), amount: purchaseTotal }]);
  };
  const removeReceipt = (receipt: PurchaseReceipt) => {
    const ok = window.confirm(`Anular ${receipt.number}? Se revierte el stock ingresado por esta compra y queda en historial.`);
    if (ok) deletePurchaseReceipt(receipt.id, activeRole);
  };
  const submitSupplierPayment = () => {
    if (!selectedPaymentReceipt) return;
    const payments = registeredPaymentLines.filter((payment) => payment.amount > 0);
    const total = payments.reduce((sum, payment) => sum + payment.amount, 0);
    if (!payments.length || total > selectedReceiptBalance + 0.01) {
      setRegisteredPaymentStatus(`El pago no puede superar el saldo de ${formatPurchaseMoney(selectedReceiptBalance)}.`);
      return;
    }
    const created = payments.every((payment) => addSupplierPayment({
      supplier: selectedPaymentReceipt.supplier,
      receiptId: selectedPaymentReceipt.id,
      amount: payment.amount,
      paymentMethod: payment.paymentMethod,
      note: payment.note
    }));
    if (!created) {
      setRegisteredPaymentStatus("No se pudo guardar el pago. Revisa el saldo e intenta nuevamente.");
      return;
    }
    setRegisteredPaymentLines([newPurchasePaymentLine()]);
    setRegisteredPaymentStatus("Pago registrado y vinculado a la factura.");
  };
  const readAiFile = (file?: File) => {
    if (!file) return;
    setAiFileName(file.name);
    if (file.type.includes("text") || file.name.endsWith(".csv") || file.name.endsWith(".txt")) {
      const reader = new FileReader();
      reader.onload = () => setAiSource(String(reader.result ?? ""));
      reader.readAsText(file);
      return;
    }
    setAiSource(`Archivo cargado: ${file.name}. Tipo: ${file.type || "sin tipo detectado"}.`);
  };
  const analyzePurchaseWithAi = async () => {
    setAiStatus("Analizando con OpenAI...");
    const comparison = aiExpected.trim() ? " Pedido esperado y recibido cargados para comparar." : " Sin pedido esperado cargado.";
    const aiResult = await analyzePurchaseWithOpenAi({ expected: aiExpected, received: aiSource, fileName: aiFileName, products });
    const draft = aiResult?.lines.length
      ? aiResult.lines
          .map((line) => {
            const found = products.flatMap((product) => product.variants.map((variant) => ({ product, variant }))).find((item) => item.variant.id === line.variantId);
            return found ? buildPurchaseLine(found.product, found.variant, Math.max(Math.round(line.quantity), 1), Math.max(line.unitCost, 0)) : null;
          })
          .filter((line): line is PurchaseLine => Boolean(line))
      : inferPurchaseDraftFromAi(products, `${aiExpected}\n${aiSource}`, aiFileName);
    setAiDraftLines(draft);
    setAiStatus(
      draft.length
        ? `${draft.length} linea(s) detectada(s).${comparison} ${aiResult?.notes ?? "Revisar antes de aplicar."}`
        : "No se detectaron productos conocidos."
    );
  };
  const applyAiDraft = () => {
    setLines((current) => aiDraftLines.reduce((acc, line) => mergePurchaseLine(acc, line), current));
    if (!documentNumber.trim()) setDocumentNumber(aiFileName ? `IA-${aiFileName.replace(/\.[^.]+$/, "").slice(0, 18)}` : `IA-${new Date().toISOString().slice(0, 10)}`);
    setAiStatus("Precarga aplicada. Falta revisar y registrar la compra.");
    setPurchasePage("factura");
  };
  const purchaseTabs: { id: PurchasePage; label: string; icon: typeof Truck }[] = [
    { id: "factura", label: "Factura o remito", icon: Truck },
    { id: "precarga", label: "Precarga", icon: FileText },
    { id: "recientes", label: "Compras recientes", icon: ClockCounterClockwise },
    { id: "eliminadas", label: "Eliminadas", icon: Trash },
    { id: "historial", label: "Historial", icon: ListBullets },
    { id: "cuentas", label: "Cuenta de proveedores", icon: Users },
    { id: "pago", label: "Registrar pago", icon: Wallet }
  ];

  return (
    <section className="workspace">
      <div className="module-workspace">
        <div className="module-topbar" aria-label="Secciones de compras">
          {purchaseTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button key={tab.id} className={clsx("module-tab", purchasePage === tab.id && "active")} onClick={() => {
                if (editingReceipt) leaveReceiptEdit();
                setPurchasePage(tab.id);
              }}>
                <Icon size={18} weight="duotone" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      {purchasePage === "precarga" && (
        <Panel title="Precarga con IA">
          <div className="ai-assistant">
            <div>
              <strong>Subir factura, remito o foto</strong>
              <span>La IA prepara lineas sugeridas y una persona confirma antes de mover stock.</span>
            </div>
            <div className="form-grid two">
              <label>
                Pedido esperado
                <textarea value={aiExpected} onChange={(event) => setAiExpected(event.target.value)} placeholder="Opcional: pegar lo que se pidio al proveedor" />
              </label>
              <label>
                Recibido / comprobante
                <textarea value={aiSource} onChange={(event) => setAiSource(event.target.value)} placeholder="Pegar texto detectado del comprobante o lo que llego" />
              </label>
            </div>
            <div className="form-grid one">
              <label>
                Archivo
                <input type="file" accept="image/*,.pdf,.txt,.csv" onChange={(event) => readAiFile(event.target.files?.[0])} />
              </label>
            </div>
            <div className="edit-actions">
              <button className="secondary-action" onClick={analyzePurchaseWithAi} disabled={!aiSource.trim() && !aiFileName}>
                <FileText size={18} /> Analizar con IA
              </button>
              <button className="primary-action" onClick={applyAiDraft} disabled={!aiDraftLines.length}>
                <CheckCircle size={18} /> Aplicar precarga
              </button>
            </div>
            <span className="muted-text">{aiStatus}</span>
            <PurchaseLines lines={aiDraftLines} onRemove={(variant) => setAiDraftLines((current) => current.filter((line) => line.variantId !== variant))} />
          </div>
        </Panel>
      )}
      {(purchasePage === "factura" || purchasePage === "editar") && (
        <Panel title={editingReceipt ? `Editar ${editingReceipt.number}` : "Factura o remito de compra"}>
          {!editingReceipt && hasPurchaseDraft && (
            <div className="draft-notice">
              <span><ClockCounterClockwise size={17} /> Borrador guardado automáticamente en este dispositivo.</span>
              <button className="secondary-action" onClick={() => resetPurchaseForm()}>Descartar borrador</button>
            </div>
          )}
          <div className="purchase-document-fields">
            <label>
              Proveedor
              <select value={supplierChoice} onChange={(event) => setSupplierChoice(event.target.value)} disabled={linkedPayments.length > 0}>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
                <option value="nuevo">Agregar proveedor rapido</option>
              </select>
            </label>
            <label>
              Tipo de comprobante
              <select value={documentType} onChange={(event) => setDocumentType(event.target.value as PurchaseDocumentType)}>
                <option value="factura">Factura sin clasificar</option>
                <option value="factura_a">Factura A · IVA discriminado</option>
                <option value="factura_b">Factura B</option>
                <option value="factura_c">Factura C</option>
                <option value="remito">Remito</option>
                <option value="ticket">Ticket</option>
                <option value="otro">Otro</option>
              </select>
            </label>
            <label>
              Fecha de compra
              <input type="date" value={purchaseDate} onChange={(event) => setPurchaseDate(event.target.value)} />
            </label>
            <label>
              Numero de comprobante
              <input value={documentNumber} onChange={(event) => setDocumentNumber(event.target.value)} placeholder="Ej: A-0001-00012345" />
            </label>
          </div>
          {supplierChoice === "nuevo" && (
            <div className="inline-notice">
              <label>
                Nuevo proveedor
                <input value={newSupplierName} onChange={(event) => setNewSupplierName(event.target.value)} placeholder="Proveedor mayorista" disabled={linkedPayments.length > 0} />
              </label>
              <span>Al registrar la compra quedará guardado automáticamente en Proveedores.</span>
            </div>
          )}
          <div className="purchase-product-search">
            <label>
              Buscar producto
              <input value={purchaseProductQuery} onChange={(event) => setPurchaseProductQuery(event.target.value)} placeholder="Nombre, descripcion, SKU o codigo de barras" />
            </label>
            <label>
              Producto
              <select value={variantId} onChange={(event) => selectPurchaseProduct(event.target.value)}>
                <option value="">Seleccionar producto</option>
                {visiblePurchaseProductOptions.map(({ product, variant }) => <option key={variant.id} value={variant.id}>{product.name} · {variant.name} · {variant.sku || variant.barcode || "Sin codigo"} · Stock {variant.stock}</option>)}
              </select>
            </label>
          </div>
          {isFacturaA && (
            <section className="vat-entry" aria-label="Discriminación de IVA">
              <div className="vat-entry-controls">
                <label>
                  Importe ingresado
                  <select value={vatInputMode} onChange={(event) => setVatInputMode(event.target.value as PurchaseVatInputMode)}>
                    <option value="con_iva">Precio con IVA</option>
                    <option value="sin_iva">Precio sin IVA</option>
                  </select>
                </label>
                <label>
                  Alícuota IVA
                  <select value={vatRate} onChange={(event) => setVatRate(Number(event.target.value))}>
                    <option value={0}>0%</option>
                    <option value={10.5}>10,5%</option>
                    <option value={21}>21%</option>
                    <option value={27}>27%</option>
                  </select>
                </label>
              </div>
              <div className="vat-preview">
                <span>Neto unitario <strong>{formatPurchaseMoney(vatPreview.unitNet)}</strong></span>
                <span>IVA de esta línea <strong>{formatPurchaseMoney(vatPreview.vatTotal)}</strong></span>
                <span>Total con IVA <strong>{formatPurchaseMoney(vatPreview.grossTotal)}</strong></span>
              </div>
            </section>
          )}
          <div className="line-builder purchase-builder">
            <label>
              Cant.
              <input type="number" min={1} value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} />
            </label>
            <div className={clsx("purchase-cost-field", autoCostPulse && "auto-filled-field")}>
              <label htmlFor="purchase-unit-cost">{isFacturaA ? `Costo por producto (${vatInputMode === "con_iva" ? "con IVA" : "sin IVA"})` : "Costo por producto"}</label>
              <PurchaseAmountInput id="purchase-unit-cost" value={unitCost} onChange={setUnitCost} />
              <span>{autoCostPulse ? "Costo anterior precargado" : "Editable para esta compra"}</span>
            </div>
            <button className="secondary-action" onClick={addLine} disabled={!selected || !Number.isInteger(quantity) || quantity < 1}>
              <PlusCircle size={18} /> Agregar
            </button>
          </div>
          <PurchaseLines
            lines={lines}
            onRemove={(variant) => setLines((current) => current.filter((line) => line.variantId !== variant))}
            onChangeCost={(variant, amount) => changeLineAmount(variant, (line) => changePurchaseLineCost(line, amount))}
            onChangeDiscount={(variant, amount) => changeLineAmount(variant, (line) => changePurchaseLineDiscount(line, amount))}
          />
          <div className="form-grid two purchase-shipping">
            <label>
              Costo de envío
              <PurchaseAmountInput value={shippingCost} onChange={setShippingCost} />
            </label>
            <label>
              Detalle de envío
              <input value={shippingNote} onChange={(event) => setShippingNote(event.target.value)} placeholder="Transporte, guía o modalidad" />
            </label>
          </div>
          <section className="purchase-adjustments" aria-label="Descuentos y total">
            <div className="form-grid two">
              <label>
                Descuento general ($)
                <PurchaseAmountInput value={discountAmount} onChange={setDiscountAmount} />
              </label>
              <label>
                Motivo del descuento (opcional)
                <input value={discountReason} onChange={(event) => setDiscountReason(event.target.value)} placeholder="Ej. Bonificación del proveedor" />
              </label>
            </div>
            <div className="purchase-total-field">
              <label>
                Total final editable ($)
                <PurchaseAmountInput value={purchaseTotal} onChange={(amount) => setTotalAdjustment(roundPurchaseMoney(amount - totals.beforeAdjustment))} disabled={!lines.length} />
              </label>
              <div className="purchase-total-breakdown">
                {lineDiscountTotal > 0 && <span>Descuentos por producto {formatPurchaseMoney(lineDiscountTotal)}</span>}
                {totalAdjustment !== 0 && (
                  <span>Ajuste al total {totalAdjustment > 0 ? "+" : "−"}{formatPurchaseMoney(Math.abs(totalAdjustment))} <button className="text-action" onClick={() => setTotalAdjustment(0)}>Quitar ajuste</button></span>
                )}
              </div>
            </div>
            {lines.length > 0 && !totals.valid && <p className="error-text" role="alert">Revisá los descuentos y el total final. Los descuentos no pueden superar el importe de los productos y el total debe cubrir el envío.</p>}
          </section>
          <div className="checkout-row">
            <div>
              {isFacturaA ? (
                <span>Neto {formatPurchaseMoney(totals.netTotal)} · IVA {formatPurchaseMoney(totals.vatTotal)}</span>
              ) : <span>Total compra</span>}
              <strong>{isFacturaA && "Total con IVA "}{formatPurchaseMoney(purchaseTotal)}</strong>
            </div>
            <button className="primary-action" onClick={submitReceipt} disabled={!purchaseSupplier.trim() || !documentNumber.trim() || !lines.length || !totals.valid}>
              {editingReceipt ? <CheckCircle size={19} /> : <Truck size={19} />}
              {editingReceipt ? "Guardar cambios" : "Registrar compra"}
            </button>
          </div>
          {purchaseStatus && <p className="error-text" role="alert">{purchaseStatus}</p>}
          {linkedPayments.length > 0 && <p className="muted-text">Pagos vinculados {formatPurchaseMoney(linkedPayments.reduce((sum, payment) => sum + payment.amount, 0))} · {editingReceipt?.supplier}</p>}
          {!editingReceipt && (
            <section className="purchase-payment-entry" aria-label="Pago de esta compra">
              <label className="check-row">
                <input type="checkbox" checked={markPurchasePaid} onChange={(event) => togglePurchasePaid(event.target.checked)} />
                Compra pagada
              </label>
              {markPurchasePaid && <>
                <div className="purchase-payment-heading"><strong>Cómo se pagó</strong><span>Podés dividir el total entre distintos medios.</span></div>
                <PurchasePaymentLineEditor lines={purchasePaymentLines} onChange={updatePurchasePaymentLine} onAdd={() => setPurchasePaymentLines((current) => [...current, newPurchasePaymentLine()])} onRemove={(id) => setPurchasePaymentLines((current) => current.length > 1 ? current.filter((payment) => payment.id !== id) : current)} />
                <div className="purchase-payment-total"><span>Pagado {formatPurchaseMoney(purchasePaymentLines.reduce((sum, payment) => sum + payment.amount, 0))}</span><strong>Total {formatPurchaseMoney(purchaseTotal)}</strong></div>
                {purchasePaymentStatus && <span className="error-text">{purchasePaymentStatus}</span>}
              </>}
            </section>
          )}
          {editingReceipt && (
            <button className="secondary-action full" onClick={() => {
              leaveReceiptEdit();
              setPurchasePage("recientes");
            }}>
              <ArrowLeft size={18} /> Cancelar edición
            </button>
          )}
        </Panel>
      )}
      {purchasePage === "recientes" && (
        <Panel title="Compras recientes">
          <div className="receipt-view-toolbar">
            <div><strong>Comprobantes registrados</strong><span>{activePurchaseReceipts.length} compra(s) activas.</span></div>
            <div className="segmented-control" aria-label="Vista de compras recientes">
              <button className={clsx(receiptView === "lista" && "active")} onClick={() => setReceiptView("lista")}>
                <ListBullets size={17} /> Lista
              </button>
              <button className={clsx(receiptView === "comprobantes" && "active")} onClick={() => setReceiptView("comprobantes")}>
                <Receipt size={17} /> Comprobantes
              </button>
            </div>
          </div>
          <PurchaseReceiptList receipts={activePurchaseReceipts} paymentStates={receiptPaymentStates} view={receiptView} onEdit={canManageOperationalRecords(activeRole) ? editReceipt : undefined} onDelete={removeReceipt} />
        </Panel>
      )}
      {purchasePage === "eliminadas" && (
        <Panel title="Compras eliminadas">
          <PurchaseReceiptList receipts={deletedPurchaseReceipts} view="lista" onRestore={(receipt) => restorePurchaseReceipt(receipt.id, activeRole)} />
        </Panel>
      )}
      {purchasePage === "historial" && (
        <Panel title="Historial de compras">
          <OperationAuditList entries={purchaseHistory} />
        </Panel>
      )}
      {purchasePage === "cuentas" && (
        <Panel title="Cuenta de proveedores">
          <DataList
            items={supplierBalances.map((item) => ({
              title: item.supplier,
              meta: `Compras ${formatPurchaseMoney(item.purchasesTotal)} · Pagos ${formatPurchaseMoney(item.paymentsTotal)}`,
              value: formatPurchaseMoney(item.balance)
            }))}
          />
        </Panel>
      )}
      {purchasePage === "pago" && (
        <Panel title="Registrar pago a proveedor">
          <div className="supplier-payment-form">
            <label>
              Factura o remito cargado
              <select value={paymentReceiptId} onChange={(event) => {
                setPaymentReceiptId(event.target.value);
                setRegisteredPaymentLines([newPurchasePaymentLine()]);
                setRegisteredPaymentStatus("");
              }}>
                <option value="">Seleccionar comprobante</option>
                {activePurchaseReceipts.map((receipt) => (
                  <option key={receipt.id} value={receipt.id}>{receipt.number} · {receipt.supplier} · {formatPurchaseMoney(receipt.total)}</option>
                ))}
              </select>
            </label>
            {selectedPaymentReceipt && <>
              <div className="supplier-payment-summary"><span>{selectedPaymentReceipt.supplier} · Total factura {formatPurchaseMoney(selectedPaymentReceipt.total)}</span><strong>Saldo a pagar {formatPurchaseMoney(selectedReceiptBalance)}</strong></div>
              <PurchasePaymentLineEditor lines={registeredPaymentLines} onChange={updateRegisteredPaymentLine} onAdd={() => setRegisteredPaymentLines((current) => [...current, newPurchasePaymentLine()])} onRemove={(id) => setRegisteredPaymentLines((current) => current.length > 1 ? current.filter((payment) => payment.id !== id) : current)} />
              <button className="primary-action" aria-label="Confirmar pago de factura" onClick={submitSupplierPayment} disabled={selectedReceiptBalance <= 0}>
                <Wallet size={18} /> Registrar pago
              </button>
              {registeredPaymentStatus && <span className={clsx(registeredPaymentStatus.startsWith("Pago registrado") ? "success-text" : "error-text")}>{registeredPaymentStatus}</span>}
            </>}
          </div>
        </Panel>
      )}
      </div>
    </section>
  );
}

function Customers() {
  const customers = useStore((state) => state.customers);
  const sales = useStore((state) => state.sales);
  const addCustomer = useStore((state) => state.addCustomer);
  const updateCustomer = useStore((state) => state.updateCustomer);
  const deleteCustomer = useStore((state) => state.deleteCustomer);
  const restoreCustomer = useStore((state) => state.restoreCustomer);
  const activeRole = useStore((state) => state.activeRole);
  const isOwner = activeRole === "dueno";
  const [contactPage, setContactPage] = useState<ContactPage>("lista");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", phone: "", email: "", note: "" });
  const [customerQuery, setCustomerQuery] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const activeCustomers = customers.filter((customer) => !customer.deletedAt);
  const deletedCustomers = customers.filter((customer) => customer.deletedAt);
  const activeSales = sales.filter((sale) => !sale.deletedAt);
  const customerAccounts = useMemo(() => activeCustomers.map((customer) => {
    const customerSales = activeSales.filter((sale) => (sale.customerName ?? "").trim().toLocaleLowerCase() === customer.name.trim().toLocaleLowerCase());
    const balance = customerSales.reduce((sum, sale) => sum + Math.max(sale.total - salePaidAmount(sale), 0), 0);
    return { customer, customerSales, balance };
  }), [activeCustomers, activeSales]);
  const filteredCustomerAccounts = customerAccounts.filter(({ customer }) => {
    const value = customerQuery.trim().toLocaleLowerCase();
    return !value || [customer.name, customer.phone, customer.email, customer.note].some((field) => field.toLocaleLowerCase().includes(value));
  });
  const selectedCustomerAccount = customerAccounts.find(({ customer }) => customer.id === selectedCustomerId) ?? filteredCustomerAccounts[0] ?? customerAccounts[0];
  const totalCustomerBalance = customerAccounts.reduce((sum, account) => sum + account.balance, 0);

  useEffect(() => {
    if (!selectedCustomerId && activeCustomers[0]) setSelectedCustomerId(activeCustomers[0].id);
  }, [activeCustomers, selectedCustomerId]);

  const submit = () => {
    if (editingId) {
      updateCustomer(editingId, draft);
      setSelectedCustomerId(editingId);
    } else {
      const created = addCustomer(draft);
      if (created) setSelectedCustomerId(created.id);
    }
    setEditingId(null);
    setDraft({ name: "", phone: "", email: "", note: "" });
    setContactPage("lista");
  };
  const edit = (customer: Customer) => {
    setEditingId(customer.id);
    setDraft({ name: customer.name, phone: customer.phone, email: customer.email, note: customer.note });
    setContactPage("editar");
  };
  const startNew = () => {
    setEditingId(null);
    setDraft({ name: "", phone: "", email: "", note: "" });
    setContactPage("nuevo");
  };
  return (
    <section className="workspace">
      <div className="module-workspace">
        {contactPage === "lista" && (
          <div className="customers-workspace">
            <header className="command-header customers-command-header">
              <div>
                <span>Personas</span>
                <h2>Clientes y cuentas</h2>
                <p>{activeCustomers.length} cliente(s) · Saldo pendiente total {formatMoney(totalCustomerBalance)}</p>
              </div>
              <div className="command-actions">
                {isOwner && <button className="secondary-action" onClick={() => setContactPage("eliminados")}><Trash size={18} /> Eliminados</button>}
                <button className="primary-action" onClick={startNew}><PlusCircle size={18} /> Nuevo cliente</button>
              </div>
            </header>
            <div className="customers-layout">
              <section className="customers-list-pane">
                <label className="search-field">
                  <MagnifyingGlass size={17} />
                  <input value={customerQuery} onChange={(event) => setCustomerQuery(event.target.value)} placeholder="Buscar cliente, teléfono o email" aria-label="Buscar clientes" />
                </label>
                <div className="customers-table">
                  <div className="customer-row customer-head"><span>Cliente</span><span>Contacto</span><span>Saldo</span><span /></div>
                  {filteredCustomerAccounts.map(({ customer, balance }) => (
                    <button className={clsx("customer-row", selectedCustomerAccount?.customer.id === customer.id && "selected")} key={customer.id} onClick={() => setSelectedCustomerId(customer.id)}>
                      <span><strong>{customer.name}</strong><small>{customer.note || "Sin nota"}</small></span>
                      <span>{customer.phone || customer.email || "Sin contacto"}</span>
                      <strong className={clsx(balance > 0 ? "balance-due" : "balance-clear")}>{formatMoney(balance)}</strong>
                      <span className="text-action">Ver cuenta</span>
                    </button>
                  ))}
                  {!filteredCustomerAccounts.length && <div className="inventory-empty">No hay clientes que coincidan con la búsqueda.</div>}
                </div>
              </section>
              <aside className="customer-detail-pane">
                {selectedCustomerAccount ? (
                  <>
                    <header>
                      <div><span>Cuenta del cliente</span><h3>{selectedCustomerAccount.customer.name}</h3></div>
                      <button className="icon-button" onClick={() => edit(selectedCustomerAccount.customer)} aria-label={`Editar ${selectedCustomerAccount.customer.name}`}><PencilSimple size={18} /></button>
                    </header>
                    <div className="customer-balance-summary">
                      <span>Saldo pendiente</span>
                      <strong>{formatMoney(selectedCustomerAccount.balance)}</strong>
                      <small>{selectedCustomerAccount.customer.phone || selectedCustomerAccount.customer.email || "Sin datos de contacto"}</small>
                    </div>
                    <div className="customer-detail-section">
                      <strong>Ventas asociadas</strong>
                      {selectedCustomerAccount.customerSales.slice(0, 6).map((sale) => (
                        <div className="customer-sale-row" key={sale.id}>
                          <span><strong>{sale.receiptNumber}</strong><small>{new Date(sale.createdAt).toLocaleDateString("es-AR")}</small></span>
                          <span>{formatMoney(sale.total - salePaidAmount(sale))}</span>
                        </div>
                      ))}
                      {!selectedCustomerAccount.customerSales.length && <p>Este cliente todavía no tiene ventas asociadas.</p>}
                    </div>
                    <button className="secondary-action full" onClick={() => edit(selectedCustomerAccount.customer)}><PencilSimple size={18} /> Editar cliente</button>
                    {isOwner && <button className="secondary-action danger full" onClick={() => deleteCustomer(selectedCustomerAccount.customer.id, activeRole)}><Trash size={18} /> Mover a eliminados</button>}
                  </>
                ) : <div className="empty-lines">Seleccioná un cliente para ver su cuenta.</div>}
              </aside>
            </div>
          </div>
        )}
        {contactPage === "nuevo" && (
          <div className="customers-form-view">
            <button className="secondary-action back-action" onClick={() => setContactPage("lista")}><ArrowLeft size={18} /> Volver a clientes</button>
            <Panel title="Nuevo cliente"><ContactForm draft={draft} setDraft={setDraft} primaryLabel="Crear cliente" onSubmit={submit} /></Panel>
          </div>
        )}
        {contactPage === "editar" && (
          <div className="customers-form-view">
            <button className="secondary-action back-action" onClick={() => setContactPage("lista")}><ArrowLeft size={18} /> Volver a clientes</button>
            <Panel title="Editar cliente">{editingId ? <ContactForm draft={draft} setDraft={setDraft} primaryLabel="Guardar cliente" onSubmit={submit} /> : <div className="empty-lines">Seleccioná un cliente desde la lista para editarlo.</div>}</Panel>
          </div>
        )}
        {contactPage === "eliminados" && isOwner && (
          <div className="customers-form-view">
            <button className="secondary-action back-action" onClick={() => setContactPage("lista")}><ArrowLeft size={18} /> Volver a clientes</button>
            <Panel title="Clientes eliminados"><ContactList contacts={deletedCustomers} empty="No hay clientes eliminados." onEdit={edit} restoreLabel="Restaurar" onRestore={(customer) => restoreCustomer(customer.id, activeRole)} /></Panel>
          </div>
        )}
      </div>
    </section>
  );
}

function Suppliers() {
  const suppliers = useStore((state) => state.suppliers);
  const addSupplier = useStore((state) => state.addSupplier);
  const updateSupplier = useStore((state) => state.updateSupplier);
  const deleteSupplier = useStore((state) => state.deleteSupplier);
  const restoreSupplier = useStore((state) => state.restoreSupplier);
  const operationAuditEntries = useStore((state) => state.operationAuditEntries);
  const activeRole = useStore((state) => state.activeRole);
  const canDelete = activeRole === "dueno" || activeRole === "administrador";
  const [contactPage, setContactPage] = useState<ContactPage>("lista");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", phone: "", email: "", note: "" });
  const activeSuppliers = suppliers.filter((supplier) => !supplier.deletedAt);
  const deletedSuppliers = suppliers.filter((supplier) => supplier.deletedAt);
  const supplierHistory = operationAuditEntries.filter((entry) => entry.entityType === "proveedor");

  const submit = () => {
    if (editingId) updateSupplier(editingId, draft);
    else addSupplier(draft);
    setEditingId(null);
    setDraft({ name: "", phone: "", email: "", note: "" });
    setContactPage("lista");
  };
  const edit = (supplier: Supplier) => {
    setEditingId(supplier.id);
    setDraft({ name: supplier.name, phone: supplier.phone, email: supplier.email, note: supplier.note });
    setContactPage("editar");
  };
  const startNew = () => {
    setEditingId(null);
    setDraft({ name: "", phone: "", email: "", note: "" });
    setContactPage("nuevo");
  };
  const tabs: { id: ContactPage; label: string; icon: typeof Users }[] = [
    { id: "lista", label: "Proveedores", icon: Truck },
    { id: "nuevo", label: "Nuevo proveedor", icon: PlusCircle },
    { id: "editar", label: "Editar proveedor", icon: PencilSimple },
    ...(canDelete ? [{ id: "eliminados" as const, label: "Eliminados", icon: Trash }] : []),
    { id: "historial", label: "Historial", icon: ClockCounterClockwise }
  ];

  return (
    <section className="workspace">
      <div className="module-workspace">
        <div className="module-topbar" aria-label="Secciones de proveedores">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const disabled = tab.id === "editar" && !editingId;
            return (
              <button key={tab.id} className={clsx("module-tab", contactPage === tab.id && "active")} onClick={() => (tab.id === "nuevo" ? startNew() : setContactPage(tab.id))} disabled={disabled}>
                <Icon size={18} weight="duotone" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        {contactPage === "lista" && (
        <Panel title="Proveedores">
          <ContactList contacts={activeSuppliers} empty="Sin proveedores cargados." onEdit={edit} onDelete={canDelete ? (supplier) => deleteSupplier(supplier.id, activeRole) : undefined} />
        </Panel>
        )}
        {contactPage === "nuevo" && (
        <Panel title="Nuevo proveedor">
          <ContactForm draft={draft} setDraft={setDraft} primaryLabel={editingId ? "Guardar proveedor" : "Crear proveedor"} onSubmit={submit} />
        </Panel>
        )}
        {contactPage === "editar" && (
        <Panel title="Editar proveedor">
          {editingId ? <ContactForm draft={draft} setDraft={setDraft} primaryLabel="Guardar proveedor" onSubmit={submit} /> : <div className="empty-lines">Selecciona un proveedor desde la lista para editarlo.</div>}
        </Panel>
        )}
        {contactPage === "eliminados" && canDelete && (
        <Panel title="Proveedores eliminados">
          <ContactList contacts={deletedSuppliers} empty="No hay proveedores eliminados." onEdit={edit} restoreLabel="Restaurar" onRestore={(supplier) => restoreSupplier(supplier.id, activeRole)} />
        </Panel>
        )}
        {contactPage === "historial" && (
        <Panel title="Historial de proveedores">
          <OperationAuditList entries={supplierHistory} />
        </Panel>
        )}
      </div>
    </section>
  );
}

function Quotes() {
  const products = useStore((state) => state.products);
  const customers = useStore((state) => state.customers);
  const quotes = useStore((state) => state.quotes);
  const addQuote = useStore((state) => state.addQuote);
  const convertQuote = useStore((state) => state.convertQuote);
  const [quotePage, setQuotePage] = useState<QuotePage>("nuevo");
  const [customerChoice, setCustomerChoice] = useState(customers[0]?.id ?? "nuevo");
  const [newCustomerName, setNewCustomerName] = useState("");
  const [quoteNote, setQuoteNote] = useState("");
  const [variantId, setVariantId] = useState(products[0]?.variants[0]?.id ?? "");
  const [quoteProductQuery, setQuoteProductQuery] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [lines, setLines] = useState<SaleLine[]>([]);
  const activeCustomers = customers.filter((customer) => !customer.deletedAt);
  const selected = findProductVariant(products, variantId);
  const quoteProductOptions = products.flatMap((product) => product.variants.map((variant) => ({ product, variant }))).filter(({ product, variant }) => productVariantSearchText(product, variant).includes(quoteProductQuery.trim().toLowerCase()));
  const visibleQuoteProductOptions = quoteProductOptions.length ? quoteProductOptions : products.flatMap((product) => product.variants.map((variant) => ({ product, variant })));
  useEffect(() => {
    if (customerChoice !== "nuevo" && !activeCustomers.some((customer) => customer.id === customerChoice)) {
      setCustomerChoice(activeCustomers[0]?.id ?? "nuevo");
    }
  }, [activeCustomers, customerChoice]);
  const addLine = () => {
    if (!selected || quantity < 1) return;
    setLines((current) => mergeLine(current, buildUiSaleLine(selected.product, selected.variant, quantity)));
  };
  const submitQuote = () => {
    const customerName = resolveCustomerName(activeCustomers, customerChoice, newCustomerName);
    const quote = addQuote({ customerName, lines, internalNote: quoteNote });
    if (quote) {
      setCustomerChoice(activeCustomers[0]?.id ?? "nuevo");
      setNewCustomerName("");
      setQuoteNote("");
      setLines([]);
      setQuotePage("lista");
    }
  };
  const tabs: { id: QuotePage; label: string; icon: typeof FileText }[] = [
    { id: "nuevo", label: "Nuevo presupuesto", icon: PlusCircle },
    { id: "lista", label: "Presupuestos", icon: FileText }
  ];

  return (
    <section className="workspace">
      <div className="module-workspace">
        <div className="module-topbar" aria-label="Secciones de presupuestos">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button key={tab.id} className={clsx("module-tab", quotePage === tab.id && "active")} onClick={() => setQuotePage(tab.id)}>
                <Icon size={18} weight="duotone" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        {quotePage === "nuevo" && (
        <Panel title="Nuevo presupuesto">
          <div className="form-grid one">
            <label>
              Cliente
              <select value={customerChoice} onChange={(event) => setCustomerChoice(event.target.value)}>
                {activeCustomers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))}
                <option value="nuevo">Agregar cliente rapido</option>
              </select>
            </label>
            {customerChoice === "nuevo" && (
              <label>
                Nuevo cliente
                <input value={newCustomerName} onChange={(event) => setNewCustomerName(event.target.value)} placeholder="Nombre del cliente o empresa" />
              </label>
            )}
            <label>
              Nota interna
              <input value={quoteNote} onChange={(event) => setQuoteNote(event.target.value)} placeholder="Condiciones, entrega o seguimiento" />
            </label>
            <div className="line-builder product-search-builder">
              <label>
                Buscar producto
                <input value={quoteProductQuery} onChange={(event) => setQuoteProductQuery(event.target.value)} placeholder="Nombre, descripcion, SKU o codigo" />
              </label>
              <label>
                Producto
                <select value={variantId} onChange={(event) => setVariantId(event.target.value)}>
                  {visibleQuoteProductOptions.map(({ product, variant }) => <option key={variant.id} value={variant.id}>{product.name} · {variant.name} · {variant.sku || variant.barcode || "Sin codigo"}</option>)}
                </select>
              </label>
              <label>
                Cant.
                <input type="number" min={1} value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} />
              </label>
              <button className="secondary-action" onClick={addLine} disabled={!selected || quantity < 1}>
                <PlusCircle size={18} /> Agregar
              </button>
            </div>
          </div>
          <CartLines lines={lines} onRemove={(variant) => setLines((current) => current.filter((line) => line.variantId !== variant))} />
          <div className="checkout-row">
            <div>
              <span>Total presupuestado</span>
              <strong>{formatMoney(saleLineTotal(lines))}</strong>
            </div>
            <button className="primary-action" onClick={submitQuote} disabled={!resolveCustomerName(activeCustomers, customerChoice, newCustomerName).trim() || !lines.length}>
              <FileText size={19} /> Crear presupuesto
            </button>
          </div>
        </Panel>
        )}
        {quotePage === "lista" && (
        <Panel title="Presupuestos">
          <div className="table">
            {quotes.map((quote) => (
              <div className="table-row" key={quote.id}>
                <div>
                  <strong>{quote.number}</strong>
                  <span>{quote.customerName} · {quote.lines.length} linea(s){quote.internalNote ? ` · ${quote.internalNote}` : ""}</span>
                </div>
                <span>{quote.status}</span>
                <strong>{formatMoney(quote.total)}</strong>
                <button className="secondary-action" disabled={quote.status !== "abierto"} onClick={() => convertQuote(quote.id)}>
                  Convertir
                </button>
              </div>
            ))}
          </div>
        </Panel>
        )}
      </div>
    </section>
  );
}

function Transfers() {
  const sales = useStore((state) => state.sales);
  const quotes = useStore((state) => state.quotes);
  const transfers = useStore((state) => state.transfers);
  const addTransfer = useStore((state) => state.addTransfer);
  const confirmTransfer = useStore((state) => state.confirmTransfer);
  const [transferPage, setTransferPage] = useState<TransferPage>("cargar");
  const [relatedTo, setRelatedTo] = useState<"venta" | "presupuesto">("venta");
  const relatedOptions = relatedTo === "venta" ? sales : quotes;
  const [relatedId, setRelatedId] = useState(relatedOptions[0]?.id ?? "");
  const [amount, setAmount] = useState(0);
  const [sender, setSender] = useState("");
  const [note, setNote] = useState("");

  const submitTransfer = () => {
    const fallbackId = relatedId || relatedOptions[0]?.id;
    if (!fallbackId) return;
    const transfer = addTransfer({ relatedTo, relatedId: fallbackId, amount, sender, note });
    if (transfer) {
      setAmount(0);
      setSender("");
      setNote("");
      setTransferPage("comprobantes");
    }
  };
  const tabs: { id: TransferPage; label: string; icon: typeof CreditCard }[] = [
    { id: "cargar", label: "Cargar transferencia", icon: PlusCircle },
    { id: "comprobantes", label: "Comprobantes", icon: CreditCard }
  ];

  return (
    <section className="workspace">
      <div className="module-workspace">
        <div className="module-topbar" aria-label="Secciones de transferencias">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button key={tab.id} className={clsx("module-tab", transferPage === tab.id && "active")} onClick={() => setTransferPage(tab.id)}>
                <Icon size={18} weight="duotone" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        {transferPage === "cargar" && (
        <Panel title="Cargar transferencia">
          <div className="form-grid two">
            <label>
              Asociar a
              <select value={relatedTo} onChange={(event) => {
                const nextType = event.target.value as "venta" | "presupuesto";
                setRelatedTo(nextType);
                setRelatedId((nextType === "venta" ? sales : quotes)[0]?.id ?? "");
              }}>
                <option value="venta">Venta</option>
                <option value="presupuesto">Presupuesto</option>
              </select>
            </label>
            <label>
              Documento
              <select value={relatedId} onChange={(event) => setRelatedId(event.target.value)}>
                {relatedOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {"receiptNumber" in item ? item.receiptNumber : item.number}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="form-grid two">
            <label>
              Envia
              <input value={sender} onChange={(event) => setSender(event.target.value)} placeholder="Nombre del cliente" />
            </label>
            <label>
              Monto
              <input type="number" min={0} value={amount} onChange={(event) => setAmount(Number(event.target.value))} />
            </label>
          </div>
          <label>
            Nota
            <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Banco, hora o referencia" />
          </label>
          <div className="checkout-row">
            <span>Queda pendiente hasta que alguien la confirme.</span>
            <button className="primary-action" onClick={submitTransfer} disabled={!sender.trim() || amount <= 0}>
              <CreditCard size={19} /> Guardar transferencia
            </button>
          </div>
        </Panel>
        )}
        {transferPage === "comprobantes" && (
        <Panel title="Comprobantes de transferencia">
          <div className="table">
            {transfers.map((transfer) => (
              <div className="table-row" key={transfer.id}>
                <div>
                  <strong>{transfer.sender}</strong>
                  <span>{transfer.note}</span>
                </div>
                <span>{transfer.status}</span>
                <strong>{formatMoney(transfer.amount)}</strong>
                <button className="secondary-action" disabled={transfer.status === "confirmado"} onClick={() => confirmTransfer(transfer.id)}>
                  Confirmar
                </button>
              </div>
            ))}
          </div>
        </Panel>
        )}
      </div>
    </section>
  );
}

function Expenses() {
  const expenses = useStore((state) => state.expenses);
  const cashClosures = useStore((state) => state.cashClosures);
  const addExpense = useStore((state) => state.addExpense);
  const updateExpense = useStore((state) => state.updateExpense);
  const deleteExpense = useStore((state) => state.deleteExpense);
  const restoreExpense = useStore((state) => state.restoreExpense);
  const closeCashDay = useStore((state) => state.closeCashDay);
  const operationAuditEntries = useStore((state) => state.operationAuditEntries);
  const activeRole = useStore((state) => state.activeRole);
  const activeExpenses = expenses.filter((expense) => !expense.deletedAt);
  const deletedExpenses = expenses.filter((expense) => expense.deletedAt);
  const expenseHistory = operationAuditEntries.filter((entry) => entry.entityType === "gasto");
  const grouped = activeExpenses.reduce<Record<string, number>>((acc, expense) => {
    acc[expense.category] = (acc[expense.category] ?? 0) + expense.amount;
    return acc;
  }, {});
  const [amount, setAmount] = useState(0);
  const [category, setCategory] = useState("Reposicion");
  const [vendor, setVendor] = useState("");
  const [note, setNote] = useState("");
  const [closureNote, setClosureNote] = useState("");
  const [expensePage, setExpensePage] = useState<ExpensePage>("cargar");
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const submitExpense = () => {
    if (editingExpenseId) {
      updateExpense(editingExpenseId, { amount, category, vendor, note }, activeRole);
    } else {
      addExpense({ amount, category, vendor, note });
    }
    setEditingExpenseId(null);
    setAmount(0);
    setCategory("Reposicion");
    setVendor("");
    setNote("");
    setExpensePage("recientes");
  };
  const editExpense = (expense: Expense) => {
    setEditingExpenseId(expense.id);
    setAmount(expense.amount);
    setCategory(expense.category);
    setVendor(expense.vendor);
    setNote(expense.note);
    setExpensePage("editar");
  };
  const startNewExpense = () => {
    setEditingExpenseId(null);
    setAmount(0);
    setCategory("Reposicion");
    setVendor("");
    setNote("");
    setExpensePage("cargar");
  };
  const submitClosure = () => {
    closeCashDay(closureNote);
    setClosureNote("");
    setExpensePage("cierre");
  };
  const tabs: { id: ExpensePage; label: string; icon: typeof Wallet }[] = [
    { id: "cargar", label: "Cargar gasto", icon: PlusCircle },
    { id: "recientes", label: "Gastos recientes", icon: Wallet },
    { id: "editar", label: "Editar gasto", icon: PencilSimple },
    { id: "eliminados", label: "Eliminados", icon: Trash },
    { id: "historial", label: "Historial", icon: ClockCounterClockwise },
    { id: "resumen", label: "Resumen", icon: ChartLineUp },
    { id: "cierre", label: "Cierre diario", icon: Receipt }
  ];

  return (
    <section className="workspace">
      <div className="module-workspace">
        <div className="module-topbar" aria-label="Secciones de gastos">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const disabled = tab.id === "editar" && !editingExpenseId;
            return (
              <button key={tab.id} className={clsx("module-tab", expensePage === tab.id && "active")} onClick={() => (tab.id === "cargar" ? startNewExpense() : setExpensePage(tab.id))} disabled={disabled}>
                <Icon size={18} weight="duotone" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        {expensePage === "cargar" && (
        <Panel title="Cargar gasto">
          <div className="form-grid one">
            <label>
              Categoria
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option>Reposicion</option>
                <option>Servicios</option>
                <option>Alquiler</option>
                <option>Sueldos</option>
                <option>Otro</option>
              </select>
            </label>
            <label>
              Monto
              <input type="number" min={0} value={amount} onChange={(event) => setAmount(Number(event.target.value))} />
            </label>
            <label>
              Proveedor
              <input value={vendor} onChange={(event) => setVendor(event.target.value)} placeholder="Nombre o comercio" />
            </label>
            <label>
              Nota
              <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Detalle corto" />
            </label>
            <button className="primary-action" onClick={submitExpense} disabled={amount <= 0}>
              <Wallet size={19} /> Guardar gasto
            </button>
          </div>
        </Panel>
        )}
        {expensePage === "editar" && (
        <Panel title="Editar gasto">
          {editingExpenseId ? (
            <ExpenseForm amount={amount} setAmount={setAmount} category={category} setCategory={setCategory} vendor={vendor} setVendor={setVendor} note={note} setNote={setNote} onSubmit={submitExpense} primaryLabel="Guardar gasto" />
          ) : (
            <div className="empty-lines">Selecciona un gasto desde recientes para editarlo.</div>
          )}
        </Panel>
        )}
        {expensePage === "recientes" && (
        <Panel title="Gastos recientes">
          <ExpenseList expenses={activeExpenses} empty="No hay gastos recientes." onEdit={editExpense} onDelete={(expense) => deleteExpense(expense.id, activeRole)} />
        </Panel>
        )}
        {expensePage === "eliminados" && (
        <Panel title="Gastos eliminados">
          <ExpenseList expenses={deletedExpenses} empty="No hay gastos eliminados." onRestore={(expense) => restoreExpense(expense.id, activeRole)} />
        </Panel>
        )}
        {expensePage === "historial" && (
        <Panel title="Historial de gastos">
          <OperationAuditList entries={expenseHistory} />
        </Panel>
        )}
        {expensePage === "resumen" && (
        <Panel title="Resumen por categoria">
          <div className="category-bars">
            {Object.entries(grouped).map(([category, total]) => (
              <div key={category}>
                <span>{category}</span>
                <strong>{formatMoney(total)}</strong>
              </div>
            ))}
          </div>
        </Panel>
        )}
        {expensePage === "cierre" && (
        <Panel title="Cierre de caja diario">
          <div className="form-grid one compact">
            <label>
              Nota de cierre
              <input value={closureNote} onChange={(event) => setClosureNote(event.target.value)} placeholder="Diferencias, observaciones, responsable" />
            </label>
            <button className="primary-action" onClick={submitClosure}>
              <Receipt size={18} /> Cerrar caja de hoy
            </button>
          </div>
          <DataList
            items={cashClosures.slice(0, 4).map((closure) => ({
              title: closure.number,
              meta: `${closure.date} · Gastos ${formatMoney(closure.expensesTotal)} · ${closure.note || "Sin nota"}`,
              value: formatMoney(closure.cashTotal + closure.transferTotal + closure.cardTotal + closure.otherTotal - closure.expensesTotal)
            }))}
          />
        </Panel>
        )}
      </div>
    </section>
  );
}

function Catalog({ editingProductId, onEditProduct, onBack }: { editingProductId: string | null; onEditProduct: (productId: string) => void; onBack: () => void }) {
  const products = useStore((state) => state.products);
  const categories = useStore((state) => state.categories);
  const activeRole = useStore((state) => state.activeRole);
  const updateProductDetails = useStore((state) => state.updateProductDetails);
  const deleteProduct = useStore((state) => state.deleteProduct);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("todas");
  const [brandFilter, setBrandFilter] = useState("todas");
  const [webFilter, setWebFilter] = useState("todos");
  const resultsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  }, [query, categoryFilter, brandFilter, webFilter, viewMode]);

  const brands = useMemo(() => Array.from(new Set(products.map((product) => product.brand?.trim()).filter((brand): brand is string => Boolean(brand)))).sort(), [products]);
  const publishableProducts = products.filter((product) => product.publishable);
  const filteredProducts = products.filter((product) => {
    const text = `${product.name} ${product.category} ${product.brand ?? ""} ${product.description} ${product.variants.map((variant) => `${variant.name} ${variant.sku} ${variant.barcode}`).join(" ")}`.toLowerCase();
    return (
      (!query.trim() || text.includes(query.trim().toLowerCase())) &&
      (categoryFilter === "todas" || product.category === categoryFilter) &&
      (brandFilter === "todas" || product.brand === brandFilter) &&
      (webFilter === "todos" || (webFilter === "publicables" ? product.publishable : !product.publishable))
    );
  });
  const editingProduct = products.find((product) => product.id === editingProductId);
  if (editingProduct) {
    return (
      <ProductEditor
        product={editingProduct}
        products={products}
        categories={categories}
        canDelete={activeRole === "dueno" || activeRole === "administrador"}
        canGeneratePremium={activeRole === "dueno" || activeRole === "administrador"}
        onSave={updateProductDetails}
        onDelete={(productId) => deleteProduct(productId, activeRole)}
        onBack={onBack}
      />
    );
  }

  return (
    <section className="workspace catalog-browser-page">
      <div className="metric-grid compact-metrics">
        <Metric label="Productos totales" value={String(products.length)} icon={<Package size={24} />} />
        <Metric label="Publicables" value={String(publishableProducts.length)} icon={<Storefront size={24} />} />
        <Metric label="Ocultos" value={String(products.length - publishableProducts.length)} icon={<FileText size={24} />} />
      </div>
      <div className="catalog-toolbar">
        <div>
          <strong>Productos del catalogo</strong>
          <span>{filteredProducts.length} de {products.length} ficha(s), {publishableProducts.length} visibles en web publica.</span>
        </div>
        <div className="segmented-control" aria-label="Vista de catalogo">
          <button className={clsx(viewMode === "grid" && "active")} onClick={() => setViewMode("grid")}>
            <SquaresFour size={18} /> Cuadricula
          </button>
          <button className={clsx(viewMode === "list" && "active")} onClick={() => setViewMode("list")}>
            <ListBullets size={18} /> Lista
          </button>
        </div>
      </div>
      <div className="filter-row">
        <label className="search-field compact-search">
          <MagnifyingGlass size={17} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar nombre, descripcion, SKU o codigo" />
        </label>
        <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
          <option value="todas">Todas las categorias</option>
          {categories.map((category) => (
            <option key={category} value={category}>{category}</option>
          ))}
        </select>
        <select value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)}>
          <option value="todas">Todas las marcas</option>
          {brands.map((brand) => (
            <option key={brand} value={brand}>{brand}</option>
          ))}
        </select>
        <select value={webFilter} onChange={(event) => setWebFilter(event.target.value)}>
          <option value="todos">Todos los estados</option>
          <option value="publicables">Web publica</option>
          <option value="internos">Internos</option>
        </select>
      </div>
      <div ref={resultsRef} className="catalog-results-scroll" tabIndex={0} aria-label="Resultados desplazables del catalogo">
        <div className={clsx("catalog-grid", viewMode === "list" && "list-view")}>
          {filteredProducts.map((product) => (
            <ProductCard key={product.id} product={product} onEdit={() => onEditProduct(product.id)} viewMode={viewMode} />
          ))}
        </div>
      </div>
    </section>
  );
}

function Reports() {
  const { sales, products, expenses, purchaseReceipts } = useStore();
  const [period, setPeriod] = useState("30");
  const days = Number(period);
  const since = new Date();
  since.setDate(since.getDate() - days);
  const inPeriod = (date: string) => new Date(date) >= since;
  const periodSales = sales.filter((sale) => !sale.deletedAt && inPeriod(sale.createdAt));
  const periodExpenses = expenses.filter((expense) => !expense.deletedAt && inPeriod(expense.createdAt));
  const periodPurchases = purchaseReceipts.filter((receipt) => !receipt.deletedAt && inPeriod(receipt.createdAt));
  const soldByVariant = new Map<string, { name: string; quantity: number; total: number }>();
  for (const sale of periodSales) {
    for (const line of sale.lines) {
      const current = soldByVariant.get(line.variantId) ?? { name: line.name, quantity: 0, total: 0 };
      soldByVariant.set(line.variantId, { name: line.name, quantity: current.quantity + line.quantity, total: current.total + line.quantity * line.unitPrice });
    }
  }
  const bestSellers = Array.from(soldByVariant.values()).sort((a, b) => b.quantity - a.quantity).slice(0, 6);
  const slowProducts = products
    .flatMap((product) => product.variants.map((variant) => ({ name: `${product.name} - ${variant.name}`, stock: variant.stock, sold: soldByVariant.get(variant.id)?.quantity ?? 0 })))
    .filter((item) => item.stock > 0 && item.sold === 0)
    .slice(0, 6);
  const marginByCategory = products.map((product) => {
    const variantIds = product.variants.map((variant) => variant.id);
    const margin = periodSales.flatMap((sale) => sale.lines).filter((line) => variantIds.includes(line.variantId)).reduce((sum, line) => sum + line.quantity * (line.unitPrice - line.unitCost), 0);
    return { category: product.category, margin };
  }).reduce<Record<string, number>>((acc, item) => {
    acc[item.category] = (acc[item.category] ?? 0) + item.margin;
    return acc;
  }, {});
  const purchasesBySupplier = periodPurchases.reduce<Record<string, number>>((acc, receipt) => {
    acc[receipt.supplier] = (acc[receipt.supplier] ?? 0) + receipt.total;
    return acc;
  }, {});
  const expensesByCategory = periodExpenses.reduce<Record<string, number>>((acc, expense) => {
    acc[expense.category] = (acc[expense.category] ?? 0) + expense.amount;
    return acc;
  }, {});

  return (
    <section className="workspace">
      <div className="catalog-toolbar">
        <div>
          <strong>Reportes por periodo</strong>
          <span>{periodSales.length} venta(s), {periodExpenses.length} gasto(s), {periodPurchases.length} compra(s).</span>
        </div>
        <select value={period} onChange={(event) => setPeriod(event.target.value)}>
          <option value="7">Ultimos 7 dias</option>
          <option value="30">Ultimos 30 dias</option>
          <option value="90">Ultimos 90 dias</option>
        </select>
      </div>
      <div className="metric-grid">
        <Metric label="Ventas" value={formatMoney(periodSales.reduce((sum, sale) => sum + sale.total, 0))} icon={<Receipt size={24} />} />
        <Metric label="Margen" value={formatMoney(periodSales.reduce((sum, sale) => sum + sale.margin, 0))} icon={<TrendUp size={24} />} />
        <Metric label="Gastos" value={formatMoney(periodExpenses.reduce((sum, expense) => sum + expense.amount, 0))} icon={<Wallet size={24} />} />
        <Metric label="Compras" value={formatMoney(periodPurchases.reduce((sum, receipt) => sum + receipt.total, 0))} icon={<Truck size={24} />} />
      </div>
      <div className="split">
        <Panel title="Productos mas vendidos">
          <DataList items={bestSellers.map((item) => ({ title: item.name, meta: `${item.quantity} unidad(es)`, value: formatMoney(item.total) }))} />
        </Panel>
        <Panel title="Productos inmovilizados">
          <DataList items={slowProducts.map((item) => ({ title: item.name, meta: `Stock ${item.stock}`, value: "0 ventas" }))} />
        </Panel>
      </div>
      <div className="split">
        <Panel title="Margen por categoria">
          <DataList items={Object.entries(marginByCategory).map(([category, total]) => ({ title: category, meta: "Margen estimado", value: formatMoney(total) }))} />
        </Panel>
        <Panel title="Compras por proveedor">
          <DataList items={Object.entries(purchasesBySupplier).map(([supplier, total]) => ({ title: supplier, meta: "Compras del periodo", value: formatMoney(total) }))} />
        </Panel>
      </div>
      <Panel title="Gastos por categoria y tendencia">
        <DataList items={Object.entries(expensesByCategory).map(([category, total]) => ({ title: category, meta: `Ultimos ${days} dias`, value: formatMoney(total) }))} />
      </Panel>
    </section>
  );
}

function Treasury() {
  const { activeRole, sales, expenses, purchaseReceipts, supplierPayments, capitalEntries } = useStore();
  if (activeRole !== "dueno") {
    return (
      <section className="workspace">
        <Panel title="Tesorería restringida">
          <div className="empty-lines">Solo el dueño puede ver la plata total del negocio.</div>
        </Panel>
      </section>
    );
  }

  const activeExpenses = expenses.filter((expense) => !expense.deletedAt);
  const activePurchases = purchaseReceipts.filter((receipt) => !receipt.deletedAt);
  const activeCapital = capitalEntries.filter((entry) => !entry.deletedAt);
  const salesTotal = sales.filter((sale) => !sale.deletedAt).reduce((sum, sale) => sum + salePaidAmount(sale), 0);
  // Purchase registrations also create a Reposicion expense for reporting.
  // Cash leaves on supplier payment, so do not subtract that invoice twice.
  const expensesTotal = activeExpenses.filter((expense) => !activePurchases.some((receipt) => expense.category === "Reposicion" && expense.vendor === receipt.supplier && expense.createdAt === receipt.createdAt)).reduce((sum, expense) => sum + expense.amount, 0);
  const purchasesTotal = activePurchases.reduce((sum, receipt) => sum + receipt.total, 0);
  const supplierPaymentsTotal = supplierPayments.reduce((sum, payment) => sum + payment.amount, 0);
  const ownCapitalIn = activeCapital.filter((entry) => entry.type === "capital_propio" || entry.type === "ajuste").reduce((sum, entry) => sum + entry.amount, 0);
  const borrowedIn = activeCapital.filter((entry) => entry.type === "capital_prestado" || entry.type === "prestamo_recibido").reduce((sum, entry) => sum + entry.amount, 0);
  const loanPayments = activeCapital.filter((entry) => entry.type === "pago_prestamo").reduce((sum, entry) => sum + entry.amount, 0);
  const ownerWithdrawals = activeCapital.filter((entry) => entry.type === "retiro_dueno").reduce((sum, entry) => sum + entry.amount, 0);
  const capitalIn = ownCapitalIn + borrowedIn;
  const capitalOut = loanPayments + ownerWithdrawals;
  const loanDebt = Math.max(borrowedIn - loanPayments, 0);
  const supplierDebt = Math.max(purchasesTotal - supplierPaymentsTotal, 0);
  const moneyIn = salesTotal + capitalIn;
  const moneyOut = expensesTotal + supplierPaymentsTotal + capitalOut;
  const estimatedCash = moneyIn - moneyOut;
  const netAfterDebts = estimatedCash - loanDebt - supplierDebt;
  const operatingResult = salesTotal - expensesTotal - supplierPaymentsTotal;
  const maxFlow = Math.max(moneyIn, moneyOut, loanDebt + supplierDebt, 1);
  const treasuryRows = [
    { title: "Ventas cobradas registradas", value: salesTotal, kind: "Ingreso" },
    { title: "Capital ingresado", value: capitalIn, kind: "Ingreso" },
    { title: "Gastos registrados", value: expensesTotal, kind: "Salida" },
    { title: "Pagos a proveedores", value: supplierPaymentsTotal, kind: "Salida" },
    { title: "Pagos/retiros de capital", value: capitalOut, kind: "Salida" },
    { title: "Deuda con proveedores", value: supplierDebt, kind: "Pendiente" },
    { title: "Deuda por prestamos", value: loanDebt, kind: "Pendiente" }
  ];

  return (
    <section className="workspace">
      <div className="capital-hero treasury-hero">
        <div>
          <span>Plata estimada del negocio</span>
          <h2>{formatMoney(estimatedCash)}</h2>
          <p>Cobros confirmados más capital ingresado, menos gastos, pagos a proveedores, préstamos y retiros.</p>
        </div>
        <div className="capital-balance">
          <strong>{formatMoney(netAfterDebts)}</strong>
          <span>Vista conservadora: plata estimada menos deudas pendientes.</span>
        </div>
      </div>

      <div className="capital-grid">
        <CapitalCard title="Entradas" value={formatMoney(moneyIn)} note="Cobros registrados + capital propio/prestado." percent={(moneyIn / maxFlow) * 100} tone="own" />
        <CapitalCard title="Salidas" value={formatMoney(moneyOut)} note="Gastos + pagos a proveedores, préstamos y retiros." percent={(moneyOut / maxFlow) * 100} tone="debt" />
        <CapitalCard title="Flujo operativo" value={formatMoney(operatingResult)} note="Cobros menos gastos y pagos a proveedores. No incluye capital." percent={Math.min(100, Math.abs(operatingResult) / maxFlow * 100)} tone="paid" />
        <CapitalCard title="Deudas pendientes" value={formatMoney(loanDebt + supplierDebt)} note="Préstamos pendientes + saldo estimado con proveedores." percent={((loanDebt + supplierDebt) / maxFlow) * 100} tone="due" />
      </div>

      <div className="split">
        <Panel title="De dónde sale el número">
          <div className="table treasury-table">
            {treasuryRows.map((row) => (
              <div className="table-row" key={row.title}>
                <div>
                  <strong>{row.title}</strong>
                  <span>{row.kind}</span>
                </div>
                <strong>{formatMoney(row.value)}</strong>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Lectura rápida">
          <div className="decision-list">
            <div className={clsx("decision", estimatedCash >= 0 ? "calm" : "urgent")}>
              <Wallet size={22} />
              <div>
                <strong>{estimatedCash >= 0 ? "Hay plata positiva estimada" : "La plata estimada está en negativo"}</strong>
                <p>{estimatedCash >= 0 ? "La operación registrada deja saldo disponible antes de deudas pendientes." : "Revisar gastos, compras y capital cargado antes de decidir nuevas compras."}</p>
              </div>
            </div>
            <div className={clsx("decision", netAfterDebts >= 0 ? "growth" : "urgent")}>
              <TrendUp size={22} />
              <div>
                <strong>{netAfterDebts >= 0 ? "La vista conservadora acompaña" : "Las deudas pesan sobre la caja"}</strong>
                <p>{netAfterDebts >= 0 ? "Incluso considerando deudas cargadas, el negocio queda con margen estimado." : "Si se pagaran deudas pendientes hoy, el saldo estimado quedaría ajustado."}</p>
              </div>
            </div>
          </div>
        </Panel>
      </div>
    </section>
  );
}

function Capital() {
  const activeRole = useStore((state) => state.activeRole);
  const capitalEntries = useStore((state) => state.capitalEntries);
  const addCapitalEntry = useStore((state) => state.addCapitalEntry);
  const deleteCapitalEntry = useStore((state) => state.deleteCapitalEntry);
  const [type, setType] = useState<CapitalEntryType>("capital_propio");
  const [source, setSource] = useState("");
  const [amount, setAmount] = useState(0);
  const [dueDate, setDueDate] = useState("");
  const [note, setNote] = useState("");

  if (activeRole !== "dueno") {
    return (
      <section className="workspace">
        <Panel title="Capital restringido">
          <div className="empty-lines">Solo el dueño puede ver o cargar capital, préstamos y movimientos financieros privados.</div>
        </Panel>
      </section>
    );
  }

  const activeEntries = capitalEntries.filter((entry) => !entry.deletedAt);
  const ownIn = activeEntries.filter((entry) => entry.type === "capital_propio").reduce((sum, entry) => sum + entry.amount, 0);
  const adjustments = activeEntries.filter((entry) => entry.type === "ajuste").reduce((sum, entry) => sum + entry.amount, 0);
  const ownerWithdrawals = activeEntries.filter((entry) => entry.type === "retiro_dueno").reduce((sum, entry) => sum + entry.amount, 0);
  const borrowedIn = activeEntries.filter((entry) => entry.type === "capital_prestado" || entry.type === "prestamo_recibido").reduce((sum, entry) => sum + entry.amount, 0);
  const loanPayments = activeEntries.filter((entry) => entry.type === "pago_prestamo").reduce((sum, entry) => sum + entry.amount, 0);
  const ownCapital = ownIn + adjustments - ownerWithdrawals;
  const debtBalance = Math.max(borrowedIn - loanPayments, 0);
  const availableCapital = ownCapital + debtBalance;
  const netPosition = ownCapital - debtBalance;
  const totalReference = Math.max(ownCapital + debtBalance, 1);
  const ownRatio = Math.max(0, Math.min(100, (ownCapital / totalReference) * 100));
  const debtRatio = Math.max(0, Math.min(100, (debtBalance / totalReference) * 100));
  const nextDue = activeEntries
    .filter((entry) => (entry.type === "capital_prestado" || entry.type === "prestamo_recibido") && entry.dueDate)
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0];
  const capitalLabels: Record<CapitalEntryType, string> = {
    capital_propio: "Capital propio",
    capital_prestado: "Capital prestado",
    prestamo_recibido: "Prestamo recibido",
    pago_prestamo: "Pago de prestamo",
    retiro_dueno: "Retiro del dueño",
    ajuste: "Ajuste"
  };
  const submitCapital = (event: FormEvent) => {
    event.preventDefault();
    const saved = addCapitalEntry({ type, source, amount, dueDate, note }, activeRole);
    if (!saved) return;
    setSource("");
    setAmount(0);
    setDueDate("");
    setNote("");
  };

  return (
    <section className="workspace">
      <div className="capital-hero">
        <div>
          <span>Lectura simple para dueño</span>
          <h2>{formatMoney(availableCapital)}</h2>
          <p>Capital total registrado: propio más dinero prestado que todavía está dentro del negocio.</p>
        </div>
        <div className="capital-balance">
          <strong>{formatMoney(netPosition)}</strong>
          <span>Balance neto: capital propio menos deuda pendiente.</span>
        </div>
      </div>

      <div className="capital-grid">
        <CapitalCard title="Capital propio" value={formatMoney(ownCapital)} note="Dinero del dueño o ajustes propios que no hay que devolver." percent={ownRatio} tone="own" />
        <CapitalCard title="Deuda pendiente" value={formatMoney(debtBalance)} note="Capital prestado y préstamos recibidos menos pagos realizados." percent={debtRatio} tone="debt" />
        <CapitalCard title="Pagos realizados" value={formatMoney(loanPayments)} note="Cuánto ya se devolvió de préstamos o capital prestado." percent={borrowedIn ? Math.min(100, (loanPayments / borrowedIn) * 100) : 0} tone="paid" />
        <CapitalCard title="Próximo vencimiento" value={nextDue?.dueDate ? formatCalendarDate(nextDue.dueDate) : "Sin fecha"} note={nextDue ? `${capitalLabels[nextDue.type]} · ${nextDue.source}` : "No hay préstamos con vencimiento cargado."} percent={nextDue ? 72 : 0} tone="due" />
      </div>

      <div className="split">
        <Panel title="Ingresar movimiento de capital">
          <form className="form-grid one compact" onSubmit={submitCapital}>
            <label>
              Tipo
              <select value={type} onChange={(event) => setType(event.target.value as CapitalEntryType)}>
                <option value="capital_propio">Capital propio</option>
                <option value="capital_prestado">Capital prestado</option>
                <option value="prestamo_recibido">Préstamo recibido</option>
                <option value="pago_prestamo">Pago de préstamo</option>
                <option value="retiro_dueno">Retiro del dueño</option>
                <option value="ajuste">Ajuste</option>
              </select>
            </label>
            <label>
              Origen o persona
              <input value={source} onChange={(event) => setSource(event.target.value)} placeholder="Ej: Josías, banco, familiar, socio" />
            </label>
            <label>
              Monto
              <input type="number" min={0} value={amount} onChange={(event) => setAmount(Number(event.target.value))} />
            </label>
            <label>
              Vencimiento opcional
              <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
            </label>
            <label>
              Nota
              <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Detalle, cuotas, motivo o acuerdo" />
            </label>
            <button className="primary-action full" disabled={amount <= 0}>
              <PlusCircle size={18} /> Guardar movimiento
            </button>
          </form>
        </Panel>

        <Panel title="Movimientos recientes">
          <div className="table capital-table">
            {activeEntries.length ? activeEntries.map((entry) => (
              <div className="table-row" key={entry.id}>
                <div>
                  <strong>{capitalLabels[entry.type]}</strong>
                  <span>{entry.source} · {new Date(entry.createdAt).toLocaleDateString("es-AR")}{entry.dueDate ? ` · vence ${formatCalendarDate(entry.dueDate)}` : ""}</span>
                  <span>{entry.note || "Sin nota"}</span>
                </div>
                <strong>{formatMoney(entry.amount)}</strong>
                <button className="secondary-action danger" onClick={() => deleteCapitalEntry(entry.id, activeRole)}>
                  <Trash size={17} /> Anular
                </button>
              </div>
            )) : <div className="empty-lines">Sin movimientos de capital cargados.</div>}
          </div>
        </Panel>
      </div>
    </section>
  );
}

function CapitalCard({ title, value, note, percent, tone }: { title: string; value: string; note: string; percent: number; tone: "own" | "debt" | "paid" | "due" }) {
  return (
    <div className={clsx("capital-card", tone)}>
      <span>{title}</span>
      <strong>{value}</strong>
      <p>{note}</p>
      <div className="capital-bar">
        <i style={{ width: `${Math.max(4, Math.min(percent, 100))}%` }} />
      </div>
    </div>
  );
}

function System() {
  const { products, sales, quotes, transfers, expenses, movements, onlineOrders, purchaseReceipts, customers, suppliers, cashClosures, cashShifts, supplierPayments, capitalEntries, businessProfile, categories, rolePermissions, updateRolePermissions, updateBusinessProfile, addCategory, removeCategory, markAllSynced } = useStore();
  const [newCategory, setNewCategory] = useState("");
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("roles");
  const [profileDraft, setProfileDraft] = useState(businessProfile);
  const pendingItems = [
    ...products.map((item) => ({ id: item.id, type: "Producto", title: item.name, syncStatus: item.syncStatus })),
    ...sales.map((item) => ({ id: item.id, type: "Venta", title: item.receiptNumber, syncStatus: item.syncStatus })),
    ...quotes.map((item) => ({ id: item.id, type: "Presupuesto", title: item.number, syncStatus: item.syncStatus })),
    ...transfers.map((item) => ({ id: item.id, type: "Transferencia", title: item.sender, syncStatus: item.syncStatus })),
    ...expenses.map((item) => ({ id: item.id, type: "Gasto", title: item.category, syncStatus: item.syncStatus })),
    ...movements.map((item) => ({ id: item.id, type: "Movimiento", title: item.reason, syncStatus: item.syncStatus })),
    ...onlineOrders.map((item) => ({ id: item.id, type: "Pedido web", title: item.number, syncStatus: item.syncStatus })),
    ...purchaseReceipts.map((item) => ({ id: item.id, type: "Compra", title: item.number, syncStatus: item.syncStatus })),
    ...customers.map((item) => ({ id: item.id, type: "Cliente", title: item.name, syncStatus: item.syncStatus })),
    ...suppliers.map((item) => ({ id: item.id, type: "Proveedor", title: item.name, syncStatus: item.syncStatus })),
    ...cashClosures.map((item) => ({ id: item.id, type: "Cierre", title: item.number, syncStatus: item.syncStatus })),
    ...cashShifts.map((item) => ({ id: item.id, type: "Turno", title: item.number, syncStatus: item.syncStatus })),
    ...supplierPayments.map((item) => ({ id: item.id, type: "Pago proveedor", title: item.supplier, syncStatus: item.syncStatus })),
    ...capitalEntries.map((item) => ({ id: item.id, type: "Capital", title: item.source, syncStatus: item.syncStatus }))
  ].filter((item) => item.syncStatus !== "sincronizado");
  const permissionOptions = [
    ...sections.map((section) => ({ key: section.id, label: section.label })),
    { key: "descuentos", label: "Descuentos" }
  ] as const;
  const tabs: { id: SettingsPage; label: string; icon: typeof Gear }[] = [
    { id: "roles", label: "Roles y permisos", icon: Users },
    { id: "operativa", label: "Operativa", icon: Gear },
    { id: "categorias", label: "Categorias", icon: ListBullets },
    { id: "sincronizacion", label: "Sincronizacion", icon: ArrowClockwise },
    { id: "atajos", label: "Atajos", icon: Keyboard }
  ];

  return (
    <section className="workspace">
      <div className="module-workspace">
        <div className="module-topbar" aria-label="Secciones de configuracion">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button key={tab.id} className={clsx("module-tab", settingsPage === tab.id && "active")} onClick={() => setSettingsPage(tab.id)}>
                <Icon size={18} weight="duotone" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        {settingsPage === "roles" && (
        <Panel title="Roles y permisos">
          <div className="settings-list">
            {Object.entries(rolePermissions).map(([role, allowed]) => {
              const settingRole = role as Role;
              return (
              <div key={role}>
                <div>
                  <strong>{roleLabels[settingRole]}</strong>
                  <span>{allowed.length} modulo(s) visibles</span>
                </div>
                <div className="settings-chips">
                  {permissionOptions.map((permission) => (
                    <label className="permission-chip" key={permission.key}>
                      <input
                        type="checkbox"
                        checked={(permission.key === "capital" || permission.key === "tesoreria") && settingRole !== "dueno" ? false : allowed.includes(permission.key)}
                        disabled={(permission.key === "capital" || permission.key === "tesoreria") && settingRole !== "dueno"}
                        onChange={(event) => {
                          const next = event.target.checked ? [...allowed, permission.key] : allowed.filter((item) => item !== permission.key);
                          updateRolePermissions(settingRole, next);
                        }}
                      />
                      {permission.label}
                    </label>
                  ))}
                </div>
              </div>
              );
            })}
          </div>
        </Panel>
        )}
        {settingsPage === "operativa" && (
        <Panel title="Configuracion operativa">
          <div className="form-grid two">
            <label>
              Nombre comercial
              <input value={profileDraft.businessName} onChange={(event) => setProfileDraft({ ...profileDraft, businessName: event.target.value })} />
            </label>
            <label>
              Moneda
              <input value={profileDraft.currency} onChange={(event) => setProfileDraft({ ...profileDraft, currency: event.target.value.toUpperCase() })} />
            </label>
            <label>
              Dominio web
              <input value={profileDraft.publicDomain} onChange={(event) => setProfileDraft({ ...profileDraft, publicDomain: event.target.value })} />
            </label>
            <label>
              Subdominio interno
              <input value={profileDraft.internalDomain} onChange={(event) => setProfileDraft({ ...profileDraft, internalDomain: event.target.value })} />
            </label>
            <label>
              Telefono
              <input value={profileDraft.phone} onChange={(event) => setProfileDraft({ ...profileDraft, phone: event.target.value })} placeholder="Telefono o WhatsApp" />
            </label>
            <label>
              Direccion
              <input value={profileDraft.address} onChange={(event) => setProfileDraft({ ...profileDraft, address: event.target.value })} placeholder="Local, ciudad o punto de retiro" />
            </label>
          </div>
          <div className="form-grid one compact">
            <label>
              Leyenda de comprobante interno
              <input value={profileDraft.receiptLegend} onChange={(event) => setProfileDraft({ ...profileDraft, receiptLegend: event.target.value })} />
            </label>
            <label>
              Politica de backups
              <input value={profileDraft.backupSchedule} onChange={(event) => setProfileDraft({ ...profileDraft, backupSchedule: event.target.value })} />
            </label>
            <button className="primary-action" onClick={() => updateBusinessProfile(profileDraft)}>
              <CheckCircle size={19} /> Guardar configuracion
            </button>
          </div>
          <div className="settings-grid">
            <SettingItem title="Perfil del negocio" text="Nombre comercial, datos de contacto, moneda y leyenda de comprobantes internos." />
            <SettingItem title="Catalogo" text="Categorias precargadas, visibilidad web y criterios de publicacion." />
            <SettingItem title="Caja y ventas" text="Medios de pago, descuentos permitidos y comprobante PDF interno." />
            <SettingItem title="Stock" text="Alertas de bajo stock, movimientos permitidos y control de costos." />
            <SettingItem title="Dominio publico" text={businessProfile.publicDomain} />
            <SettingItem title="Sistema interno" text={businessProfile.internalDomain} />
          </div>
          <div className="brand-concepts-panel">
            <div>
              <strong>Marca elegida</strong>
              <span>Fuente maestra: public/brand/regaleria-shop-logo_NEW.af. Exportacion web: public/brand/regaleria-shop-logo.svg.</span>
            </div>
            <img src="/brand/regaleria-shop-logo.svg" alt="Logo Regaleria Shop" />
          </div>
        </Panel>
        )}
        {settingsPage === "categorias" && (
        <Panel title="Categorias">
          <div className="form-grid one compact">
            <label>
              Nueva categoria
              <input value={newCategory} onChange={(event) => setNewCategory(event.target.value)} placeholder="Ej: Navidad" />
            </label>
            <button className="secondary-action full" onClick={() => {
              addCategory(newCategory);
              setNewCategory("");
            }} disabled={!newCategory.trim()}>
              <PlusCircle size={18} /> Agregar categoria
            </button>
          </div>
          <div className="settings-chips category-admin">
            {categories.map((category) => (
              <span className="chip" key={category}>
                {category}
                <button title={`Quitar ${category}`} onClick={() => removeCategory(category)}>x</button>
              </span>
            ))}
          </div>
        </Panel>
        )}
        {settingsPage === "atajos" && (
        <Panel title="Atajos de mostrador">
          <div className="settings-grid">
            <SettingItem title="F2" text="Ir directo a Ventas desde cualquier pantalla." />
            <SettingItem title="Ctrl / Cmd + K" text="Enfocar busqueda rapida global." />
          </div>
        </Panel>
        )}
        {settingsPage === "sincronizacion" && (
        <div className="split">
        <Panel title="Base para offline parcial">
          <div className="timeline">
            <Decision tone="calm" title="IDs locales" text="Las ventas, gastos, pedidos y movimientos nuevos usan prefijo local para sincronizar despues." />
            <Decision tone="growth" title="Estados de sincronizacion" text="Cada entidad operativa tiene estado sincronizado, pendiente, conflicto o fallo." />
            <Decision tone="urgent" title="Conflictos de stock" text="Si una operacion futura no puede sincronizar por falta de stock, queda marcada para resolver manualmente." />
          </div>
        </Panel>
        <Panel title="Cola local de sincronizacion">
          <DataList
            items={pendingItems.slice(0, 8).map((item) => ({
              title: `${item.type}: ${item.title}`,
              meta: item.syncStatus,
              value: "pendiente"
            }))}
          />
          <div className="checkout-row">
            <span>{pendingItems.length} elemento(s) en cola.</span>
            <button className="primary-action" onClick={markAllSynced} disabled={!pendingItems.length}>
              <ArrowClockwise size={19} /> Sincronizar ahora
            </button>
          </div>
        </Panel>
      </div>
        )}
      </div>
    </section>
  );
}

function LegacyPublicShop() {
  const products = useStore((state) => state.products);
  const catalogStatus = useStore((state) => state.catalogStatus);
  const onlineOrders = useStore((state) => state.onlineOrders);
  const emailMessages = useStore((state) => state.emailMessages);
  const addOnlineOrder = useStore((state) => state.addOnlineOrder);
  const publishableProducts = products.filter((product) => product.publishable);
  const categories = Array.from(new Set(publishableProducts.map((product) => product.category))).sort();
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Todos");
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [storePage, setStorePage] = useState<"catalog" | "cart">("catalog");
  const [customerName, setCustomerName] = useState("");
  const [customerContact, setCustomerContact] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState<"retiro" | "envio">("retiro");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [cart, setCart] = useState<SaleLine[]>([]);
  const [orderMessage, setOrderMessage] = useState("");
  const selectedProduct = publishableProducts.find((product) => product.id === selectedProductId);
  const visibleProducts = publishableProducts.filter((product) => {
    const matchesCategory = selectedCategory === "Todos" || product.category === selectedCategory;
    const search = query.trim().toLowerCase();
    return matchesCategory && (!search || `${product.name} ${product.description} ${product.category} ${product.variants.map((variant) => `${variant.name} ${variant.sku} ${variant.barcode}`).join(" ")}`.toLowerCase().includes(search));
  });

  useEffect(() => {
    const title = storePage === "cart"
      ? "Carrito | Regaleria Shop"
      : selectedProduct
      ? selectedProduct.seoTitle || `${selectedProduct.name} | Regaleria Shop`
      : selectedCategory !== "Todos"
        ? `${selectedCategory} | Regaleria Shop`
        : "Regaleria Shop | Regalos, deco y accesorios";
    const description = storePage === "cart"
      ? "Revisá tu compra, elegí retiro o envío y confirmá tu pedido."
      : selectedProduct?.seoDescription || selectedProduct?.description || "Encontrá regalos, deco, bazar y accesorios con stock actualizado.";
    document.title = title;
    setMetaDescription(description);
  }, [selectedCategory, selectedProduct, storePage]);

  const addToCart = (product: Product, variant: Product["variants"][number]) => {
    if (variant.stock < 1) return;
    setCart((current) => mergeLine(current, buildUiSaleLine(product, variant, 1, publicVariantPrice(variant))));
    setOrderMessage(`${product.name} se agregó al carrito.`);
  };
  const updateCartQuantity = (variantId: string, nextQuantity: number) => {
    const product = publishableProducts.find((item) => item.variants.some((variant) => variant.id === variantId));
    const variant = product?.variants.find((item) => item.id === variantId);
    if (!variant) return;
    setCart((current) => current
      .map((line) => line.variantId === variantId ? { ...line, quantity: Math.min(nextQuantity, variant.stock) } : line)
      .filter((line) => line.quantity > 0));
  };
  const submitOrder = async () => {
    setOrderMessage("Registrando pedido...");
    const order = await addOnlineOrder({ customerName, customerContact, customerEmail, deliveryMethod, deliveryAddress, lines: cart });
    if (order) {
      setCustomerName("");
      setCustomerContact("");
      setCustomerEmail("");
      setDeliveryAddress("");
      setCart([]);
      setOrderMessage(`Pedido ${order.number} recibido. Te enviaremos la confirmación por correo.`);
    } else {
      setOrderMessage("No se pudo registrar el pedido. Revisa los datos e intenta nuevamente.");
    }
  };
  const heroProduct = publishableProducts.find((product) => product.imageUrl) ?? publishableProducts[0];

  return (
    <section className="storefront">
      <header className="store-header">
        <button className="store-brand" onClick={() => {
          setStorePage("catalog");
          setSelectedProductId(null);
          setSelectedCategory("Todos");
        }}>
          <BrandMark className="store-brand-mark" />
          <span><strong>Regaleria</strong><small>Shop</small></span>
        </button>
        <label className="store-search">
          <MagnifyingGlass size={20} />
          <input value={query} onChange={(event) => {
            setQuery(event.target.value);
            setStorePage("catalog");
            setSelectedProductId(null);
          }} placeholder="Buscar regalos, descripcion o codigo" />
        </label>
        <button
          className={clsx("store-cart-button", storePage === "cart" && "active")}
          aria-label={`Carrito, ${cart.reduce((sum, line) => sum + line.quantity, 0)} productos`}
          onClick={() => setStorePage("cart")}
        >
          <ShoppingCartSimple size={22} />
          <span>{cart.reduce((sum, line) => sum + line.quantity, 0)}</span>
        </button>
      </header>
      <nav className="store-categories" aria-label="Categorías de la tienda">
        <button className={clsx(selectedCategory === "Todos" && "active")} onClick={() => {
          setStorePage("catalog");
          setSelectedCategory("Todos");
          setSelectedProductId(null);
        }}><House size={17} /> Inicio</button>
        {categories.map((category) => (
          <button key={category} className={clsx(selectedCategory === category && "active")} onClick={() => {
            setStorePage("catalog");
            setSelectedCategory(category);
            setSelectedProductId(null);
          }}>{category}</button>
        ))}
      </nav>
      {storePage === "cart" ? (
        <main className="store-cart-page">
          <button className="store-back-button" onClick={() => setStorePage("catalog")}>
            <ArrowLeft size={18} /> Seguir comprando
          </button>
          <div className="store-cart-title">
            <div>
              <span>Tu compra</span>
              <h1>Carrito</h1>
              <p>{cart.length ? "Revisá los productos y completá los datos para confirmar." : "Todavía no agregaste productos."}</p>
            </div>
            <strong>{formatMoney(saleLineTotal(cart))}</strong>
          </div>
          {cart.length ? (
            <div className="store-cart-layout">
              <section className="store-cart-items" aria-label="Productos del carrito">
                {cart.map((line) => {
                  const product = publishableProducts.find((item) => item.id === line.productId);
                  const variant = product?.variants.find((item) => item.id === line.variantId);
                  return (
                    <article key={line.variantId} className="store-cart-line">
                      <img src={product?.imageUrl} alt="" />
                      <div className="store-cart-line-info">
                        <strong>{line.name}</strong>
                        <span>{variant?.name} · {line.sku}</span>
                        <small>{formatMoney(line.unitPrice)} por unidad</small>
                      </div>
                      <div className="store-quantity-control" aria-label={`Cantidad de ${line.name}`}>
                        <button aria-label={`Quitar una unidad de ${line.name}`} onClick={() => updateCartQuantity(line.variantId, line.quantity - 1)}>
                          <MinusCircle size={20} />
                        </button>
                        <strong>{line.quantity}</strong>
                        <button aria-label={`Agregar una unidad de ${line.name}`} onClick={() => updateCartQuantity(line.variantId, line.quantity + 1)} disabled={line.quantity >= (variant?.stock ?? line.quantity)}>
                          <PlusCircle size={20} />
                        </button>
                      </div>
                      <strong className="store-cart-line-total">{formatMoney(line.quantity * line.unitPrice)}</strong>
                      <button className="icon-button" aria-label={`Eliminar ${line.name} del carrito`} onClick={() => setCart((current) => current.filter((item) => item.variantId !== line.variantId))}>
                        <Trash size={18} />
                      </button>
                    </article>
                  );
                })}
              </section>
              <aside className="store-cart-summary">
                <h2>Datos de la compra</h2>
                <div className="store-checkout-form">
                  <label>
                    Nombre
                    <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="Nombre y apellido" />
                  </label>
                  <label>
                    Email
                    <input type="email" value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} placeholder="tu@email.com" />
                  </label>
                  <label>
                    Teléfono
                    <input value={customerContact} onChange={(event) => setCustomerContact(event.target.value)} placeholder="WhatsApp o teléfono" />
                  </label>
                  <div className="segmented-control">
                    <button className={clsx(deliveryMethod === "retiro" && "active")} onClick={() => setDeliveryMethod("retiro")}>Retiro</button>
                    <button className={clsx(deliveryMethod === "envio" && "active")} onClick={() => setDeliveryMethod("envio")}>Envío</button>
                  </div>
                  {deliveryMethod === "envio" && <label>Dirección<input value={deliveryAddress} onChange={(event) => setDeliveryAddress(event.target.value)} placeholder="Calle, número y localidad" /></label>}
                </div>
                <div className="store-cart-total">
                  <span>Total</span>
                  <strong>{formatMoney(saleLineTotal(cart))}</strong>
                </div>
                <button className="store-checkout-button" onClick={submitOrder} disabled={!customerName.trim() || !customerContact.trim() || !customerEmail.includes("@") || (deliveryMethod === "envio" && !deliveryAddress.trim())}>
                  Confirmar pedido
                </button>
                {orderMessage && <p className="store-order-message" aria-live="polite">{orderMessage}</p>}
              </aside>
            </div>
          ) : (
            <div className="store-cart-empty">
              <ShoppingCartSimple size={38} />
              <h2>{orderMessage.startsWith("Pedido ") ? "Pedido confirmado" : "Tu carrito está vacío"}</h2>
              <p>{orderMessage || "Explorá el catálogo y agregá los productos que quieras comprar."}</p>
              <button className="store-primary-button" onClick={() => setStorePage("catalog")}>Ver productos</button>
            </div>
          )}
        </main>
      ) : (
        <>
      {!selectedProduct && selectedCategory === "Todos" && !query.trim() && (
        <section className="store-hero" style={heroProduct ? { backgroundImage: `linear-gradient(90deg, rgba(18,42,33,.92), rgba(18,42,33,.28)), url("${heroProduct.imageUrl}")` } : undefined}>
          <div>
            <span>Regalos para cada momento</span>
            <h1>Encontrá algo especial sin dar mil vueltas</h1>
            <p>Productos con stock actualizado, retiro en el local y opciones de envío.</p>
            <button onClick={() => document.getElementById("store-products")?.scrollIntoView({ behavior: "smooth" })}>Ver productos</button>
          </div>
        </section>
      )}
      <div className="store-benefits">
        <span><Truck size={21} /> Envíos y retiro</span>
        <span><CheckCircle size={21} /> Stock actualizado</span>
        <span><Heart size={21} /> Selección para regalar</span>
      </div>
      {selectedProduct ? (
        <StoreProductDetail product={selectedProduct} onBack={() => setSelectedProductId(null)} onAdd={addToCart} />
      ) : (
        <main className="store-content" id="store-products">
          <div className="store-section-heading">
            <div>
              <span>{selectedCategory === "Todos" ? "Catálogo" : selectedCategory}</span>
              <h2>{query.trim() ? `Resultados para “${query.trim()}”` : selectedCategory === "Todos" ? "Productos destacados" : `Todo en ${selectedCategory}`}</h2>
            </div>
            <strong>{catalogStatus === "cargando" ? "Actualizando..." : `${visibleProducts.length} productos`}</strong>
          </div>
          <div className="store-product-grid">
            {visibleProducts.map((product) => {
              const available = product.variants.filter((variant) => variant.stock > 0);
              const startingPrice = Math.min(...product.variants.map(publicVariantPrice));
              return (
                <article className="store-product-card" key={product.id}>
                  <button className="store-product-image" onClick={() => setSelectedProductId(product.id)}>
                    <img src={product.imageUrl} alt={`${product.name}, ${product.category}`} />
                  </button>
                  <div>
                    <span>{product.category}</span>
                    <button className="store-product-name" onClick={() => setSelectedProductId(product.id)}>{product.name}</button>
                    <strong>{formatMoney(startingPrice)}</strong>
                    <small>{available.length ? `${available.length} opción(es) con stock` : "Sin stock"}</small>
                    <button className="store-primary-button" onClick={() => available[0] && addToCart(product, available[0])} disabled={!available.length}>
                      <ShoppingCartSimple size={18} /> Agregar
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {!visibleProducts.length && <div className="store-empty">No encontramos productos con esos filtros.</div>}
        </main>
      )}
        </>
      )}
      {!isPublicWebsite() && (
        <section className="store-admin-preview">
          <Panel title="Pedidos y correos generados">
            <DataList
            items={onlineOrders.slice(0, 4).map((order) => ({
              title: order.number,
              meta: `${order.customerName} · ${order.status} · ${order.deliveryMethod}`,
              value: formatMoney(order.total)
            }))}
          />
          <DataList items={emailMessages.slice(0, 4).map((email) => ({ title: email.subject, meta: `${email.to} · ${email.status}`, value: email.kind }))} />
          </Panel>
        </section>
      )}
      <footer className="store-footer">
        <div className="store-brand"><BrandMark className="store-brand-mark" /><span><strong>Regaleria</strong><small>Shop</small></span></div>
        <p>Regalos, deco y accesorios seleccionados con cariño.</p>
        <span><EnvelopeSimple size={17} /> Atención por email y WhatsApp</span>
      </footer>
    </section>
  );
}

function StoreProductDetail({ product, onBack, onAdd }: { product: Product; onBack: () => void; onAdd: (product: Product, variant: Product["variants"][number]) => void }) {
  const gallery = product.imageUrls?.length ? product.imageUrls : [product.imageUrl];
  const [image, setImage] = useState(gallery[0]);
  const [variantId, setVariantId] = useState(product.variants.find((variant) => variant.stock > 0)?.id ?? product.variants[0]?.id ?? "");
  const variant = product.variants.find((item) => item.id === variantId);
  return (
    <main className="store-product-detail">
      <button className="store-back-button" onClick={onBack}>Volver al catálogo</button>
      <div className="store-product-gallery">
        <img src={image} alt={product.name} />
        <div>{gallery.map((url, index) => <button key={url} className={clsx(url === image && "active")} onClick={() => setImage(url)}><img src={url} alt={`${product.name}, vista ${index + 1}`} /></button>)}</div>
      </div>
      <div className="store-product-info">
        <span>{product.category}</span>
        <h1>{product.name}</h1>
        <p>{product.description}</p>
        <label>Elegí una opción<select value={variantId} onChange={(event) => setVariantId(event.target.value)}>{product.variants.map((item) => <option key={item.id} value={item.id} disabled={item.stock < 1}>{item.name} · {formatMoney(publicVariantPrice(item))}{item.stock < 1 ? " · Sin stock" : ""}</option>)}</select></label>
        {variant && <><strong className="store-detail-price">{formatMoney(publicVariantPrice(variant))}</strong><small>{variant.stock > 0 ? `${variant.stock} disponible(s)` : "Sin stock"}</small></>}
        <button className="store-primary-button large" onClick={() => variant && onAdd(product, variant)} disabled={!variant || variant.stock < 1}><ShoppingCartSimple size={20} /> Agregar al carrito</button>
      </div>
    </main>
  );
}

function SeoGuidance({
  name,
  description,
  seoTitle,
  seoDescription,
  onTitleChange,
  onDescriptionChange
}: {
  name: string;
  description: string;
  seoTitle: string;
  seoDescription: string;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
}) {
  const titleValue = seoTitle || name;
  const descriptionValue = seoDescription || description;
  const checks = [
    { ok: titleValue.length >= 30 && titleValue.length <= 60, text: "Título entre 30 y 60 caracteres" },
    { ok: descriptionValue.length >= 90 && descriptionValue.length <= 160, text: "Descripción entre 90 y 160 caracteres" },
    { ok: name.trim().length > 3 && titleValue.toLowerCase().includes(name.trim().toLowerCase().split(" ")[0] ?? ""), text: "El título menciona el producto" },
    { ok: description.trim().length >= 40, text: "La ficha explica qué es y para quién sirve" }
  ];
  const score = checks.filter((check) => check.ok).length;
  return (
    <details className="seo-guidance">
      <summary className="seo-heading">
        <div><strong>SEO para la web</strong><span>{score}/4 recomendaciones cumplidas</span></div>
        <span className={clsx("seo-score", score >= 3 && "good")}>{score >= 3 ? "Bien preparado" : "A mejorar"}</span>
      </summary>
      <div className="seo-content">
        <label>Título SEO<input value={seoTitle} onChange={(event) => onTitleChange(event.target.value)} placeholder={name ? `${name} | Regaleria Shop` : "Nombre del producto | Regaleria Shop"} /><small>{titleValue.length}/60</small></label>
        <label>Descripción SEO<textarea value={seoDescription} onChange={(event) => onDescriptionChange(event.target.value)} placeholder={description || "Resumen claro del producto, beneficio y ocasión de regalo."} /><small>{descriptionValue.length}/160</small></label>
        <div className="seo-checks">{checks.map((check) => <span className={clsx(check.ok && "complete")} key={check.text}><CheckCircle size={15} /> {check.text}</span>)}</div>
      </div>
    </details>
  );
}

function ProductCard({ product, onEdit, viewMode }: { product: Product; onEdit: () => void; viewMode: "grid" | "list" }) {
  const [imageIndex, setImageIndex] = useState(0);
  const totalStock = product.variants.reduce((sum, variant) => sum + variant.stock, 0);
  const prices = product.variants.map((variant) => variant.price).filter((price) => price > 0);
  const priceFrom = prices.length ? Math.min(...prices) : 0;
  const gallery = product.imageUrls?.length ? product.imageUrls : [product.imageUrl];

  return (
    <article className={clsx("catalog-item", viewMode === "list" && "list-item")}>
      <div className="catalog-image-wrap">
        <img src={gallery[imageIndex] ?? product.imageUrl} alt="" onError={(event) => (event.currentTarget.style.visibility = "hidden")} />
        {gallery.length > 1 && (
          <div className="gallery-dots">
            {gallery.map((url, index) => (
              <button className={clsx(index === imageIndex && "active")} key={url} title={`Foto ${index + 1}`} onClick={() => setImageIndex(index)} />
            ))}
          </div>
        )}
      </div>
      <div className="catalog-summary">
        <div className="catalog-title-row">
          <div>
            <strong>{product.name}</strong>
            <span className="catalog-price">{priceFrom ? formatMoney(priceFrom) : "Sin precio"}</span>
            <p>{product.description}</p>
          </div>
          <button className="secondary-action compact-button" onClick={onEdit}>
            <PencilSimple size={18} /> Editar
          </button>
        </div>
        <div className="catalog-meta">
          <span className="chip">{product.category}</span>
          <span className="chip">{product.brand?.trim() || "Sin marca"}</span>
          <span className={clsx("chip", product.publishable && "success")}>{product.publishable ? "Web publica" : "Interno"}</span>
          <span className="chip">Stock {totalStock}</span>
        </div>
      </div>
    </article>
  );
}

function ProductEditor({
  product,
  products,
  categories,
  canDelete,
  canGeneratePremium,
  onSave,
  onDelete,
  onBack
}: {
  product: Product;
  products: Product[];
  categories: string[];
  canDelete: boolean;
  canGeneratePremium: boolean;
  onSave: (input: ProductUpdateInput) => Promise<boolean>;
  onDelete: (productId: string) => Promise<boolean>;
  onBack: () => void;
}) {
  const [imageStatus, setImageStatus] = useState("Seleccioná una o varias imágenes JPG, PNG o WebP.");
  const [selectedImage, setSelectedImage] = useState(0);
  const [draggedImageIndex, setDraggedImageIndex] = useState<number | null>(null);
  const [dragOverImageIndex, setDragOverImageIndex] = useState<number | null>(null);
  const [isSavingImage, setIsSavingImage] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [premiumImageUrl, setPremiumImageUrl] = useState("");
  const [premiumImageStatus, setPremiumImageStatus] = useState("");
  const [isGeneratingPremium, setIsGeneratingPremium] = useState(false);
  const [isEnrichingProduct, setIsEnrichingProduct] = useState(false);
  const [enrichmentStatus, setEnrichmentStatus] = useState("");
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState("");
  const [draft, setDraft] = useState({
    name: product.name,
    category: product.category,
    brand: product.brand ?? "",
    description: product.description,
    imageUrl: product.imageUrl,
    imageUrls: product.imageUrls?.length ? product.imageUrls : [product.imageUrl],
    slug: product.slug ?? slugify(product.name),
    seoTitle: product.seoTitle ?? "",
    seoDescription: product.seoDescription ?? "",
    commerce: normalizeProductCommerce(product.commerce),
    publishable: product.publishable
  });
  const [priceDrafts, setPriceDrafts] = useState(() => product.variants.map((variant) => ({
    variantId: variant.id,
    price: variant.price,
    usesWebPrice: variant.webPrice !== undefined,
    webPrice: variant.webPrice ?? variant.price,
    webCompareAtPrice: variant.webCompareAtPrice ?? 0,
    taxFreePrice: variant.taxFreePrice ?? 0
  })));

  useEffect(() => {
    setDraft({
      name: product.name,
      category: product.category,
      brand: product.brand ?? "",
      description: product.description,
      imageUrl: product.imageUrl,
      imageUrls: product.imageUrls?.length ? product.imageUrls : [product.imageUrl],
      slug: product.slug ?? slugify(product.name),
      seoTitle: product.seoTitle ?? "",
      seoDescription: product.seoDescription ?? "",
      commerce: normalizeProductCommerce(product.commerce),
      publishable: product.publishable
    });
    setPriceDrafts(product.variants.map((variant) => ({
      variantId: variant.id,
      price: variant.price,
      usesWebPrice: variant.webPrice !== undefined,
      webPrice: variant.webPrice ?? variant.price,
      webCompareAtPrice: variant.webCompareAtPrice ?? 0,
      taxFreePrice: variant.taxFreePrice ?? 0
    })));
    setSelectedImage(0);
    setDraggedImageIndex(null);
    setDragOverImageIndex(null);
    setPremiumImageUrl("");
    setPremiumImageStatus("");
    setIsGeneratingPremium(false);
    setIsEnrichingProduct(false);
    setEnrichmentStatus("");
  }, [product]);

  const categoryOptions = categories.includes(product.category) ? categories : [product.category, ...categories];
  const totalStock = product.variants.reduce((sum, variant) => sum + variant.stock, 0);
  const gallery = draft.imageUrls.filter(Boolean);
  const mainImage = gallery[selectedImage] ?? gallery[0] ?? product.imageUrl;

  const save = async () => {
    const imageUrls = gallery.length ? gallery : [draft.imageUrl].filter(Boolean);
    setSaveStatus("Guardando en la nube...");
    const saved = await onSave({
      productId: product.id,
      ...draft,
      imageUrl: imageUrls[0] || draft.imageUrl,
      imageUrls,
      pricing: priceDrafts.map((pricing) => ({
        variantId: pricing.variantId,
        price: Math.max(pricing.price, 0),
        webPrice: pricing.usesWebPrice ? Math.max(pricing.webPrice, 0) : null,
        webCompareAtPrice: pricing.webCompareAtPrice > 0 ? Math.max(pricing.webCompareAtPrice, 0) : null,
        taxFreePrice: pricing.taxFreePrice > 0 ? Math.max(pricing.taxFreePrice, 0) : null
      }))
    });
    if (saved) {
      onBack();
      return;
    }
    setSaveStatus("No se pudo guardar en la nube. Intenta nuevamente.");
  };
  const addImageUrl = (url: string) => {
    const clean = url.trim();
    if (!clean) return;
    setDraft((current) => {
      const next = [...current.imageUrls, clean];
      setSelectedImage(next.length - 1);
      return { ...current, imageUrl: current.imageUrl || clean, imageUrls: next };
    });
  };
  const removeImage = (index: number) => {
    setDraft((current) => {
      const next = current.imageUrls.filter((_, currentIndex) => currentIndex !== index);
      return { ...current, imageUrl: next[0] ?? "", imageUrls: next };
    });
    setSelectedImage(0);
  };
  const reorderImages = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= gallery.length || toIndex >= gallery.length) return;
    setDraft((current) => {
      const next = current.imageUrls.filter(Boolean);
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { ...current, imageUrl: next[0] ?? "", imageUrls: next };
    });
    setSelectedImage((current) => {
      if (current === fromIndex) return toIndex;
      if (fromIndex < current && current <= toIndex) return current - 1;
      if (toIndex <= current && current < fromIndex) return current + 1;
      return current;
    });
    setImageStatus("Orden actualizado. Guardá el producto para confirmar.");
  };
  const loadProductPhotos = async (files?: FileList | null) => {
    if (!files?.length) return;
    setIsSavingImage(true);
    setImageStatus(`Subiendo ${files.length} imagen(es)...`);
    const uploaded: string[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      try {
        uploaded.push(await uploadProductImage(product.id, draft.name || product.name, file));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : `No se pudo subir ${file.name}.`);
      }
    }
    if (uploaded.length) {
      setDraft((current) => {
        const next = [...current.imageUrls, ...uploaded];
        setSelectedImage(next.length - 1);
        return { ...current, imageUrl: current.imageUrl || uploaded[0], imageUrls: next };
      });
    }
    setImageStatus(errors.length ? `${uploaded.length} cargada(s). ${errors[0]}` : `${uploaded.length} imagen(es) guardada(s) en la nube. Guarda el producto para confirmar.`);
    setIsSavingImage(false);
  };
  const removeProduct = async () => {
    setDeleteStatus("Eliminando de la nube...");
    const deleted = await onDelete(product.id);
    if (deleted) {
      onBack();
      return;
    }
    setDeleteStatus("No se pudo eliminar el producto. Intenta nuevamente.");
  };
  const updatePriceDraft = (variantId: string, update: Partial<(typeof priceDrafts)[number]>) => {
    setPriceDrafts((current) => current.map((pricing) => pricing.variantId === variantId ? { ...pricing, ...update } : pricing));
  };
  const enrichProduct = async () => {
    setIsEnrichingProduct(true);
    setEnrichmentStatus("Analizando los datos y la imagen seleccionada...");
    try {
      const result = await generateProductEnrichment({
        productId: product.id,
        productName: draft.name,
        code: product.variants.map((variant) => variant.sku).filter(Boolean).join(", "),
        category: draft.category,
        brand: draft.brand,
        description: draft.description,
        imageUrl: mainImage
      });
      setDraft((current) => ({
        ...current,
        description: result.description || current.description,
        commerce: normalizeProductCommerce({
          ...current.commerce,
          ...result.commerce,
          giftProfile: {
            ...current.commerce.giftProfile,
            ...result.commerce.giftProfile
          }
        })
      }));
      setEnrichmentStatus("Propuesta aplicada al borrador. Revisala y guardá el producto para confirmar.");
    } catch (error) {
      setEnrichmentStatus(error instanceof Error ? error.message : "No se pudo completar la ficha comercial.");
    } finally {
      setIsEnrichingProduct(false);
    }
  };
  const generatePremiumImage = async () => {
    if (!mainImage) {
      setPremiumImageStatus("Seleccioná primero una imagen del producto.");
      return;
    }
    setIsGeneratingPremium(true);
    setPremiumImageUrl("");
    setPremiumImageStatus("Generando una propuesta. Puede tardar hasta dos minutos.");
    try {
      const result = await generateCatalogProductImage({
        productId: product.id,
        productName: draft.name || product.name,
        brand: draft.brand,
        imageUrl: mainImage
      });
      setPremiumImageUrl(result.imageUrl);
      setPremiumImageStatus("Propuesta lista. Revisá logos, etiquetas y colores antes de usarla.");
    } catch (error) {
      setPremiumImageStatus(error instanceof Error ? error.message : "No se pudo generar la foto premium.");
    } finally {
      setIsGeneratingPremium(false);
    }
  };
  const addPremiumToGallery = (useAsCover = false) => {
    if (!premiumImageUrl) return;
    setDraft((current) => {
      const existing = current.imageUrls.filter(Boolean).filter((url) => url !== premiumImageUrl);
      const next = useAsCover ? [premiumImageUrl, ...existing] : [...existing, premiumImageUrl];
      setSelectedImage(useAsCover ? 0 : next.length - 1);
      return { ...current, imageUrl: next[0] ?? current.imageUrl, imageUrls: next };
    });
    setImageStatus(useAsCover
      ? "Propuesta usada como portada en el borrador. Guardá el producto para confirmar."
      : "Propuesta agregada a la galería del borrador. Guardá el producto para confirmar.");
    setPremiumImageStatus("La imagen original se conserva. Este cambio todavía no está guardado.");
  };

  return (
    <section className="workspace product-editor-page">
      <div className="editor-header">
        <button className="secondary-action" onClick={onBack}>Volver al catalogo</button>
        <div>
          <span>Editar producto</span>
          <h2>{product.name}</h2>
        </div>
        <button className="primary-action" onClick={save} disabled={!draft.name.trim() || isSavingImage || isGeneratingPremium}>
          <CheckCircle size={18} /> Guardar producto
        </button>
        {saveStatus && <span className="muted-text">{saveStatus}</span>}
      </div>
      {canDelete && (
        <section className="delete-product-zone" aria-label="Eliminar producto">
          {!isConfirmingDelete ? (
            <>
              <div>
                <strong>Eliminar producto</strong>
                <span>Se quitará del catálogo y de la web. El historial de operaciones se conserva.</span>
              </div>
              <button className="danger-action" onClick={() => setIsConfirmingDelete(true)}>
                <Trash size={18} /> Eliminar
              </button>
            </>
          ) : (
            <>
              <div>
                <strong>¿Eliminar “{product.name}”?</strong>
                <span>Esta acción no se puede deshacer.</span>
                {deleteStatus && <span className="error-text">{deleteStatus}</span>}
              </div>
              <div className="delete-confirm-actions">
                <button className="secondary-action" onClick={() => {
                  setIsConfirmingDelete(false);
                  setDeleteStatus("");
                }}>Cancelar</button>
                <button className="danger-action" onClick={removeProduct} disabled={deleteStatus === "Eliminando de la nube..."}>
                  <Trash size={18} /> Confirmar eliminación
                </button>
              </div>
            </>
          )}
        </section>
      )}
      <div className="product-editor-layout">
        <section className="editor-media">
          <div className="editor-main-image">
            {mainImage ? <img src={mainImage} alt="" /> : <span>Sin imagen</span>}
          </div>
          <div className="image-tile-grid">
            {gallery.map((url, index) => (
              <button
                type="button"
                className={clsx(
                  "image-tile",
                  selectedImage === index && "active",
                  draggedImageIndex === index && "dragging",
                  dragOverImageIndex === index && draggedImageIndex !== index && "drag-target"
                )}
                key={`${url}-${index}`}
                draggable
                aria-grabbed={draggedImageIndex === index}
                aria-label={`Imagen ${index + 1} de ${gallery.length}. Arrastrá para ordenar.`}
                onClick={() => setSelectedImage(index)}
                onKeyDown={(event) => {
                  if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
                  event.preventDefault();
                  const targetIndex = event.key === "ArrowLeft" ? index - 1 : index + 1;
                  reorderImages(index, targetIndex);
                }}
                onDragStart={(event) => {
                  setDraggedImageIndex(index);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", String(index));
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setDragOverImageIndex(index);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const transferredIndex = Number(event.dataTransfer.getData("text/plain"));
                  const sourceIndex = draggedImageIndex ?? transferredIndex;
                  reorderImages(sourceIndex, index);
                  setDraggedImageIndex(null);
                  setDragOverImageIndex(null);
                }}
                onDragEnd={() => {
                  setDraggedImageIndex(null);
                  setDragOverImageIndex(null);
                }}
                title={`Ver imagen ${index + 1}. Arrastrá para cambiar su posición.`}
              >
                <img src={url} alt="" />
                <DotsSixVertical className="drag-handle" size={18} weight="bold" aria-hidden="true" />
                <span>{index + 1}</span>
              </button>
            ))}
            {Array.from({ length: Math.max(0, 4 - gallery.length) }).map((_, index) => (
              <label className="image-tile add-tile" key={`add-${index}`}>
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => loadProductPhotos(event.target.files)} />
                <PlusCircle size={24} />
              </label>
            ))}
          </div>
          {gallery.length > 1 && (
            <p className="image-order-help">
              <DotsSixVertical size={18} weight="bold" />
              Arrastrá las miniaturas para cambiar el orden. La primera imagen se usa como portada.
            </p>
          )}
          <div className="image-actions">
            <label className="secondary-action">
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => loadProductPhotos(event.target.files)} />
              <PlusCircle size={18} /> Agregar imagen
            </label>
            <button className="secondary-action" onClick={() => removeImage(selectedImage)} disabled={!gallery.length}>
              <Trash size={18} /> Quitar actual
            </button>
          </div>
          <span className="muted-text">{isSavingImage ? "Guardando imágenes..." : imageStatus}</span>
        </section>

        <section className="editor-details">
          <div className="editor-form-band">
            <label>
              Producto
              <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
            </label>
            <div className="form-grid two">
              <label>
                Categoria
                <select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>
                  {categoryOptions.map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </label>
              <label>
                Marca
                <input value={draft.brand} onChange={(event) => setDraft({ ...draft, brand: event.target.value })} placeholder="Ej: Stanley, Oreiro" />
              </label>
            </div>
            <label>
              Descripcion publicable
              <textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Descripcion corta para la web" />
            </label>
            <section className="pricing-editor" aria-label="Precios del producto">
              <div className="pricing-heading">
                <div><strong>Precios</strong><span>El precio interno se usa en caja; el web solo cambia cuando lo activás.</span></div>
              </div>
              {product.variants.map((variant) => {
                const pricing = priceDrafts.find((item) => item.variantId === variant.id);
                if (!pricing) return null;
                return (
                  <div className="variant-price-row" key={variant.id}>
                    <div className="variant-price-identity"><strong>{variant.name}</strong><span>{variant.sku || "Sin codigo"}</span></div>
                    <label>
                      Precio interno
                      <input aria-label={`Precio interno - ${variant.name}`} type="number" min="0" value={pricing.price} onChange={(event) => updatePriceDraft(variant.id, { price: Number(event.target.value) || 0 })} />
                    </label>
                    <label className="price-web-toggle">
                      <input aria-label={`Usar precio web - ${variant.name}`} type="checkbox" checked={pricing.usesWebPrice} onChange={(event) => updatePriceDraft(variant.id, { usesWebPrice: event.target.checked, webPrice: event.target.checked ? pricing.webPrice || pricing.price : pricing.webPrice })} />
                      Precio distinto en web
                    </label>
                    {pricing.usesWebPrice && <label>
                      Precio web
                      <input aria-label={`Precio web - ${variant.name}`} type="number" min="0" value={pricing.webPrice} onChange={(event) => updatePriceDraft(variant.id, { webPrice: Number(event.target.value) || 0 })} />
                    </label>}
                    <label>
                      Precio anterior verificado
                      <input aria-label={`Precio anterior - ${variant.name}`} type="number" min="0" value={pricing.webCompareAtPrice} onChange={(event) => updatePriceDraft(variant.id, { webCompareAtPrice: Number(event.target.value) || 0 })} />
                    </label>
                    <label>
                      Precio sin impuestos
                      <input aria-label={`Precio sin impuestos - ${variant.name}`} type="number" min="0" value={pricing.taxFreePrice} onChange={(event) => updatePriceDraft(variant.id, { taxFreePrice: Number(event.target.value) || 0 })} />
                    </label>
                  </div>
                );
              })}
            </section>
            <details className="product-commerce-editor">
              <summary><Gift size={19} /><span><strong>Ficha comercial y regalos</strong><small>Información, recomendaciones y datos para el buscador de regalos</small></span></summary>
              <div className="product-commerce-body">
                {canGeneratePremium && (
                  <section className="product-enrichment-assistant" aria-label="Asistente de ficha comercial">
                    <div>
                      <span className="eyebrow"><Sparkle size={16} weight="fill" /> Asistente de contenido</span>
                      <strong>Completá la ficha a partir del nombre, código y foto</strong>
                      <small>No inventa medidas ni materiales. Aplica una propuesta al borrador y nunca guarda automáticamente.</small>
                    </div>
                    <button className="secondary-action" type="button" onClick={enrichProduct} disabled={isEnrichingProduct || !draft.name.trim()}>
                      <Sparkle size={18} /> {isEnrichingProduct ? "Analizando..." : "Completar ficha con IA"}
                    </button>
                    {enrichmentStatus && <p>{enrichmentStatus}</p>}
                  </section>
                )}
                <div className="form-grid two">
                  <label>Propuesta de valor<textarea value={draft.commerce.valueProposition} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, valueProposition: event.target.value } })} placeholder="Una frase clara que explique por qué elegirlo" /></label>
                  <label>Qué es<textarea value={draft.commerce.whatIsIt} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, whatIsIt: event.target.value } })} /></label>
                  <label>Ideal para<textarea value={draft.commerce.idealFor} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, idealFor: event.target.value } })} /></label>
                  <label>Ocasiones<textarea value={draft.commerce.occasions} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, occasions: event.target.value } })} /></label>
                  <label>Qué incluye<input value={draft.commerce.includes.join(", ")} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, includes: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) } })} placeholder="Producto, caja, accesorio" /></label>
                  <label>Presentación<input value={draft.commerce.presentation} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, presentation: event.target.value } })} /></label>
                  <label>Materiales<input value={draft.commerce.materials} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, materials: event.target.value } })} /></label>
                  <label>Medidas<input value={draft.commerce.dimensions} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, dimensions: event.target.value } })} /></label>
                  <label>Colores o aromas<input value={draft.commerce.colorsOrScents} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, colorsOrScents: event.target.value } })} /></label>
                  <label>Cuidados<input value={draft.commerce.care} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, care: event.target.value } })} /></label>
                  <label>Tiempo de preparación<input value={draft.commerce.preparationTime} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, preparationTime: event.target.value } })} /></label>
                  <label>Política de cambio<input value={draft.commerce.changePolicy} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, changePolicy: event.target.value } })} /></label>
                  <label>Etiqueta comercial<select value={draft.commerce.badge} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, badge: event.target.value as typeof draft.commerce.badge } })}><option value="">Sin etiqueta</option><option value="nuevo">Nuevo</option><option value="edicion_limitada">Edición limitada</option><option value="pack_ahorro">Pack ahorro</option><option value="ultimas_unidades">Últimas unidades</option></select></label>
                </div>
                <div className="product-commerce-toggles">
                  <label className="check-row"><input type="checkbox" checked={draft.commerce.personalizable} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, personalizable: event.target.checked } })} /> Se puede personalizar</label>
                  <label className="check-row"><input type="checkbox" checked={draft.commerce.dedicationAvailable} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, dedicationAvailable: event.target.checked } })} /> Admite dedicatoria</label>
                  <label className="check-row"><input type="checkbox" checked={draft.commerce.directDeliveryAvailable} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, directDeliveryAvailable: event.target.checked } })} /> Puede enviarse al destinatario</label>
                </div>
                <section className="gift-profile-editor">
                  <h4>Buscador de regalos</h4>
                  <div className="form-grid three">
                    <label>Destinatarios<input value={draft.commerce.giftProfile.recipients.join(", ")} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, giftProfile: { ...draft.commerce.giftProfile, recipients: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) } } })} placeholder="mamá, pareja, colega" /></label>
                    <label>Ocasiones<input value={draft.commerce.giftProfile.occasions.join(", ")} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, giftProfile: { ...draft.commerce.giftProfile, occasions: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) } } })} /></label>
                    <label>Intereses<input value={draft.commerce.giftProfile.interests.join(", ")} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, giftProfile: { ...draft.commerce.giftProfile, interests: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) } } })} /></label>
                  </div>
                  <label className="check-row"><input type="checkbox" checked={draft.commerce.giftProfile.urgentReady} onChange={(event) => setDraft({ ...draft, commerce: { ...draft.commerce, giftProfile: { ...draft.commerce.giftProfile, urgentReady: event.target.checked } } })} /> Puede prepararse en el día</label>
                </section>
                {(["crossSellProductIds", "upsellProductIds", "downsellProductIds"] as const).map((field) => (
                  <section className="commerce-relations" key={field}>
                    <h4>{field === "crossSellProductIds" ? "Complementos (máximo 3)" : field === "upsellProductIds" ? "Opciones superiores (máximo 3)" : "Alternativas económicas (máximo 3)"}</h4>
                    <div>
                      {products.filter((item) => item.id !== product.id && item.publishable).map((item) => {
                        const selected = draft.commerce[field].includes(item.id);
                        return <label key={item.id}><input type="checkbox" checked={selected} disabled={!selected && draft.commerce[field].length >= 3} onChange={() => setDraft({ ...draft, commerce: { ...draft.commerce, [field]: selected ? draft.commerce[field].filter((id) => id !== item.id) : [...draft.commerce[field], item.id] } })} /> {item.name}</label>;
                      })}
                    </div>
                  </section>
                ))}
              </div>
            </details>
            <SeoGuidance
              name={draft.name}
              description={draft.description}
              seoTitle={draft.seoTitle}
              seoDescription={draft.seoDescription}
              onTitleChange={(seoTitle) => setDraft({ ...draft, seoTitle })}
              onDescriptionChange={(seoDescription) => setDraft({ ...draft, seoDescription })}
            />
            <label className="check-row">
              <input type="checkbox" checked={draft.publishable} onChange={(event) => setDraft({ ...draft, publishable: event.target.checked })} />
              Mostrar en web publica
            </label>
          </div>
          <div className="catalog-meta">
            <span className="chip">{draft.category}</span>
            <span className="chip">{draft.brand.trim() || "Sin marca"}</span>
            <span className={clsx("chip", draft.publishable && "success")}>{draft.publishable ? "Web publica" : "Interno"}</span>
          <span className="chip">Stock {totalStock}</span>
          </div>
        </section>
      </div>
      {canGeneratePremium && (
        <section className="catalog-premium-tool" aria-labelledby="catalog-premium-title">
          <header className="catalog-premium-header">
            <div>
              <span className="catalog-premium-eyebrow"><Sparkle size={16} weight="fill" /> Asistente de imagen</span>
              <h3 id="catalog-premium-title">Foto premium para catálogo</h3>
              <p>Centra el producto, mejora la iluminación y crea un fondo blanco sin reemplazar la foto original.</p>
            </div>
            <span className="catalog-premium-badge">Revisión obligatoria</span>
          </header>
          <div className="catalog-premium-grid">
            <figure>
              <figcaption>Imagen seleccionada</figcaption>
              <div className="catalog-premium-image">
                {mainImage ? <img src={mainImage} alt={`Imagen original de ${draft.name}`} /> : <span>Seleccioná una imagen</span>}
              </div>
            </figure>
            <figure>
              <figcaption>Propuesta premium</figcaption>
              <div className={clsx("catalog-premium-image", !premiumImageUrl && "empty")}>
                {premiumImageUrl
                  ? <img src={premiumImageUrl} alt={`Propuesta premium para ${draft.name}`} />
                  : <span><Sparkle size={26} /> El resultado aparecerá acá para que lo revises.</span>}
              </div>
            </figure>
          </div>
          <div className="catalog-premium-footer">
            <div>
              <strong>La IA no publica ni guarda automáticamente.</strong>
              <span>{premiumImageStatus || "Elegí la foto correcta arriba y generá una sola propuesta lista para catálogo."}</span>
            </div>
            <div className="catalog-premium-actions">
              {premiumImageUrl && (
                <>
                  <button className="secondary-action" type="button" onClick={() => addPremiumToGallery(false)}>
                    <PlusCircle size={18} /> Agregar a galería
                  </button>
                  <button className="secondary-action" type="button" onClick={() => addPremiumToGallery(true)}>
                    <CheckCircle size={18} /> Usar como portada
                  </button>
                </>
              )}
              <button className="primary-action" type="button" onClick={generatePremiumImage} disabled={!mainImage || isGeneratingPremium}>
                <Sparkle size={18} weight="fill" /> {isGeneratingPremium ? "Generando..." : premiumImageUrl ? "Generar otra propuesta" : "Generar foto premium"}
              </button>
            </div>
          </div>
        </section>
      )}
    </section>
  );
}

function SettingItem({ title, text }: { title: string; text: string }) {
  return (
    <article>
      <strong>{title}</strong>
      <span>{text}</span>
    </article>
  );
}

function ContactForm({
  draft,
  setDraft,
  primaryLabel,
  onSubmit
}: {
  draft: { name: string; phone: string; email: string; note: string };
  setDraft: (draft: { name: string; phone: string; email: string; note: string }) => void;
  primaryLabel: string;
  onSubmit: () => void;
}) {
  return (
    <div className="form-grid one">
      <label>
        Nombre
        <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
      </label>
      <div className="form-grid two">
        <label>
          Telefono
          <input value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} />
        </label>
        <label>
          Email
          <input value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} />
        </label>
      </div>
      <label>
        Nota
        <input value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
      </label>
      <button className="primary-action" onClick={onSubmit} disabled={!draft.name.trim()}>
        <PlusCircle size={19} /> {primaryLabel}
      </button>
    </div>
  );
}

function ContactList<T extends Customer | Supplier>({
  contacts,
  empty,
  onEdit,
  onDelete,
  onRestore,
  restoreLabel = "Restaurar"
}: {
  contacts: T[];
  empty: string;
  onEdit: (contact: T) => void;
  onDelete?: (contact: T) => void;
  onRestore?: (contact: T) => void;
  restoreLabel?: string;
}) {
  if (!contacts.length) return <div className="empty-lines">{empty}</div>;
  return (
    <div className="table contact-list">
      {contacts.map((contact) => (
        <div className="table-row" key={contact.id}>
          <div>
            <strong>{contact.name}</strong>
            <span>{[contact.phone, contact.email, contact.note].filter(Boolean).join(" · ") || "Sin datos extra"}</span>
          </div>
          <Status status={contact.syncStatus} />
          <div className="contact-actions">
            {onRestore ? (
              <button className="secondary-action" onClick={() => onRestore(contact)}>
                <ArrowClockwise size={17} /> {restoreLabel}
              </button>
            ) : (
              <button className="secondary-action" onClick={() => onEdit(contact)}>
                <PencilSimple size={17} /> Editar
              </button>
            )}
            {onDelete && (
              <button className="secondary-action danger" onClick={() => onDelete(contact)}>
                <Trash size={17} /> Borrar
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function ExpenseForm({
  amount,
  setAmount,
  category,
  setCategory,
  vendor,
  setVendor,
  note,
  setNote,
  onSubmit,
  primaryLabel
}: {
  amount: number;
  setAmount: (value: number) => void;
  category: string;
  setCategory: (value: string) => void;
  vendor: string;
  setVendor: (value: string) => void;
  note: string;
  setNote: (value: string) => void;
  onSubmit: () => void;
  primaryLabel: string;
}) {
  return (
    <div className="form-grid one">
      <label>
        Categoria
        <select value={category} onChange={(event) => setCategory(event.target.value)}>
          <option>Reposicion</option>
          <option>Servicios</option>
          <option>Alquiler</option>
          <option>Sueldos</option>
          <option>Otro</option>
        </select>
      </label>
      <label>
        Monto
        <input type="number" min={0} value={amount} onChange={(event) => setAmount(Number(event.target.value))} />
      </label>
      <label>
        Proveedor
        <input value={vendor} onChange={(event) => setVendor(event.target.value)} placeholder="Nombre o comercio" />
      </label>
      <label>
        Nota
        <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Detalle corto" />
      </label>
      <button className="primary-action" onClick={onSubmit} disabled={amount <= 0}>
        <Wallet size={19} /> {primaryLabel}
      </button>
    </div>
  );
}

function ExpenseList({
  expenses,
  empty,
  onEdit,
  onDelete,
  onRestore
}: {
  expenses: Expense[];
  empty: string;
  onEdit?: (expense: Expense) => void;
  onDelete?: (expense: Expense) => void;
  onRestore?: (expense: Expense) => void;
}) {
  if (!expenses.length) return <div className="empty-lines">{empty}</div>;
  return (
    <div className="table contact-list">
      {expenses.map((expense) => (
        <div className="table-row" key={expense.id}>
          <div>
            <strong>{expense.category}</strong>
            <span>{[expense.vendor, expense.note, new Date(expense.createdAt).toLocaleString("es-AR")].filter(Boolean).join(" · ")}</span>
          </div>
          <strong>{formatMoney(expense.amount)}</strong>
          <Status status={expense.syncStatus} />
          <div className="contact-actions">
            {onRestore ? (
              <button className="secondary-action" onClick={() => onRestore(expense)}>
                <ArrowClockwise size={17} /> Restaurar
              </button>
            ) : (
              <>
                {onEdit && (
                  <button className="secondary-action" onClick={() => onEdit(expense)}>
                    <PencilSimple size={17} /> Editar
                  </button>
                )}
                {onDelete && (
                  <button className="secondary-action danger" onClick={() => onDelete(expense)}>
                    <Trash size={17} /> Borrar
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function OperationAuditList({ entries }: { entries: OperationAuditEntry[] }) {
  if (!entries.length) return <div className="empty-lines">Sin movimientos de auditoria.</div>;
  return (
    <div className="table audit-table">
      {entries.map((entry) => (
        <div className="table-row audit-row" key={entry.id}>
          <div>
            <strong>{entry.entityName}</strong>
            <span>{new Date(entry.createdAt).toLocaleString("es-AR")} · {roleLabels[entry.performedBy]} · {entry.reason}</span>
          </div>
          <span className="chip">{entry.entityType}</span>
          <span className="chip">{entry.action}</span>
        </div>
      ))}
    </div>
  );
}

function newPurchasePaymentLine() {
  return { id: crypto.randomUUID(), paymentMethod: "efectivo" as PaymentMethod, amount: 0, note: "" };
}

function PurchasePaymentLineEditor({
  lines,
  onChange,
  onAdd,
  onRemove
}: {
  lines: Array<ReturnType<typeof newPurchasePaymentLine>>;
  onChange: (id: string, update: Partial<ReturnType<typeof newPurchasePaymentLine>>) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
}) {
  return (
    <div className="purchase-payment-lines">
      {lines.map((payment, index) => (
        <div className="purchase-payment-line" key={payment.id}>
          <label>
            Medio de pago
            <select value={payment.paymentMethod} onChange={(event) => onChange(payment.id, { paymentMethod: event.target.value as PaymentMethod })}>
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
              <option value="tarjeta">Tarjeta</option>
              <option value="otro">Otro</option>
            </select>
          </label>
          <label>
            Monto
            <PurchaseAmountInput label={`Monto del pago ${index + 1}`} value={payment.amount} onChange={(amount) => onChange(payment.id, { amount })} />
          </label>
          <label>
            Referencia
            <input value={payment.note} onChange={(event) => onChange(payment.id, { note: event.target.value })} placeholder="Opcional" />
          </label>
          <button className="icon-button" title="Quitar medio de pago" aria-label={`Quitar pago ${index + 1}`} onClick={() => onRemove(payment.id)} disabled={lines.length === 1}>
            <Trash size={17} />
          </button>
        </div>
      ))}
      <button className="secondary-action purchase-payment-add" onClick={onAdd}><PlusCircle size={17} /> Agregar otro medio</button>
    </div>
  );
}

function PurchaseReceiptList({
  receipts,
  paymentStates,
  view = "lista",
  onEdit,
  onDelete,
  onRestore
}: {
  receipts: PurchaseReceipt[];
  paymentStates?: Map<string, PurchasePaymentState>;
  view?: PurchaseReceiptView;
  onEdit?: (receipt: PurchaseReceipt) => void;
  onDelete?: (receipt: PurchaseReceipt) => void;
  onRestore?: (receipt: PurchaseReceipt) => void;
}) {
  if (!receipts.length) return <div className="empty-lines">Sin compras para mostrar.</div>;
  const getPaymentState = (receipt: PurchaseReceipt) => receipt.deletedAt ? "pendiente" : paymentStates?.get(receipt.id) ?? "pendiente";
  const renderActions = (receipt: PurchaseReceipt) => (
    <div className="row-actions">
      {onRestore ? (
        <button className="secondary-action" onClick={() => onRestore(receipt)}>
          <ArrowClockwise size={17} /> Restaurar
        </button>
      ) : (
        <>
          {onEdit && <button className="secondary-action" onClick={() => onEdit(receipt)}><PencilSimple size={17} /> Editar</button>}
          {onDelete && <button className="secondary-action danger" onClick={() => onDelete(receipt)}><Trash size={17} /> Anular</button>}
        </>
      )}
    </div>
  );
  if (view === "comprobantes") {
    return (
      <div className="purchase-receipt-grid">
        {receipts.map((receipt) => {
          const paymentState = getPaymentState(receipt);
          return (
            <article className="purchase-receipt-sheet" key={receipt.id}>
              <header>
                <div><span>Compra a proveedor</span><strong>{receipt.supplier}</strong></div>
                <span className={clsx("payment-chip", paymentState)}>{paymentState === "pagada" ? "Pagada" : paymentState === "parcial" ? "Pago parcial" : "Pendiente de pago"}</span>
              </header>
              <div className="purchase-receipt-reference"><strong>{receipt.number}</strong><span>{receipt.documentNumber || "Sin numero"} · {new Date(receipt.createdAt).toLocaleDateString("es-AR")}</span></div>
              <div className="purchase-receipt-total"><span>Total comprado</span><strong>{formatPurchaseMoney(receipt.total)}</strong></div>
              <section className="purchase-receipt-lines" aria-label={`Artículos de ${receipt.number}`}>
                <span>Artículos</span>
                <ul>{receipt.lines.map((line) => <li key={line.variantId}><strong>{line.quantity}</strong><span>{line.name}</span></li>)}</ul>
              </section>
              {receipt.shippingCost > 0 && <small>Envío incluido: {formatPurchaseMoney(receipt.shippingCost)}</small>}
              {renderActions(receipt)}
            </article>
          );
        })}
      </div>
    );
  }
  return (
    <div className="purchase-receipt-list">
      {receipts.map((receipt) => (
        <article className="purchase-receipt-list-row" key={receipt.id}>
          <div className="purchase-receipt-list-heading"><span>Compra a proveedor</span><strong>{receipt.supplier}</strong><small>{receipt.number} · {receipt.documentNumber || "Sin numero"} · {new Date(receipt.createdAt).toLocaleDateString("es-AR")}</small></div>
          <ul className="purchase-receipt-list-lines">{receipt.lines.map((line) => <li key={line.variantId}><strong>{line.quantity}</strong><span>{line.name}</span></li>)}</ul>
          <div className="purchase-receipt-list-total"><span className={clsx("payment-chip", getPaymentState(receipt))}>{receipt.deletedAt ? "Anulada" : getPaymentState(receipt) === "pagada" ? "Pagada" : getPaymentState(receipt) === "parcial" ? "Pago parcial" : "Pendiente de pago"}</span><strong>{formatPurchaseMoney(receipt.total)}</strong></div>
          {renderActions(receipt)}
        </article>
      ))}
    </div>
  );
}

function getPurchasePaymentStates(receipts: PurchaseReceipt[], payments: { supplier: string; amount: number }[]) {
  const availablePayments = new Map<string, number>();
  for (const payment of payments) {
    const key = payment.supplier.trim().toLocaleLowerCase();
    availablePayments.set(key, (availablePayments.get(key) ?? 0) + payment.amount);
  }
  const states = new Map<string, PurchasePaymentState>();
  for (const receipt of [...receipts].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())) {
    const key = receipt.supplier.trim().toLocaleLowerCase();
    const available = availablePayments.get(key) ?? 0;
    const applied = Math.min(available, receipt.total);
    states.set(receipt.id, applied >= receipt.total ? "pagada" : applied > 0 ? "parcial" : "pendiente");
    availablePayments.set(key, Math.max(available - applied, 0));
  }
  return states;
}

function CartLines({ lines, onRemove, onChangeQuantity }: { lines: SaleLine[]; onRemove: (variantId: string) => void; onChangeQuantity?: (variantId: string, quantity: number) => void }) {
  if (!lines.length) {
    return <div className="empty-lines cart-empty"><ShoppingCartSimple size={28} /><strong>La venta está vacía</strong><span>Agregá productos desde el catálogo.</span></div>;
  }
  return (
    <div className="cart-lines">
      {lines.map((line) => (
        <div key={line.variantId}>
          <div>
            <strong>{line.name}</strong>
            <span>{line.quantity} x {formatMoney(line.unitPrice)} · {line.sku}</span>
          </div>
          {onChangeQuantity && (
            <div className="cart-quantity" aria-label={`Cantidad de ${line.name}`}>
              <button className="icon-button" type="button" onClick={() => onChangeQuantity(line.variantId, line.quantity - 1)} disabled={line.quantity <= 1} aria-label={`Restar ${line.name}`}><MinusCircle size={16} /></button>
              <strong>{line.quantity}</strong>
              <button className="icon-button" type="button" onClick={() => onChangeQuantity(line.variantId, line.quantity + 1)} aria-label={`Sumar ${line.name}`}><PlusCircle size={16} /></button>
            </div>
          )}
          <strong>{formatMoney(line.quantity * line.unitPrice)}</strong>
          <button className="icon-button" title="Quitar linea" onClick={() => onRemove(line.variantId)}>
            <Trash size={17} />
          </button>
        </div>
      ))}
    </div>
  );
}

function PurchaseAmountInput({ value, onChange, id, label, disabled }: {
  value: number;
  onChange: (amount: number) => void;
  id?: string;
  label?: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      id={id}
      aria-label={label}
      type="text"
      inputMode="decimal"
      disabled={disabled}
      value={draft !== null && parsePurchaseAmount(draft) === value ? draft : formatPurchaseAmount(value)}
      onChange={(event) => {
        const next = event.target.value;
        if (!/^\s*(?:\$\s*)?[\d.]*(?:,\d{0,2})?\s*$/.test(next)) return;
        const amount = parsePurchaseAmount(next);
        if (!Number.isFinite(amount) || !Number.isSafeInteger(Math.round(amount * 100))) return;
        setDraft(next);
        onChange(amount);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

function PurchaseLines({ lines, onRemove, onChangeCost, onChangeDiscount }: {
  lines: PurchaseLine[];
  onRemove: (variantId: string) => void;
  onChangeCost?: (variantId: string, amount: number) => void;
  onChangeDiscount?: (variantId: string, amount: number) => void;
}) {
  if (!lines.length) return <div className="empty-lines">Sin productos de compra cargados.</div>;
  return (
    <div className={clsx("cart-lines", onChangeCost && "editable-purchase-lines")}>
      {lines.map((line) => {
        const isNetCost = line.unitCostIncludesVat === false && line.unitNetCost !== undefined;
        const costLabel = line.vatRate ? (isNetCost ? "Costo unitario sin IVA" : "Costo unitario con IVA") : "Costo unitario";
        return (
          <div key={line.variantId}>
            <div className="purchase-line-product">
              <strong>{line.name}</strong>
              <span>{line.quantity} {onChangeCost ? "u." : `x ${formatPurchaseMoney(line.unitCost)}`} · {line.sku}{line.vatSubtotal ? ` · IVA ${formatPurchaseMoney(line.vatSubtotal)}` : ""}</span>
            </div>
            {onChangeCost && onChangeDiscount && (
              <div className="purchase-line-amounts">
                <label>
                  {costLabel} ($)
                  <PurchaseAmountInput label={`${costLabel} de ${line.name}`} value={isNetCost ? line.unitNetCost! : line.unitCost} onChange={(amount) => onChangeCost(line.variantId, amount)} />
                </label>
                <label>
                  Descuento de la línea ($)
                  <PurchaseAmountInput label={`Descuento de ${line.name}`} value={line.discountAmount ?? 0} onChange={(amount) => onChangeDiscount(line.variantId, amount)} />
                </label>
              </div>
            )}
            <strong className="purchase-line-subtotal">{formatPurchaseMoney(line.subtotal)}</strong>
            <button className="icon-button" type="button" aria-label={`Quitar ${line.name}`} onClick={() => onRemove(line.variantId)}>
              <Trash size={17} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <article className="metric">
      <span>{icon}</span>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
      </div>
    </article>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Decision({ title, text, tone }: { title: string; text: string; tone: "urgent" | "calm" | "growth" }) {
  return (
    <article className={clsx("decision", tone)}>
      <CheckCircle size={20} weight="duotone" />
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
    </article>
  );
}

function DataList({ items }: { items: { title: string; meta: string; value: string }[] }) {
  return (
    <div className="data-list">
      {items.map((item, index) => (
        <div key={`${item.title}-${index}`}>
          <div>
            <strong>{item.title}</strong>
            <span>{item.meta}</span>
          </div>
          <strong>{item.value}</strong>
        </div>
      ))}
    </div>
  );
}

function Status({ status }: { status: Product["syncStatus"] }) {
  return (
    <span className={clsx("status", status)}>
      <ClockCounterClockwise size={14} />
      {status.replace("_", " ")}
    </span>
  );
}

function findProductVariant(products: Product[], variantId: string) {
  return useMemo(() => {
    for (const product of products) {
      const variant = product.variants.find((item) => item.id === variantId);
      if (variant) return { product, variant };
    }
    return null;
  }, [products, variantId]);
}

function findVariantName(products: Product[], variantId: string) {
  for (const product of products) {
    const variant = product.variants.find((item) => item.id === variantId);
    if (variant) return `${product.name} - ${variant.name}`;
  }
  return "Variante no encontrada";
}

function productVariantSearchText(product: Product, variant: Product["variants"][number]) {
  return [product.name, product.category, product.supplier, product.description, variant.name, variant.sku, variant.barcode].join(" ").toLowerCase();
}

function variantOptions(products: Product[]) {
  return products.flatMap((product) =>
    product.variants.map((variant) => (
      <option key={variant.id} value={variant.id}>
        {product.name} - {variant.name} ({variant.stock})
      </option>
    ))
  );
}

function publicVariantPrice(variant: Product["variants"][number]) {
  return variant.webPrice ?? variant.price;
}

function buildUiSaleLine(product: Product, variant: Product["variants"][number], quantity: number, unitPrice = variant.price): SaleLine {
  return {
    productId: product.id,
    variantId: variant.id,
    name: `${product.name} - ${variant.name}`,
    sku: variant.sku,
    quantity,
    unitPrice,
    unitCost: variant.cost
  };
}

function calculatePurchaseVat(inputCost: number, quantity: number, vatRate: number, inputMode: PurchaseVatInputMode) {
  const rate = Math.max(vatRate, 0) / 100;
  const unitNet = rate > 0 && inputMode === "con_iva" ? inputCost / (1 + rate) : inputCost;
  const unitVat = unitNet * rate;
  const unitGross = unitNet + unitVat;
  const netTotal = roundPurchaseMoney(unitNet * quantity);
  const grossTotal = roundPurchaseMoney(unitGross * quantity);
  return {
    unitNet: roundPurchaseMoney(unitNet),
    unitVat: roundPurchaseMoney(unitVat),
    unitGross: roundPurchaseMoney(unitGross),
    netTotal,
    vatTotal: roundPurchaseMoney(grossTotal - netTotal),
    grossTotal
  };
}

function buildPurchaseLine(product: Product, variant: Product["variants"][number], quantity: number, unitCost: number, vatRate = 0, inputMode: PurchaseVatInputMode = "con_iva"): PurchaseLine {
  const vat = calculatePurchaseVat(unitCost, quantity, vatRate, inputMode);
  return {
    productId: product.id,
    variantId: variant.id,
    name: `${product.name} - ${variant.name}`,
    sku: variant.sku,
    quantity,
    unitCost: vat.unitGross,
    unitNetCost: vat.unitNet,
    unitVat: vat.unitVat,
    vatRate,
    unitCostIncludesVat: inputMode === "con_iva",
    subtotal: vat.grossTotal,
    netSubtotal: vat.netTotal,
    vatSubtotal: vat.vatTotal
  };
}

function inferPurchaseDraftFromAi(products: Product[], source: string, fileName: string): PurchaseLine[] {
  const normalized = `${source} ${fileName}`.toLowerCase();
  const matches = products.flatMap((product) =>
    product.variants
      .filter((variant) => {
        const tokens = [product.name, product.category, product.supplier, variant.name, variant.sku, variant.barcode].join(" ").toLowerCase();
        return normalized ? tokens.split(/\s+/).some((token) => token.length > 3 && normalized.includes(token)) : false;
      })
      .map((variant) => {
        const quantityMatch = normalized.match(new RegExp(`${variant.sku.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\D+(\\d+)`));
        const quantity = quantityMatch ? Number(quantityMatch[1]) : 1;
        return buildPurchaseLine(product, variant, Math.max(quantity, 1), variant.cost);
      })
  );

  if (matches.length) return matches.slice(0, 8);
  return products.slice(0, 3).map((product) => buildPurchaseLine(product, product.variants[0], 1, product.variants[0].cost));
}

function resolveCustomerName(customers: Customer[], choice: string, newCustomerName: string) {
  if (choice === "consumidor_final") return "Consumidor final";
  if (choice === "nuevo") return newCustomerName.trim();
  return customers.find((customer) => customer.id === choice)?.name ?? "";
}

function resolveSupplierName(suppliers: Supplier[], choice: string, newSupplierName: string) {
  if (choice === "nuevo") return newSupplierName.trim();
  return suppliers.find((supplier) => supplier.id === choice)?.name ?? "";
}

function parseImportRows(text: string): ImportProductRow[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, category, supplier, sku, price, cost, stock] = line.split(";").map((value) => value.trim());
      return {
        name,
        category,
        supplier,
        sku,
        price: Number(price),
        cost: Number(cost),
        stock: Number(stock)
      };
    });
}

function mergeLine(lines: SaleLine[], next: SaleLine) {
  const found = lines.find((line) => line.variantId === next.variantId);
  if (!found) return [...lines, next];
  return lines.map((line) => (line.variantId === next.variantId ? { ...line, quantity: line.quantity + next.quantity } : line));
}

function changePurchaseLineCost(line: PurchaseLine, cost: number, quantity = line.quantity) {
  const vat = calculatePurchaseVat(cost, quantity, line.vatRate ?? 0, line.unitCostIncludesVat === false ? "sin_iva" : "con_iva");
  const updated = { ...line, quantity, unitCost: vat.unitGross, unitNetCost: vat.unitNet, unitVat: vat.unitVat,
    subtotal: vat.grossTotal, netSubtotal: vat.netTotal, vatSubtotal: vat.vatTotal, discountAmount: undefined };
  return line.discountAmount ? changePurchaseLineDiscount(updated, line.discountAmount) : updated;
}

function mergePurchaseLine(lines: PurchaseLine[], next: PurchaseLine) {
  const found = lines.find((line) => line.variantId === next.variantId);
  if (!found) return [...lines, next];
  const cost = next.unitCostIncludesVat === false ? next.unitNetCost ?? next.unitCost : next.unitCost;
  return lines.map((line) => line.variantId === next.variantId
    ? changePurchaseLineCost({ ...next, discountAmount: line.discountAmount }, cost, line.quantity + next.quantity)
    : line);
}

function saleLineTotal(lines: SaleLine[]) {
  return lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

function setMetaDescription(content: string) {
  let meta = document.querySelector('meta[name="description"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "description");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", content.slice(0, 160));
}
