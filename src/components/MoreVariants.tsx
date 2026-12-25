"use client";
import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, CircleOff, Copy, LayoutGrid, LoaderCircle, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";
import { getNodes } from "@/lib/get-paths";
import { MODIFIER_CATEGORIES, type ModifierCategory } from "@/lib/variant-modifiers";
import {
  CORNER_PLACEMENTS, createVariantSession, PLACEMENT_LABELS,
  type CornerPlacement, type IconVariant,
} from "@/lib/variants";

type Position = "auto" | CornerPlacement | "center";
type Category = "All" | ModifierCategory;
type LoadState<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "error"; message: string };

const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Could not generate variants.";
const allowedAttributes: Record<string, readonly string[]> = {
  path: ["d"], rect: ["x", "y", "width", "height", "rx", "ry"], circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"], line: ["x1", "y1", "x2", "y2"],
  polygon: ["points"], polyline: ["points"],
};

// Render only the editor's geometry primitives. Never inject raw SVG markup
// into the DOM, and keep preview weight separate from the saved SVG.
export function VariantPreview({ svg, weight = 2, className = "h-12 w-12" }: {
  svg: string; weight?: number; className?: string;
}) {
  const width = Number(svg.match(/width="(\d+)"/)?.[1] ?? 24);
  const height = Number(svg.match(/height="(\d+)"/)?.[1] ?? 24);
  const nodes = getNodes(svg);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round">
      {nodes.map((node, index) => {
        const keys = allowedAttributes[node.name];
        if (!keys) return null;
        const attrs = Object.fromEntries(keys.filter(key => node.attributes[key] !== undefined)
          .map(key => [key, node.attributes[key]]));
        if (node.name === "circle" && node.attributes.fill === "currentColor") attrs.fill = "currentColor";
        return React.createElement(node.name, { ...attrs, key: index });
      })}
    </svg>
  );
}

function VariantTile({ variant, weight, selected, onSelect }: {
  variant: IconVariant; weight: number; selected: boolean; onSelect: (variant: IconVariant) => void;
}) {
  return (
    <button type="button" aria-pressed={selected}
      aria-label={`${variant.label} — ${variant.placement === "off" ? "whole icon" : PLACEMENT_LABELS[variant.placement]}`}
      onClick={() => onSelect(variant)}
      className={`flex min-h-[100px] flex-col items-center justify-center gap-2 rounded-lg border px-2 py-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${selected
        ? "border-primary bg-accent ring-1 ring-primary"
        : "border-border/70 bg-card hover:bg-muted hover:border-foreground/30"}`}>
      <VariantPreview svg={variant.svg} weight={weight} />
      <span className="text-center text-xs leading-tight text-muted-foreground">{variant.label}</span>
    </button>
  );
}
function VariantGroup({ title, variants, weight, selected, onSelect }: {
  title: string; variants: IconVariant[]; weight: number; selected: IconVariant | null;
  onSelect: (variant: IconVariant) => void;
}) {
  if (!variants.length) return null;
  return (
    <section className="space-y-2" aria-label={title}>
      <div className="flex items-baseline gap-2">
        <h3 className="font-medium text-sm">{title}</h3>
        <span className="text-xs tabular-nums text-muted-foreground">{variants.length}</span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(91px,1fr))] gap-2">
        {variants.map(variant => <VariantTile key={variant.id} variant={variant} weight={weight}
          selected={selected?.id === variant.id} onSelect={onSelect} />)}
      </div>
    </section>
  );
}
function InitialGallery({ value, onApply }: { value: string; onApply: (svg: string) => void }) {
  const [initial] = useState(() => {
    try { return { session: createVariantSession(value), error: null }; }
    catch (error) { return { session: null, error: errorMessage(error) }; }
  });
  if (!initial.session) return (
    <>
      <div className="border-b px-5 py-4">
        <DialogTitle>More variants</DialogTitle>
        <DialogDescription className="mt-1">Generate alternate versions of the current icon.</DialogDescription>
      </div>
      <p role="alert" className="px-5 py-8 text-sm text-muted-foreground">{initial.error}</p>
    </>
  );
  return <Gallery session={initial.session} onApply={onApply} />;
}
function Gallery({ session, onApply }: {
  session: ReturnType<typeof createVariantSession>; onApply: (svg: string) => void;
}) {
  const [position, setPosition] = useState<Position>("auto");
  const [category, setCategory] = useState<Category>("All");
  const [query, setQuery] = useState("");
  const [weight, setWeight] = useState(2);
  const [selected, setSelected] = useState<IconVariant | null>(null);
  const [corner, setCorner] = useState<LoadState<IconVariant[]> & { position?: CornerPlacement }>({ status: "loading" });
  const [off, setOff] = useState<LoadState<IconVariant>>({ status: "loading" });
  const [cornerRetry, setCornerRetry] = useState(0);
  const [offRetry, setOffRetry] = useState(0);
  const activeCorner: CornerPlacement | null = position === "center" ? null : position === "auto" ? "bottom-right" : position;

  useEffect(() => {
    if (!activeCorner) return;
    let cancelled = false;
    setCorner({ status: "loading", position: activeCorner });
    session.corner(activeCorner).then(
      data => { if (!cancelled) setCorner({ status: "ready", position: activeCorner, data }); },
      error => { if (!cancelled) setCorner({ status: "error", position: activeCorner, message: errorMessage(error) }); },
    );
    return () => { cancelled = true; };
  }, [session, activeCorner, cornerRetry]);

  useEffect(() => {
    let cancelled = false;
    setOff({ status: "loading" });
    session.off().then(
      data => { if (!cancelled) setOff({ status: "ready", data }); },
      error => { if (!cancelled) setOff({ status: "error", message: errorMessage(error) }); },
    );
    return () => { cancelled = true; };
  }, [session, offRetry]);

  const shownCorner = activeCorner && corner.position === activeCorner && corner.status === "ready" ? corner.data : [];
  const showCenter = position === "auto" || position === "center";
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (variant: IconVariant) => (category === "All" || variant.category === category) &&
      (!q || `${variant.modifier} ${variant.label} ${variant.category}`.toLowerCase().includes(q));
    return {
      corner: shownCorner.filter(match),
      center: showCenter ? session.center.filter(match) : [],
    };
  }, [query, category, shownCorner, showCenter, session]);
  const cornerLoading = activeCorner !== null && (corner.position !== activeCorner || corner.status === "loading");
  const visibleCount = filtered.corner.length + filtered.center.length;
  const allReady = !cornerLoading && (!activeCorner || corner.status === "ready");
  const choose = (variant: IconVariant) => setSelected(variant);

  const copy = async () => {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(selected.svg);
      toast.success("SVG copied");
    } catch { toast.error("Could not copy SVG"); }
  };

  return (
    <>
      <div className="shrink-0 border-b px-5 pt-5 pb-4">
        <div className="flex gap-3 items-center pr-7">
          <div className="flex shrink-0 h-16 w-16 items-center justify-center rounded-lg border bg-muted/30">
            <VariantPreview svg={session.source} weight={weight} className="h-11 w-11" />
          </div>
          <div className="min-w-0 flex-1 text-left">
            <DialogTitle>More variants</DialogTitle>
            <DialogDescription className="mt-1">Generate editable alternatives from your current icon.</DialogDescription>
          </div>
          {off.status === "ready" ? (
            <button type="button" aria-pressed={selected?.id === "off"} onClick={() => choose(off.data)}
              className={`flex shrink-0 items-center gap-2 rounded-lg border py-2 px-3 text-sm font-medium hover:bg-muted ${selected?.id === "off" ? "border-primary ring-1 ring-primary bg-accent" : ""}`}>
              <VariantPreview svg={off.data.svg} weight={weight} className="h-8 w-8" />
              <span>Off</span>
            </button>
          ) : off.status === "loading" ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status"><LoaderCircle className="h-4 w-4 animate-spin" />Off</div>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setOffRetry(i => i + 1)} title={off.message}>
              <CircleOff className="mr-1.5 h-4 w-4" /> Retry Off
            </Button>
          )}
        </div>
      </div>
      <div className="shrink-0 border-b px-5 py-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[145px] flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <input type="search" aria-label="Search modifiers" placeholder="Search modifiers…"
              className="h-9 w-full rounded-md border bg-background pl-8 pr-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={query} onChange={e => { setQuery(e.target.value); setSelected(null); }} />
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Placement
            <select aria-label="Modifier placement" value={position}
              onChange={e => { setPosition(e.target.value as Position); setSelected(null); }}
              className="h-9 rounded-md border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <option value="auto">Automatic</option>
              {CORNER_PLACEMENTS.map(p => <option key={p} value={p}>{PLACEMENT_LABELS[p]}</option>)}
              <option value="center" disabled={!session.center.length}>Center{!session.center.length ? " (no frame)" : ""}</option>
            </select>
          </label>
          <div className="flex items-center gap-1 rounded-md border p-0.5" role="group" aria-label="Variant preview stroke width">
            {[1, 2, 3].map(w => (
              <button key={w} type="button" title={`Preview with ${w} px stroke`} aria-pressed={weight === w}
                onClick={() => setWeight(w)}
                className={`h-8 px-2.5 rounded-sm text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${weight === w ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>
                {w}px
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Modifier category">
            {(["All", ...MODIFIER_CATEGORIES] as const).map(c => (
              <button key={c} type="button" aria-pressed={category === c}
                onClick={() => { setCategory(c); setSelected(null); }}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${category === c ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-muted"}`}>
                {c}
              </button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">{visibleCount} variants</span>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {activeCorner && cornerLoading && (
          <div role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Generating {PLACEMENT_LABELS[activeCorner].toLowerCase()} variants…
          </div>
        )}
        {activeCorner && corner.position === activeCorner && corner.status === "error" && (
          <div role="alert" className="flex items-start justify-between gap-3 rounded-lg border p-3 text-sm">
            <div><p className="font-medium">Could not generate corner variants</p><p className="text-xs text-muted-foreground mt-1">{corner.message}</p></div>
            <Button variant="outline" size="sm" onClick={() => setCornerRetry(n => n + 1)}>Retry</Button>
          </div>
        )}
        {activeCorner && corner.status === "ready" && corner.position === activeCorner && !corner.data.length && (
          <p className="text-sm text-muted-foreground">Not enough of the original icon remains at this position. Try another corner.</p>
        )}
        {activeCorner && <VariantGroup title={PLACEMENT_LABELS[activeCorner]} variants={filtered.corner}
          weight={weight} selected={selected} onSelect={choose} />}
        {showCenter && <VariantGroup title="Center — replace interior" variants={filtered.center}
          weight={weight} selected={selected} onSelect={choose} />}
        {!visibleCount && allReady && (!!query.trim() || category !== "All") && (
          <p role="status" className="text-sm text-muted-foreground text-center py-8">No modifiers match your filters.</p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-t bg-background px-5 py-3">
        {selected ? (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <VariantPreview svg={selected.svg} weight={weight} className="w-10 h-10 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">{selected.label}</p>
              <p className="text-xs text-muted-foreground">{selected.placement === "off" ? "Whole icon" : PLACEMENT_LABELS[selected.placement]} · SVG, 2 px stroke</p>
            </div>
          </div>
        ) : <p className="flex-1 text-xs text-muted-foreground">Choose a variant to edit. Undo restores your original icon.</p>}
        <Button variant="outline" size="sm" disabled={!selected} onClick={copy}>
          <Copy className="w-4 h-4 mr-1.5" /> Copy SVG
        </Button>
        <Button size="sm" disabled={!selected} onClick={() => selected && onApply(selected.svg)}>
          Use variant <ArrowRight className="w-4 h-4 ml-1.5" />
        </Button>
      </div>
    </>
  );
}

export function MoreVariants({ value, onApply }: { value: string; onApply: (svg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState(value);
  return (
    <Dialog open={open} onOpenChange={next => {
      if (next) setSnapshot(value);
      setOpen(next);
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-7 gap-1.5 px-2.5 text-xs">
          <LayoutGrid className="h-3.5 w-3.5" /> More
        </Button>
      </DialogTrigger>
      <DialogContent className="flex flex-col gap-0 p-0 overflow-hidden w-[calc(100%_-_1rem)] max-w-[1000px] h-[min(86dvh,850px)] rounded-xl">
        {open && <InitialGallery value={snapshot} onApply={svg => { onApply(svg); setOpen(false); }} />}
      </DialogContent>
    </Dialog>
  );
}
