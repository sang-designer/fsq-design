"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Lock,
  LockOpen,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { Masthead } from "../_components/masthead";
import { DateField } from "../_components/form-fields";
import { Checkbox } from "@/components/ui/checkbox";

/* ---------- Reference data (mock) ---------- */

type Region = { name: string; share: number };
type Market = { regionLabel: string; adults: number; regions: Region[]; dmas: Region[] };

const MARKETS: Record<string, Market> = {
  Canada: {
    regionLabel: "Provinces/Territories",
    adults: 31_000_000,
    regions: [
      { name: "Ontario", share: 0.39 }, { name: "Quebec", share: 0.22 }, { name: "British Columbia", share: 0.14 },
      { name: "Alberta", share: 0.12 }, { name: "Manitoba", share: 0.04 }, { name: "Saskatchewan", share: 0.03 },
      { name: "Nova Scotia", share: 0.03 }, { name: "New Brunswick", share: 0.02 },
    ],
    dmas: [
      { name: "Toronto", share: 0.2 }, { name: "Montreal", share: 0.12 }, { name: "Vancouver", share: 0.08 },
      { name: "Calgary", share: 0.05 }, { name: "Edmonton", share: 0.05 }, { name: "Ottawa", share: 0.04 },
    ],
  },
  "United States": {
    regionLabel: "States",
    adults: 262_000_000,
    regions: [
      { name: "California", share: 0.12 }, { name: "Texas", share: 0.09 }, { name: "Florida", share: 0.065 },
      { name: "New York", share: 0.06 }, { name: "Pennsylvania", share: 0.04 }, { name: "Illinois", share: 0.04 },
      { name: "Ohio", share: 0.035 }, { name: "Georgia", share: 0.033 },
    ],
    dmas: [
      { name: "New York", share: 0.062 }, { name: "Los Angeles", share: 0.048 }, { name: "Chicago", share: 0.029 },
      { name: "Philadelphia", share: 0.025 }, { name: "Dallas-Ft. Worth", share: 0.024 }, { name: "Houston", share: 0.021 },
      { name: "Atlanta", share: 0.021 },
    ],
  },
};

/** Share of the population that visits the place in a month, from the Foursquare panel (mock). */
const BUSINESSES: Record<string, number> = {
  "McDonald's": 0.22, "Tim Hortons": 0.25, Starbucks: 0.12, "Circle K": 0.08, Costco: 0.1, "Chick-fil-A": 0.09,
  "Canadian Tire": 0.11, "Shoppers Drug Mart": 0.14, "Arby's": 0.04, "Peet's Coffee": 0.015,
};
const CATEGORIES: Record<string, number> = {
  "Quick service restaurants": 0.62, "Coffee shops": 0.38, Grocery: 0.8, "Gas stations": 0.55, Pharmacies: 0.4,
  "Big-box retail": 0.5,
};

const MEDIA = [
  { id: "display", label: "Display", freq: 3 },
  { id: "olv", label: "Online video", freq: 3 },
  { id: "ctv", label: "CTV", freq: 2 },
  { id: "audio", label: "Audio", freq: 4 },
  { id: "dooh", label: "DOOH", freq: 6 },
  { id: "social", label: "Social", freq: 4 },
] as const;
type MediaId = (typeof MEDIA)[number]["id"];

const PARTNERS = ["Viant", "The Trade Desk", "StackAdapt", "Nexxen", "Adtheorent", "Simpli.fi", "Basis Technologies"];

const DEFAULT_WINDOW = 14;
const PANEL_MATCH = 0.004;
const HIGH_VISITS = 2000;
const MODERATE_VISITS = 800;
const MAX_IMPRESSIONS = 10e9;
const MAX_FLIGHT_DAYS = 365;

/* ---------- Helpers ---------- */

/** Accepts "10m", "500k", "1.2M" or "2,500,000". Returns NaN for anything else. */
function parseCountStrict(raw: string): number {
  const m = raw.trim().match(/^(\d[\d,]*(?:\.\d+)?|\.\d+)\s*([kmb])?$/i);
  if (!m) return NaN;
  const n = parseFloat(m[1].replace(/,/g, ""));
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] ?? "").toLowerCase() as "k" | "m" | "b"] ?? 1;
  return Math.round(n * mult);
}
const parseCount = (raw: string) => parseCountStrict(raw) || 0;

function impressionsError(raw: string): string | undefined {
  if (!raw.trim()) return undefined;
  const n = parseCountStrict(raw);
  if (isNaN(n)) return "Use a number like 5m or 500k";
  if (n === 0) return "Must be more than 0";
  if (n > MAX_IMPRESSIONS) return "Over 10B. Check the units.";
  return undefined;
}
function frequencyError(raw: string): string | undefined {
  if (!raw.trim()) return "Required";
  const n = Number(raw);
  if (isNaN(n)) return "Numbers only";
  if (n < 1) return "At least 1";
  if (n > 50) return "50 max";
  return undefined;
}
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
function compact(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, "")}K`;
  return fmt(n);
}
function addDays(iso: string, days: number) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function daysBetween(a: string, b: string) {
  return Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000) + 1;
}
const prettyDate = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const next = a + (target - a) * (1 - Math.pow(1 - p, 3));
      setV(next);
      from.current = next;
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

/* ---------- State ---------- */

type Level = "national" | "regions" | "dmas";
type MediaLine = { impressions: string; frequency: string };
type PartnerLine = { id: string; partner: string; media: MediaId; impressions: string; frequency: string };

type Form = {
  country: string;
  method: "standard" | "custom";
  target: "business" | "category";
  place: string;
  start: string;
  end: string;
  level: Level;
  areas: string[];
  shareOverride: string;
  confidence: 90 | 95;
  window: number;
  byPartner: boolean;
  media: Partial<Record<MediaId, MediaLine>>;
  partners: PartnerLine[];
};

const EMPTY: Form = {
  country: "Canada",
  method: "standard",
  target: "business",
  place: "",
  start: "",
  end: "",
  level: "national",
  areas: [],
  shareOverride: "",
  confidence: 90,
  window: DEFAULT_WINDOW,
  byPartner: false,
  media: {},
  partners: [],
};

type FieldKey = "place" | "share" | "flight" | "areas" | "media";
type Issue = { key: FieldKey; label: string };
type LineErr = { imp?: string; freq?: string; dup?: string };

function estimate(f: Form) {
  const lookup = f.target === "business" ? BUSINESSES : CATEGORIES;
  const autoShare = lookup[f.place];
  const errors: Issue[] = [];
  const warnings: Issue[] = [];

  // Visitor share: custom overrides must be a real percentage.
  let shareErr: string | undefined;
  let share = autoShare;
  if (f.method === "custom" && f.shareOverride) {
    const n = Number(f.shareOverride);
    if (isNaN(n) || n <= 0 || n > 100) shareErr = "Enter a share between 0.1% and 100%";
    else share = n / 100;
  }
  if (shareErr) errors.push({ key: "share", label: "Visitor share is out of range" });

  // Media lines: only valid lines count toward the estimate.
  const mediaErr: Partial<Record<MediaId, LineErr>> = {};
  const partnerErr: Record<string, LineErr> = {};
  const lines: { imp: number; freq: number }[] = [];
  const check = (imp: string, freq: string): LineErr => {
    const e: LineErr = { imp: impressionsError(imp), freq: frequencyError(freq) };
    if (!e.imp && !e.freq && imp.trim()) lines.push({ imp: parseCount(imp), freq: Number(freq) });
    return e;
  };
  if (f.byPartner) {
    const seen = new Set<string>();
    for (const p of f.partners) {
      const e = check(p.impressions, p.frequency);
      const k = `${p.partner}|${p.media}`;
      if (seen.has(k)) e.dup = "Same partner and media as another row";
      seen.add(k);
      if (e.imp || e.freq || e.dup) partnerErr[p.id] = e;
    }
  } else {
    for (const [id, m] of Object.entries(f.media) as [MediaId, MediaLine][]) {
      const e = check(m.impressions, m.frequency);
      if (e.imp || e.freq) mediaErr[id] = e;
    }
  }
  const badLines = [...Object.values(mediaErr), ...Object.values(partnerErr)].filter((e) => e!.imp || e!.freq).length;
  if (badLines) errors.push({ key: "media", label: `Fix ${badLines} media ${badLines > 1 ? "entries" : "entry"}` });
  if (Object.values(partnerErr).some((e) => e.dup)) warnings.push({ key: "media", label: "Two partner rows are identical, so impressions may be double counted" });

  const impressions = lines.reduce((s, l) => s + l.imp, 0);
  const rawReach = lines.reduce((s, l) => s + l.imp / Math.max(1, l.freq), 0);

  // Flight
  const days = f.start && f.end ? daysBetween(f.start, f.end) : 0;
  let flightErr: string | undefined;
  if (f.end && f.end < todayISO()) flightErr = "This flight has already ended. Choose upcoming dates.";
  else if (days > MAX_FLIGHT_DAYS) flightErr = "Flights can run for up to 1 year.";
  if (flightErr) errors.push({ key: "flight", label: days > MAX_FLIGHT_DAYS ? "Flight is longer than 1 year" : "Flight has already ended" });
  if (!flightErr && days > 0 && days < 28) warnings.push({ key: "flight", label: "Flight is under 4 weeks, so visits may be thin" });
  const timeFactor = Math.min(2, (days + f.window) / 30);

  // Geography
  const market = MARKETS[f.country];
  const pool = f.level === "regions" ? market.regions : market.dmas;
  const coverage = f.level === "national" ? 1 : pool.filter((r) => f.areas.includes(r.name)).reduce((s, r) => s + r.share, 0);
  const geoFactor = 0.75 + 0.25 * Math.min(1, coverage * 2);
  const people = market.adults * coverage;
  const reach = Math.min(rawReach, people || rawReach);
  if (people > 0 && rawReach > people) warnings.push({ key: "media", label: `Reach is higher than the ${compact(people)} adults in your area, so it's capped. Check frequency.` });

  if (share && share < 0.02 && !shareErr) warnings.push({ key: "share", label: `Small visitor base (${(share * 100).toFixed(1)}%), so expect a wider margin of error` });

  const missing: Issue[] = [];
  if (!share && !shareErr) missing.push({ key: "place", label: f.target === "business" ? "Choose a business" : "Choose a category" });
  if (!f.start || !f.end || days < 1) missing.push({ key: "flight", label: "Set flight dates" });
  if (f.level !== "national" && f.areas.length === 0) missing.push({ key: "areas", label: `Pick at least one ${f.level === "dmas" ? "DMA" : "area"}` });
  if (impressions === 0 && !badLines) missing.push({ key: "media", label: "Add planned impressions" });

  const scale = f.confidence === 95 ? 1.5 : 1;
  const high = HIGH_VISITS * scale;
  const moderate = MODERATE_VISITS * scale;
  const visits = reach * (share || 0) * timeFactor * PANEL_MATCH * geoFactor;
  const score = visits <= 0 ? 0 : Math.max(2, Math.min(100, (Math.log10(visits / 100) / Math.log10((high * 2.5) / 100)) * 100));
  const tier: "low" | "moderate" | "high" = visits >= high ? "high" : visits >= moderate ? "moderate" : "low";
  const mdl = visits > 0 ? Math.min(40, 2.8 * Math.sqrt(HIGH_VISITS / visits) * (f.confidence === 95 ? 1.2 : 1) * 4) : 0;
  const blocked = missing.length + errors.length > 0;

  return {
    autoShare, share, impressions, reach, days, timeFactor, visits, score, tier, high, moderate, mdl, coverage,
    missing, errors, warnings, blocked, shareErr, flightErr, mediaErr, partnerErr,
  };
}
type Estimate = ReturnType<typeof estimate>;

/* ---------- Environment (offline + demo switches) ---------- */

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); };
};
const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
/** ?simulate=error | slow | offline previews the service states without a backend. */
const useSimulate = () =>
  useSyncExternalStore(() => () => {}, () => new URLSearchParams(window.location.search).get("simulate"), () => null);

type Toast = { msg: string; action?: { label: string; run: () => void } };

/* ---------- Page ---------- */

export default function CalculatorPage() {
  const [f, setF] = useState<Form>(EMPTY);
  const [bannerOpen, setBannerOpen] = useState(true);
  const [flash, setFlash] = useState<FieldKey | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef(0);
  const est = useMemo(() => estimate(f), [f]);
  const ready = !est.blocked;

  const simulate = useSimulate();
  const [simOfflineDone, setSimOfflineDone] = useState(false);
  const online = useOnline() && !(simulate === "offline" && !simOfflineDone);

  // The result shows the last settled inputs. Each change gets a short "calculating" beat,
  // standing in for the request to the MARS service.
  const sig = JSON.stringify(f);
  const [settledSig, setSettledSig] = useState(sig);
  const [failedSig, setFailedSig] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const failedOnce = useRef(false);
  useEffect(() => {
    if (!ready || !online) return;
    const t = window.setTimeout(() => {
      if (simulate === "error" && !failedOnce.current) {
        failedOnce.current = true;
        setFailedSig(sig);
      } else {
        setFailedSig(null);
        setSettledSig(sig);
      }
    }, simulate === "slow" ? 2600 : 450);
    return () => window.clearTimeout(t);
  }, [sig, ready, online, simulate, nonce]);
  const shownForm = useMemo(() => JSON.parse(settledSig) as Form, [settledSig]);
  const shown = useMemo(() => estimate(shownForm), [shownForm]);
  const failed = ready && failedSig === sig;
  const calculating = ready && online && !failed && settledSig !== sig;
  const mode: PanelMode = !ready ? "blocked" : !online ? "offline" : failed ? "error" : shown.blocked ? "loading" : "result";

  // Tell people when the connection comes back.
  useEffect(() => {
    const on = () => {
      window.clearTimeout(toastTimer.current);
      setToast({ msg: "Back online. Estimate updated." });
      toastTimer.current = window.setTimeout(() => setToast(null), 2200);
    };
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, []);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));

  function focusField(key: FieldKey) {
    const el = document.getElementById(`field-${key}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(key);
    window.setTimeout(() => setFlash(null), 1600);
    // Prefer the field that's actually wrong, then the first editable input, then any control.
    const input =
      el?.querySelector<HTMLElement>("[aria-invalid=true]") ??
      el?.querySelector<HTMLElement>("input:not(:disabled)") ??
      el?.querySelector<HTMLElement>("button:not(:disabled)");
    window.setTimeout(() => input?.focus({ preventScroll: true }), 350);
  }

  function showToast(t: Toast) {
    window.clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = window.setTimeout(() => setToast(null), t.action ? 5000 : 2200);
  }
  /** Apply a destructive change with an Undo in the toast. */
  function withUndo(msg: string, next: (p: Form) => Form) {
    const before = f;
    setF(next(f));
    showToast({ msg, action: { label: "Undo", run: () => { setF(before); setToast(null); } } });
  }

  function scaleImpressions(factor: number) {
    const bump = (s: string) => compact(Math.ceil((parseCount(s) * factor) / 1e4) * 1e4);
    setF((p) =>
      p.byPartner
        ? { ...p, partners: p.partners.map((r) => ({ ...r, impressions: impressionsError(r.impressions) ? r.impressions : bump(r.impressions) })) }
        : { ...p, media: Object.fromEntries(Object.entries(p.media).map(([k, m]) => [k, { ...m!, impressions: impressionsError(m!.impressions) ? m!.impressions : bump(m!.impressions) }])) },
    );
    focusField("media");
  }

  function retry() {
    setFailedSig(null);
    setNonce((n) => n + 1);
  }
  function reconnect() {
    if (simulate === "offline") { setSimOfflineDone(true); showToast({ msg: "Back online. Estimate updated." }); }
    else if (navigator.onLine) setNonce((n) => n + 1);
    else showToast({ msg: "Still offline. Check your connection." });
  }

  const pristine = sig === JSON.stringify(EMPTY);
  const issues = [...est.missing, ...est.errors];
  const sectionDone = {
    market: true,
    campaign: !issues.some((m) => m.key !== "media"),
    media: !issues.some((m) => m.key === "media"),
  };

  return (
    <div className="min-h-screen bg-[#fafafa] font-sans">
      <Masthead />

      <main className="mx-auto max-w-[1180px] px-12 py-8 max-lg:pb-28 max-md:px-4">
        <nav className="flex items-center gap-2 text-sm text-muted-foreground">
          <Link href="/attribution" className="hover:text-foreground">Home</Link>
          <ChevronRight className="size-3.5" />
          <span className="font-medium text-[#171417]">Feasibility Calculator</span>
        </nav>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-semibold leading-9 tracking-[-0.5px] text-[#171417]">Feasibility Calculator</h1>
            <p className="mt-2 max-w-[640px] text-sm leading-6 text-[#555]">
              Check whether a campaign will drive enough store visits to measure lift before you set it up. The estimate updates as you type.
            </p>
          </div>
          <button
            type="button"
            disabled={pristine}
            onClick={() => withUndo("Inputs cleared", () => EMPTY)}
            className="btn-press flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-[#555] hover:bg-white hover:text-[#171417] disabled:pointer-events-none disabled:opacity-40"
          >
            <RotateCcw className="size-3.5" />
            Start over
          </button>
        </div>

        {bannerOpen && (
          <div className="animate-slide-in-up mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-[#e4e6ff] bg-[#f5f6ff] px-4 py-2.5 text-sm text-[#2a2d52]">
            <span className="rounded-full bg-[#e0e2ff] px-2 py-0.5 text-[10px] font-semibold tracking-wider text-[#212be9]">BETA</span>
            <span className="min-w-0 flex-1 basis-[280px]">
              Runs on the new MARS model, which is still being validated. Covers store visits only.{" "}
              <button type="button" className="font-medium text-[#212be9] hover:underline">Learn more</button>
            </span>
            <button type="button" className="font-medium text-[#212be9] hover:underline">Use the old calculator</button>
            <button type="button" aria-label="Dismiss" onClick={() => setBannerOpen(false)} className="rounded p-1 text-[#6b6f99] hover:bg-[#e8e9ff]">
              <X className="size-3.5" />
            </button>
          </div>
        )}

        <div className="mt-6 grid grid-cols-[minmax(0,1fr)_380px] items-start gap-8 max-lg:grid-cols-1">
          {/* ---------- Inputs ---------- */}
          <div className="min-w-0 space-y-5">
            <Section step={1} title="Market and method" done={sectionDone.market}>
              <div className="grid grid-cols-2 gap-5 max-sm:grid-cols-1">
                <Field label="Country" hint="Where the visits happen">
                  <Segmented
                    value={f.country}
                    options={Object.keys(MARKETS).map((c) => ({ value: c, label: c }))}
                    onChange={(v) =>
                      f.areas.length
                        ? withUndo(`Cleared ${f.areas.length} ${f.areas.length > 1 ? "areas" : "area"} from ${f.country}`, (p) => ({ ...p, country: v, areas: [] }))
                        : set("country", v)
                    }
                  />
                </Field>
                <Field label="Confidence level" hint={f.method === "standard" ? "Standard uses 90%" : "Higher confidence needs more visits"}>
                  <Segmented
                    value={String(f.confidence)}
                    disabled={f.method === "standard"}
                    options={[{ value: "90", label: "90%" }, { value: "95", label: "95%" }]}
                    onChange={(v) => set("confidence", Number(v) as 90 | 95)}
                  />
                </Field>
              </div>
              <Field label="Calculation type">
                <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1" role="radiogroup">
                  <ChoiceTile
                    selected={f.method === "standard"}
                    title="Standard"
                    body="Uses Foursquare panel data for visitor share and a 90% confidence level."
                    onSelect={() => setF((p) => ({ ...p, method: "standard", confidence: 90, shareOverride: "" }))}
                  />
                  <ChoiceTile
                    selected={f.method === "custom"}
                    title="Custom"
                    body="Override visitor share with your own data and choose the confidence level."
                    onSelect={() => set("method", "custom")}
                  />
                </div>
              </Field>
            </Section>

            <Section step={2} title="Campaign" done={sectionDone.campaign}>
              <Field label="Measure visits to">
                <Segmented
                  value={f.target}
                  options={[{ value: "business", label: "A business" }, { value: "category", label: "A category" }]}
                  onChange={(v) => setF((p) => ({ ...p, target: v as Form["target"], place: "", shareOverride: "" }))}
                />
              </Field>

              <div id="field-place" className={flashCls(flash === "place")}>
                <PlacePicker
                  label={f.target === "business" ? "Business" : "Category"}
                  options={Object.keys(f.target === "business" ? BUSINESSES : CATEGORIES)}
                  value={f.place}
                  onChange={(v) => set("place", v)}
                  altLabel={f.target === "business" ? "categories" : "businesses"}
                  onSwitch={(q) => {
                    const target = f.target === "business" ? "category" : "business";
                    const pool = Object.keys(target === "business" ? BUSINESSES : CATEGORIES);
                    const hit = pool.find((o) => o.toLowerCase().includes(q.toLowerCase())) ?? "";
                    setF((p) => ({ ...p, target, place: hit, shareOverride: "" }));
                    if (!hit) window.setTimeout(() => document.querySelector<HTMLInputElement>("#field-place input")?.focus(), 50);
                  }}
                />
              </div>

              <div id="field-share" className={`grid grid-cols-2 gap-5 max-sm:grid-cols-1 ${flashCls(flash === "place" || flash === "share")}`}>
                <Field
                  label={`${f.target === "business" ? "Business" : "Category"} visitor share`}
                  error={est.shareErr}
                  warning={est.warnings.find((w) => w.key === "share")?.label}
                  hint={
                    f.method === "standard"
                      ? est.autoShare ? "Filled in from Foursquare panel data" : "Fills in when you choose a business"
                      : "Monthly share of people who visit"
                  }
                >
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={f.method === "standard"}
                      value={f.method === "custom" && f.shareOverride ? f.shareOverride : est.autoShare ? (est.autoShare * 100).toFixed(1) : ""}
                      onChange={(e) => set("shareOverride", e.target.value.replace(/[^\d.]/g, ""))}
                      placeholder="—"
                      aria-invalid={!!est.shareErr}
                      className={`w-full rounded-md border py-2 pl-3 pr-14 text-sm tabular-nums text-[#020617] outline-none disabled:text-[#555] ${est.shareErr ? errInput : okInput}`}
                    />
                    <span className="pointer-events-none absolute right-8 text-sm text-[#8d8d8d]">%</span>
                    {f.method === "standard" ? (
                      <Lock className="pointer-events-none absolute right-3 size-3.5 text-[#b0b0b0]" />
                    ) : (
                      <LockOpen className="pointer-events-none absolute right-3 size-3.5 text-[#212be9]" />
                    )}
                  </div>
                </Field>
              </div>

              <div id="field-flight" className={`space-y-3 ${flashCls(flash === "flight")}`}>
                <div className="grid grid-cols-2 gap-5 max-sm:grid-cols-1">
                  <DateField label="Flight start" required value={f.start} onChange={(v) => setF((p) => ({ ...p, start: v, end: p.end && p.end < v ? "" : p.end }))} />
                  <DateField label="Flight end" required value={f.end} min={f.start || undefined} onChange={(v) => set("end", v)} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[#8d8d8d]">Quick length</span>
                  {[4, 8, 12].map((w) => {
                    const active = f.start && f.end && est.days === w * 7;
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => {
                          const start = f.start || addDays(new Date().toISOString().slice(0, 10), 7);
                          setF((p) => ({ ...p, start, end: addDays(start, w * 7 - 1) }));
                        }}
                        className={`btn-press rounded-full border px-2.5 py-1 transition-colors ${active ? "border-[#212be9] bg-[#ebf1ff] text-[#212be9]" : "border-border bg-white text-[#555] hover:border-[#c9ccf8]"}`}
                      >
                        {w} weeks
                      </button>
                    );
                  })}
                  {est.days > 0 && (
                    <span key={est.days} className="animate-slide-in-up ml-auto tabular-nums text-[#555]">
                      {est.days} days{est.days >= 7 ? ` · ${(est.days / 7).toFixed(est.days % 7 ? 1 : 0)} weeks` : ""}
                    </span>
                  )}
                </div>
                {est.flightErr ? (
                  <FieldMsg tone="error">{est.flightErr}</FieldMsg>
                ) : est.days > 0 && est.days < 28 ? (
                  <FieldMsg tone="warning">Flights shorter than 4 weeks rarely collect enough visits to read lift.</FieldMsg>
                ) : null}
              </div>

              <div id="field-areas" className={flashCls(flash === "areas")}>
                <Field label="Where are you measuring visits?">
                  <Segmented
                    value={f.level}
                    options={[
                      { value: "national", label: "National" },
                      { value: "regions", label: MARKETS[f.country].regionLabel },
                      { value: "dmas", label: "DMAs" },
                    ]}
                    onChange={(v) => setF((p) => ({ ...p, level: v as Level, areas: [] }))}
                  />
                </Field>
                {f.level !== "national" && (
                  <div className="animate-slide-in-up mt-3 flex flex-wrap gap-2">
                    {(f.level === "regions" ? MARKETS[f.country].regions : MARKETS[f.country].dmas).map((r) => {
                      const on = f.areas.includes(r.name);
                      return (
                        <button
                          key={r.name}
                          type="button"
                          aria-pressed={on}
                          onClick={() => set("areas", on ? f.areas.filter((a) => a !== r.name) : [...f.areas, r.name])}
                          className={`btn-press flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition-colors ${on ? "border-[#212be9] bg-[#ebf1ff] text-[#212be9]" : "border-border bg-white text-[#333] hover:border-[#c9ccf8]"}`}
                        >
                          {on && <Check className="size-3" />}
                          {r.name}
                        </button>
                      );
                    })}
                    {f.areas.length > 0 && (
                      <span className="self-center text-xs tabular-nums text-[#8d8d8d]">
                        {Math.round(est.coverage * 100)}% of population
                      </span>
                    )}
                  </div>
                )}
              </div>
            </Section>

            <Section step={3} title="Media" done={sectionDone.media}>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <Field label="Conversion window" hint={f.window === DEFAULT_WINDOW ? "Default is 14 days" : undefined}>
                  <div className="flex items-center gap-2">
                    <Stepper value={f.window} min={1} max={60} onChange={(v) => set("window", v)} suffix="days" />
                    {f.window !== DEFAULT_WINDOW && (
                      <button type="button" onClick={() => set("window", DEFAULT_WINDOW)} className="animate-slide-in-up text-xs text-[#212be9] hover:underline">
                        Reset to 14
                      </button>
                    )}
                  </div>
                </Field>
                <label className="flex cursor-pointer items-center gap-2 pb-2 text-sm text-[#333]">
                  <Checkbox
                    checked={f.byPartner}
                    onCheckedChange={(c) =>
                      setF((p) => ({
                        ...p,
                        byPartner: !!c,
                        partners:
                          c && p.partners.length === 0
                            ? [{ id: "p1", partner: PARTNERS[0], media: (Object.keys(p.media)[0] as MediaId) ?? "display", impressions: "", frequency: "3" }]
                            : p.partners,
                      }))
                    }
                  />
                  Enter impressions by partner
                </label>
              </div>

              <div id="field-media" className={flashCls(flash === "media")}>
                {!f.byPartner ? (
                  <Field label="What media are you measuring?" hint='Select one or more. Type amounts like "10m" or "500k".'>
                    <div className="grid grid-cols-3 items-start gap-3 max-sm:grid-cols-2">
                      {MEDIA.map((m) => {
                        const line = f.media[m.id];
                        const on = !!line;
                        const err = est.mediaErr[m.id];
                        return (
                          <div
                            key={m.id}
                            className={`rounded-lg border transition-all duration-200 ${err ? "border-[#dc2626] bg-white shadow-[0_0_0_3px_rgba(220,38,38,0.08)]" : on ? "border-[#212be9] bg-white shadow-[0_0_0_3px_rgba(33,43,233,0.08)]" : "border-border bg-white hover:border-[#c9ccf8]"}`}
                          >
                            <button
                              type="button"
                              aria-pressed={on}
                              onClick={() => {
                                const next = { ...f.media };
                                if (on) delete next[m.id];
                                else next[m.id] = { impressions: "", frequency: String(m.freq) };
                                set("media", next);
                              }}
                              className="btn-press flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-medium text-[#171417]"
                            >
                              {m.label}
                              <span className={`flex size-4 items-center justify-center rounded-full border transition-colors ${on ? "border-[#212be9] bg-[#212be9] text-white" : "border-[#d0d0d0]"}`}>
                                {on && <Check className="size-2.5" strokeWidth={3} />}
                              </span>
                            </button>
                            {on && (
                              <div className="animate-slide-in-up grid grid-cols-[1fr_64px] gap-2 border-t border-border px-3 pb-3 pt-2.5">
                                <MiniInput
                                  label="Impressions"
                                  value={line.impressions}
                                  placeholder="e.g. 5m"
                                  autoFocus
                                  invalid={!!err?.imp}
                                  onChange={(v) => set("media", { ...f.media, [m.id]: { ...line, impressions: v } })}
                                  onBlur={() => line.impressions && !impressionsError(line.impressions) && set("media", { ...f.media, [m.id]: { ...line, impressions: compact(parseCount(line.impressions)) } })}
                                />
                                <MiniInput
                                  label="Freq."
                                  value={line.frequency}
                                  invalid={!!err?.freq}
                                  onChange={(v) => set("media", { ...f.media, [m.id]: { ...line, frequency: v.replace(/[^\d.]/g, "") } })}
                                />
                                {err && (
                                  <p className="animate-slide-in-up col-span-2 flex items-start gap-1 text-[11px] leading-4 text-[#dc2626]">
                                    <AlertCircle className="mt-px size-3 shrink-0" />
                                    {err.imp ?? `Frequency: ${err.freq}`}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </Field>
                ) : (
                  <PartnerTable
                    rows={f.partners}
                    errors={est.partnerErr}
                    onChange={(rows) => set("partners", rows)}
                    onRemove={(r) => withUndo(`Removed ${r.partner} row`, (p) => ({ ...p, partners: p.partners.filter((x) => x.id !== r.id) }))}
                  />
                )}
                {est.warnings.filter((w) => w.key === "media").map((w) => (
                  <div key={w.label} className="mt-3"><FieldMsg tone="warning">{w.label}</FieldMsg></div>
                ))}
                {est.impressions > 0 && (
                  <div className="mt-3 flex justify-end gap-4 text-xs tabular-nums text-[#555]">
                    <span>Total impressions <strong className="font-semibold text-[#171417]">{fmt(est.impressions)}</strong></span>
                    <span>Est. reach <strong className="font-semibold text-[#171417]">{fmt(est.reach)}</strong></span>
                  </div>
                )}
              </div>
            </Section>
          </div>

          {/* ---------- Result ---------- */}
          <aside id="result" className="lg:sticky lg:top-6">
            <ResultPanel
              est={est}
              shown={shown}
              form={shownForm}
              mode={mode}
              pristine={pristine}
              calculating={calculating}
              onRetry={retry}
              onReconnect={reconnect}
              onFix={focusField}
              onScaleImpressions={scaleImpressions}
              onSetEnd={(end) => { set("end", end); focusField("flight"); }}
              onNational={() => { setF((p) => ({ ...p, level: "national", areas: [] })); focusField("areas"); }}
              onCopy={async () => {
                const text = [
                  `Feasibility: ${shown.tier[0].toUpperCase() + shown.tier.slice(1)} (${Math.round(shown.score)}/100)`,
                  `${shownForm.place} · ${shownForm.country} · ${prettyDate(shownForm.start)} – ${prettyDate(shownForm.end)}`,
                  `Impressions ${fmt(shown.impressions)} · Reach ${fmt(shown.reach)} · Exposed visits ${fmt(shown.visits)}`,
                ].join("\n");
                try { await navigator.clipboard.writeText(text); showToast({ msg: "Summary copied" }); } catch { showToast({ msg: "Couldn't copy. Your browser blocked clipboard access." }); }
              }}
            />
          </aside>
        </div>
      </main>

      <MobileStatus est={est} shown={shown} mode={mode} />

      {toast && (
        <div
          role="status"
          key={toast.msg}
          className="animate-slide-in-up fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 whitespace-nowrap rounded-md bg-[#171417] py-2.5 pl-4 pr-3 text-sm text-white shadow-lg max-lg:bottom-24"
        >
          {toast.msg}
          {toast.action && (
            <button type="button" onClick={toast.action.run} className="rounded px-2 py-0.5 font-medium text-[#a5abff] hover:bg-white/10">
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const okInput = "border-[#f0f0f0] bg-[#fcfcfc] focus:border-[#212be9]";
const errInput = "border-[#dc2626] bg-[#fffafa] focus:border-[#dc2626]";

function FieldMsg({ tone, children }: { tone: "error" | "warning"; children: React.ReactNode }) {
  const Icon = tone === "error" ? AlertCircle : AlertTriangle;
  return (
    <p role={tone === "error" ? "alert" : undefined} className={`animate-slide-in-up flex items-start gap-1.5 text-xs leading-4 ${tone === "error" ? "text-[#dc2626]" : "text-[#b45309]"}`}>
      <Icon className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** On small screens the result sits below the form, so keep a compact status pinned to the bottom. */
function MobileStatus({ est, shown, mode }: { est: Estimate; shown: Estimate; mode: PanelMode }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const el = document.getElementById("result");
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setHidden(e.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const t = TIER[shown.tier];
  const label =
    mode === "blocked"
      ? est.errors.length ? `${est.errors.length} ${est.errors.length > 1 ? "issues" : "issue"} to fix` : `${4 - est.missing.length}/4 inputs ready`
      : mode === "offline" ? "Offline" : mode === "error" ? "Couldn't calculate" : mode === "loading" ? "Calculating…" : `${t.label} feasibility · ${Math.round(shown.score)}`;
  const dot = mode === "result" ? t.color : mode === "blocked" && est.errors.length ? "#dc2626" : mode === "error" ? "#dc2626" : "#c7caf6";
  return (
    <div className={`fixed inset-x-0 bottom-0 z-40 border-t border-border bg-white/95 px-4 py-3 backdrop-blur transition-transform duration-300 lg:hidden ${hidden ? "translate-y-full" : "translate-y-0"}`}>
      <div className="mx-auto flex max-w-[640px] items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm font-medium text-[#171417]">
          <span className="size-2 rounded-full" style={{ background: dot }} />
          {label}
        </span>
        <button
          type="button"
          onClick={() => document.getElementById("result")?.scrollIntoView({ behavior: "smooth" })}
          className="btn-press rounded-md bg-[#212be9] px-3 py-1.5 text-sm font-medium text-white"
        >
          {mode === "result" ? "See result" : "Details"}
        </button>
      </div>
    </div>
  );
}

const flashCls = (on: boolean) => `-mx-3 rounded-lg px-3 transition-colors duration-700 ${on ? "bg-[#f3f4ff]" : ""}`;

/* ---------- Result panel ---------- */

const TIER = {
  low: { label: "Low", color: "#dc2626", soft: "#fef2f2", verdict: "Unlikely to read lift", body: "Too few exposed visits to detect a lift with confidence." },
  moderate: { label: "Moderate", color: "#d97706", soft: "#fffbeb", verdict: "May read lift", body: "Lift is measurable if the effect is large. Small effects may not show." },
  high: { label: "High", color: "#16a34a", soft: "#f0fdf4", verdict: "Likely to read lift", body: "Enough exposed visits to detect a typical lift with confidence." },
} as const;

type PanelMode = "blocked" | "offline" | "error" | "loading" | "result";

function ResultPanel({ est, shown, form, mode, pristine, calculating, onRetry, onReconnect, onFix, onScaleImpressions, onSetEnd, onNational, onCopy }: {
  est: Estimate;
  shown: Estimate;
  form: Form;
  mode: PanelMode;
  pristine: boolean;
  calculating: boolean;
  onRetry: () => void;
  onReconnect: () => void;
  onFix: (k: FieldKey) => void;
  onScaleImpressions: (factor: number) => void;
  onSetEnd: (iso: string) => void;
  onNational: () => void;
  onCopy: () => void;
}) {
  const isResult = mode === "result";
  const score = useCountUp(isResult ? shown.score : 0);
  const visits = useCountUp(isResult ? shown.visits : 0);
  const t = TIER[shown.tier];
  const totalReq = 4;
  const done = totalReq - est.missing.length;
  const nErr = est.errors.length;

  // Ways to reach High, each one click away.
  const tips: { key: string; text: string; run: () => void }[] = [];
  if (isResult && shown.tier !== "high" && shown.visits > 0) {
    const factor = shown.high / shown.visits;
    tips.push({ key: "imp", text: `Add about ${compact(shown.impressions * (factor - 1))} impressions`, run: () => onScaleImpressions(factor) });
    const needDays = Math.ceil(factor * (shown.days + form.window) - form.window);
    if (factor * shown.timeFactor <= 2 && form.start && needDays <= MAX_FLIGHT_DAYS) {
      const end = addDays(form.start, needDays - 1);
      tips.push({ key: "flight", text: `Extend the flight to ${prettyDate(end)}`, run: () => onSetEnd(end) });
    }
    if (form.level !== "national") tips.push({ key: "geo", text: "Measure visits nationally", run: onNational });
  }

  const gaugeValue = mode === "blocked" ? (done / totalReq) * 100 : isResult ? shown.score : 0;
  const gaugeColor = mode === "blocked" ? (nErr ? "#fca5a5" : "#c7caf6") : isResult ? t.color : "#e5e7eb";

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
        <h2 className="text-sm font-semibold text-[#171417]">Result</h2>
        <span aria-live="polite" className={`flex items-center gap-1.5 text-xs text-[#8d8d8d] transition-opacity ${calculating ? "opacity-100" : "opacity-0"}`}>
          <span className="size-1.5 animate-pulse rounded-full bg-[#212be9]" />
          Updating
        </span>
      </div>

      <div className="px-5 pb-5 pt-4">
        <div className={`relative mx-auto w-full max-w-[240px] ${mode === "loading" ? "animate-pulse" : ""}`}>
          <Gauge value={gaugeValue} color={gaugeColor} />
          <div className="absolute inset-x-0 bottom-1 flex flex-col items-center text-center">
            {isResult ? (
              <>
                <p className="text-[34px] font-semibold leading-none tabular-nums text-[#171417]">{Math.round(score)}</p>
                <p className="mt-1.5 text-sm font-semibold" style={{ color: t.color }}>{t.label} feasibility</p>
              </>
            ) : mode === "loading" ? (
              <>
                <Loader2 className="size-7 animate-spin text-[#212be9]" />
                <p className="mt-2 text-sm font-medium text-[#555]">Calculating</p>
              </>
            ) : mode === "error" ? (
              <>
                <AlertCircle className="size-7 text-[#dc2626]" />
                <p className="mt-2 text-sm font-medium text-[#555]">No result</p>
              </>
            ) : mode === "offline" ? (
              <>
                <WifiOff className="size-7 text-[#8d8d8d]" />
                <p className="mt-2 text-sm font-medium text-[#555]">Offline</p>
              </>
            ) : nErr ? (
              <>
                <p className="text-[34px] font-semibold leading-none tabular-nums text-[#dc2626]">{nErr}</p>
                <p className="mt-1.5 text-sm font-medium text-[#555]">{nErr > 1 ? "issues" : "issue"} to fix</p>
              </>
            ) : (
              <>
                <p className="text-[34px] font-semibold leading-none tabular-nums text-[#171417]">
                  {done}<span className="text-lg text-[#b0b0b0]">/{totalReq}</span>
                </p>
                <p className="mt-1.5 text-sm font-medium text-[#555]">inputs ready</p>
              </>
            )}
          </div>
        </div>

        {mode === "blocked" && (
          <>
            <p className="mt-3 text-center text-xs text-[#8d8d8d]">
              {nErr
                ? "Fix the highlighted fields to see the result."
                : pristine
                  ? "Start with the business you want to measure. The estimate appears once these are in."
                  : "Finish these to see if the campaign can read lift."}
            </p>
            <ul className="mt-5 space-y-1">
              {[...est.errors.map((e) => ({ ...e, err: true })), ...est.missing.map((m) => ({ ...m, err: false }))].map((m) => (
                <li key={m.key + m.label} className="animate-slide-in-up">
                  <button
                    type="button"
                    onClick={() => onFix(m.key)}
                    className={`group flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm ${m.err ? "text-[#b91c1c] hover:bg-[#fef2f2]" : "text-[#333] hover:bg-[#f5f6ff]"}`}
                  >
                    {m.err ? <AlertCircle className="size-4 text-[#dc2626]" /> : <span className="size-4 rounded-full border border-dashed border-[#c0c0c0]" />}
                    <span className="flex-1">{m.label}</span>
                    <ArrowRight className={`size-3.5 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100 ${m.err ? "text-[#dc2626]" : "text-[#212be9]"}`} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {mode === "loading" && (
          <div className="mt-5 space-y-2.5" aria-busy>
            <div className="h-14 animate-pulse rounded-lg bg-[#f4f4f6]" />
            <div className="grid grid-cols-2 gap-2.5">
              {[0, 1, 2, 3].map((i) => <div key={i} className="h-[62px] animate-pulse rounded-lg bg-[#f4f4f6]" style={{ animationDelay: `${i * 120}ms` }} />)}
            </div>
          </div>
        )}

        {(mode === "error" || mode === "offline") && (
          <div className="animate-slide-in-up mt-4 rounded-lg border border-border bg-[#fafafa] px-4 py-3.5 text-center">
            <p className="text-sm font-medium text-[#171417]">
              {mode === "error" ? "We couldn't calculate this estimate" : "You're offline"}
            </p>
            <p className="mt-1 text-xs leading-5 text-[#555]">
              {mode === "error"
                ? "The MARS service didn't respond. Your inputs are safe. Try again in a moment."
                : "Your inputs are saved on this page. The estimate updates when you reconnect."}
            </p>
            <button
              type="button"
              onClick={mode === "error" ? onRetry : onReconnect}
              className="btn-press mx-auto mt-3 flex items-center gap-1.5 rounded-md border border-border bg-white px-3 py-1.5 text-sm font-medium text-[#171417] hover:bg-gray-50"
            >
              <RefreshCw className="size-3.5" />
              Try again
            </button>
          </div>
        )}

        {isResult && (
          <div className={`transition-opacity duration-200 ${calculating ? "opacity-50" : "opacity-100"}`}>
            <div className="mt-4 rounded-lg px-3 py-2.5 text-center" style={{ background: t.soft }}>
              <p className="text-sm font-medium text-[#171417]">{t.verdict}</p>
              <p className="mt-0.5 text-xs leading-5 text-[#555]">{t.body}</p>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <Stat label="Exposed visits" value={fmt(visits)} delay={0} />
              <Stat label="Needed for High" value={fmt(shown.high)} delay={60} />
              <Stat label="Est. reach" value={compact(shown.reach)} delay={120} />
              <Stat label="Min. detectable lift" value={`${shown.mdl.toFixed(1)}%`} delay={180} />
            </div>

            <VisitsBar visits={shown.visits} moderate={shown.moderate} high={shown.high} />

            {est.warnings.length > 0 && (
              <ul className="mt-4 space-y-1 rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2">
                {est.warnings.map((w) => (
                  <li key={w.label}>
                    <button type="button" onClick={() => onFix(w.key)} className="flex w-full items-start gap-2 py-1 text-left text-xs leading-4 text-[#92400e] hover:underline">
                      <AlertTriangle className="mt-px size-3.5 shrink-0" />
                      {w.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {tips.length > 0 ? (
              <div className="mt-5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#171417]">
                  <Sparkles className="size-3.5 text-[#212be9]" />
                  Ways to reach High
                </p>
                <ul className="mt-2 space-y-1.5">
                  {tips.map((tip, i) => (
                    <li
                      key={tip.key}
                      className="animate-prompt-cascade flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-[13px] text-[#333]"
                      style={{ animationDelay: `${i * 60}ms` }}
                    >
                      {tip.text}
                      <button type="button" onClick={tip.run} className="btn-press shrink-0 rounded px-2 py-1 text-xs font-medium text-[#212be9] hover:bg-[#ebf1ff]">
                        Apply
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : shown.tier === "high" ? (
              <p className="animate-slide-in-up mt-5 flex items-center justify-center gap-1.5 text-[13px] text-[#15803d]">
                <Check className="size-3.5" strokeWidth={3} />
                Nothing to change. This campaign is ready to measure.
              </p>
            ) : null}

            <div className="mt-5 flex gap-2">
              <Link
                href="/attribution/new"
                className="btn-press flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#212be9] px-3 py-2 text-sm font-medium text-white hover:bg-[#1a23c9]"
              >
                Create campaign
                <ArrowRight className="size-3.5" />
              </Link>
              <button
                type="button"
                onClick={onCopy}
                aria-label="Copy summary"
                className="btn-press flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm text-[#333] hover:bg-gray-50"
              >
                <Copy className="size-3.5" />
                Copy
              </button>
            </div>
          </div>
        )}

        <p className="mt-5 border-t border-border pt-4 text-center text-xs leading-5 text-[#8d8d8d]">
          Questions? Submit a triage ticket with the Foursquare Chrome extension.
        </p>
      </div>
    </div>
  );
}

function Gauge({ value, color }: { value: number; color: string }) {
  // Semicircle drawn left to right; the filled arc grows with the score. Ticks mark the tier boundaries.
  const r = 84;
  const cx = 110;
  const cy = 104;
  const d = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const tick = (pct: number) => {
    const a = Math.PI * (1 - pct / 100);
    return { x1: cx + (r - 13) * Math.cos(a), y1: cy - (r - 13) * Math.sin(a), x2: cx + (r + 13) * Math.cos(a), y2: cy - (r + 13) * Math.sin(a) };
  };
  return (
    <svg viewBox="0 0 220 112" className="w-full" aria-hidden>
      <path d={d} stroke="#f0f0f2" strokeWidth="14" fill="none" strokeLinecap="round" />
      <path
        d={d}
        pathLength={100}
        stroke={color}
        strokeWidth="14"
        fill="none"
        strokeLinecap="round"
        strokeDasharray="100 100"
        strokeDashoffset={100 - Math.max(0.5, Math.min(100, value))}
        className="motion-reduce:!transition-none"
        style={{ transition: "stroke-dashoffset 900ms cubic-bezier(0.22, 1, 0.36, 1), stroke 300ms" }}
      />
      {[53, 77].map((p) => <line key={p} {...tick(p)} stroke="#fff" strokeWidth="2.5" />)}
    </svg>
  );
}

function VisitsBar({ visits, moderate, high }: { visits: number; moderate: number; high: number }) {
  const max = high * 1.6;
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  return (
    <div className="mt-4">
      <div className="relative h-1.5 rounded-full bg-[#f0f0f2]">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-[#212be9] transition-[width] duration-700 ease-out"
          style={{ width: pct(visits) }}
        />
        {[moderate, high].map((v) => (
          <span key={v} className="absolute -top-1 h-3.5 w-px bg-[#9ca3af]" style={{ left: pct(v) }} />
        ))}
      </div>
      <div className="relative mt-1.5 h-4 text-[10px] tabular-nums text-[#8d8d8d]">
        <span className="absolute -translate-x-1/2" style={{ left: pct(moderate) }}>Moderate</span>
        <span className="absolute -translate-x-1/2" style={{ left: pct(high) }}>High</span>
      </div>
    </div>
  );
}

function Stat({ label, value, delay }: { label: string; value: string; delay: number }) {
  return (
    <div className="animate-kpi-entrance rounded-lg border border-border bg-white p-3" style={{ animationDelay: `${delay}ms` }}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-base font-semibold tabular-nums text-[#171417]">{value}</p>
    </div>
  );
}

/* ---------- Building blocks ---------- */

function Section({ step, title, done, children }: { step: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-white">
      <div className="flex items-center gap-3 border-b border-border px-6 py-4">
        <span
          className={`flex size-6 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-300 ${done ? "bg-[#16a34a] text-white" : "bg-[#f0f0f2] text-[#555]"}`}
        >
          {done ? (
            <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3.5 8.5l3 3 6-7" pathLength={1} style={{ strokeDasharray: 1, strokeDashoffset: 1, animation: "drawCheck 350ms ease-out forwards" }} />
            </svg>
          ) : step}
        </span>
        <h2 className="text-base font-semibold text-[#171417]">{title}</h2>
      </div>
      <div className="space-y-6 px-6 py-5">{children}</div>
    </section>
  );
}

function Field({ label, hint, error, warning, children }: { label: string; hint?: string; error?: string; warning?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className={`text-sm font-semibold ${error ? "text-[#dc2626]" : "text-[#000033]"}`}>{label}</span>
      {children}
      {error ? <FieldMsg tone="error">{error}</FieldMsg> : warning ? <FieldMsg tone="warning">{warning}</FieldMsg> : hint && <span className="text-xs leading-4 text-[#8d8d8d]">{hint}</span>}
    </div>
  );
}

function Segmented({ value, options, onChange, disabled }: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div role="radiogroup" className={`relative grid w-full rounded-lg bg-[#f2f2f4] p-1 ${disabled ? "opacity-60" : ""}`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span
        className="absolute inset-y-1 rounded-md bg-white shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ width: `calc((100% - 8px) / ${options.length})`, left: 4, transform: `translateX(${idx * 100}%)` }}
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={`relative z-10 truncate rounded-md px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#212be9]/40 ${o.value === value ? "font-medium text-[#171417]" : "text-[#666] hover:text-[#171417]"} disabled:cursor-not-allowed`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ChoiceTile({ selected, title, body, onSelect }: { selected: boolean; title: string; body: string; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`btn-press flex items-start gap-3 rounded-lg border p-3.5 text-left transition-all duration-200 ${selected ? "border-[#212be9] bg-[#fafaff] shadow-[0_0_0_3px_rgba(33,43,233,0.08)]" : "border-border bg-white hover:border-[#c9ccf8]"}`}
    >
      <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors ${selected ? "border-[#212be9]" : "border-[#c0c0c0]"}`}>
        <span className={`size-2 rounded-full bg-[#212be9] transition-transform duration-200 ${selected ? "scale-100" : "scale-0"}`} />
      </span>
      <span>
        <span className="block text-sm font-medium text-[#171417]">{title}</span>
        <span className="mt-0.5 block text-xs leading-5 text-[#666]">{body}</span>
      </span>
    </button>
  );
}

function PlacePicker({ label, options, value, onChange, altLabel, onSwitch }: {
  label: string; options: string[]; value: string; onChange: (v: string) => void; altLabel: string; onSwitch: (q: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const filtered = options.filter((o) => o.toLowerCase().includes(q.toLowerCase()));

  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const pick = (v: string) => { onChange(v); setOpen(false); setQ(""); };

  return (
    <div ref={ref} className="relative flex flex-col gap-2">
      <span className="text-sm font-semibold text-[#000033]">{label} <span className="text-[#dc2626]">*</span></span>
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 size-4 text-[#8d8d8d]" />
        <input
          type="text"
          value={open ? q : value}
          placeholder={value || `Search ${label.toLowerCase()}`}
          onFocus={() => { setOpen(true); setQ(""); setHi(0); }}
          onChange={(e) => { setQ(e.target.value); setHi(0); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setHi((i) => Math.min(i + 1, filtered.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setHi((i) => Math.max(i - 1, 0)); }
            else if (e.key === "Enter" && filtered[hi]) { e.preventDefault(); pick(filtered[hi]); (e.target as HTMLInputElement).blur(); }
            else if (e.key === "Escape") setOpen(false);
          }}
          className={`w-full rounded-md border border-[#f0f0f0] bg-[#fcfcfc] py-2 pl-9 pr-9 text-sm text-[#020617] outline-none focus:border-[#212be9] ${value && !open ? "" : "placeholder:text-[#8d8d8d]"} ${value ? "placeholder:text-[#020617]" : ""}`}
        />
        <ChevronDown className={`pointer-events-none absolute right-3 size-4 text-[#8d8d8d] transition-transform ${open ? "rotate-180" : ""}`} />
      </div>
      {open && (
        <div className="animate-slide-in-up absolute left-0 top-full z-50 mt-1 max-h-[240px] w-full overflow-y-auto rounded-md border border-[#e2e8f0] bg-white py-1 shadow-md">
          {filtered.length === 0 && (
            <div className="px-4 py-5 text-center">
              <Search className="mx-auto size-5 text-[#c0c0c0]" />
              <p className="mt-2 text-sm font-medium text-[#171417]">No {label.toLowerCase()} matches “{q}”</p>
              <p className="mt-1 text-xs text-[#8d8d8d]">Check the spelling, or measure a broader group instead.</p>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setOpen(false); onSwitch(q); setQ(""); }}
                className="btn-press mt-3 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-[#212be9] hover:bg-[#ebf1ff]"
              >
                Search {altLabel} instead
              </button>
            </div>
          )}
          {filtered.map((o, i) => (
            <button
              key={o}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setHi(i)}
              onClick={() => pick(o)}
              className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${i === hi ? "bg-[#ebf1ff] text-[#212be9]" : "text-[#020617]"}`}
            >
              {o}
              {o === value && <Check className="size-4" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Stepper({ value, min, max, onChange, suffix }: { value: number; min: number; max: number; onChange: (v: number) => void; suffix: string }) {
  const btn = "btn-press flex size-9 items-center justify-center text-[#555] hover:bg-[#f2f2f4] disabled:opacity-40";
  return (
    <div className="flex items-center overflow-hidden rounded-md border border-[#e8e8ea] bg-[#fcfcfc]">
      <button type="button" aria-label="Decrease" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} className={btn}>
        <Minus className="size-3.5" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        value={value}
        onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, "") || "0", 10); onChange(Math.min(max, Math.max(min, n))); }}
        className="w-10 bg-transparent text-center text-sm tabular-nums outline-none"
        aria-label="Conversion window in days"
      />
      <span className="pr-2 text-sm text-[#8d8d8d]">{suffix}</span>
      <button type="button" aria-label="Increase" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} className={btn}>
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

function MiniInput({ label, value, onChange, onBlur, placeholder, autoFocus, invalid }: {
  label: string; value: string; onChange: (v: string) => void; onBlur?: () => void; placeholder?: string; autoFocus?: boolean; invalid?: boolean;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] text-[#8d8d8d]">{label}</span>
      <input
        type="text"
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        aria-invalid={invalid}
        className={`w-full rounded-md border px-2 py-1.5 text-sm tabular-nums outline-none placeholder:text-[#b0b0b0] ${invalid ? errInput : okInput}`}
      />
    </label>
  );
}

function PartnerTable({ rows, errors, onChange, onRemove }: {
  rows: PartnerLine[]; errors: Record<string, LineErr>; onChange: (rows: PartnerLine[]) => void; onRemove: (r: PartnerLine) => void;
}) {
  const update = (id: string, patch: Partial<PartnerLine>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const sel = "w-full appearance-none rounded-md border border-[#f0f0f0] bg-[#fcfcfc] py-1.5 pl-2 pr-6 text-sm outline-none focus:border-[#212be9]";
  return (
    <div className="animate-slide-in-up overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="text-left text-xs text-[#8d8d8d]">
            <th className="pb-2 font-normal">Partner</th>
            <th className="pb-2 font-normal">Media</th>
            <th className="pb-2 font-normal">Impressions</th>
            <th className="w-16 pb-2 font-normal">Freq.</th>
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const e = errors[r.id];
            const msg = e?.imp ?? (e?.freq && `Frequency: ${e.freq}`) ?? e?.dup;
            return (
            <Fragment key={r.id}>
            <tr className="animate-slide-in-up">
              <td className="pb-2 pr-2">
                <div className="relative">
                  <select value={r.partner} onChange={(e) => update(r.id, { partner: e.target.value })} className={sel}>
                    {PARTNERS.map((p) => <option key={p}>{p}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-[#8d8d8d]" />
                </div>
              </td>
              <td className="pb-2 pr-2">
                <div className="relative">
                  <select
                    value={r.media}
                    onChange={(e) => update(r.id, { media: e.target.value as MediaId, frequency: String(MEDIA.find((m) => m.id === e.target.value)!.freq) })}
                    className={sel}
                  >
                    {MEDIA.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-[#8d8d8d]" />
                </div>
              </td>
              <td className="pb-2 pr-2">
                <input
                  value={r.impressions}
                  placeholder="e.g. 5m"
                  onChange={(e) => update(r.id, { impressions: e.target.value })}
                  onBlur={() => r.impressions && !impressionsError(r.impressions) && update(r.id, { impressions: compact(parseCount(r.impressions)) })}
                  aria-invalid={!!e?.imp}
                  className={`w-full rounded-md border px-2 py-1.5 tabular-nums outline-none placeholder:text-[#b0b0b0] ${e?.imp ? errInput : okInput}`}
                />
              </td>
              <td className="pb-2 pr-2">
                <input
                  value={r.frequency}
                  onChange={(ev) => update(r.id, { frequency: ev.target.value.replace(/[^\d.]/g, "") })}
                  aria-invalid={!!e?.freq}
                  className={`w-full rounded-md border px-2 py-1.5 tabular-nums outline-none ${e?.freq ? errInput : okInput}`}
                />
              </td>
              <td className="pb-2">
                <button
                  type="button"
                  aria-label={`Remove ${r.partner}`}
                  disabled={rows.length === 1}
                  onClick={() => onRemove(r)}
                  className="rounded p-1.5 text-[#8d8d8d] hover:bg-[#fef2f2] hover:text-[#dc2626] disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </td>
            </tr>
            {msg && (
              <tr>
                <td colSpan={5} className="pb-2">
                  <FieldMsg tone={e?.imp || e?.freq ? "error" : "warning"}>{msg}</FieldMsg>
                </td>
              </tr>
            )}
            </Fragment>
            );
          })}
        </tbody>
      </table>
      <button
        type="button"
        onClick={() =>
          onChange([...rows, { id: `p${Date.now()}`, partner: PARTNERS[rows.length % PARTNERS.length], media: "display", impressions: "", frequency: "3" }])
        }
        className="btn-press mt-1 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-[#212be9] hover:bg-[#ebf1ff]"
      >
        <Plus className="size-3.5" />
        Add partner
      </button>
    </div>
  );
}
