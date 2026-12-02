import React, { useState } from "react";
import { Handle, Position, useReactFlow } from "@xyflow/react";
import { ChevronDown, ChevronUp, Dna } from "lucide-react";
import { NodeHeader } from "./NodeHeader";
import type { NodeComponentProps } from "./types";

// Phase 1: a DNA/RNA helix builder (atomipy.build_nucleic). A SOURCE node — no
// input handle, one structure output — so it starts a workflow like the Import
// Structure node. The downstream Box reads the cell build_nucleic returns; the
// coordinates feed the viewer and coordinate export. GROMACS topology export and
// simulation (OL24 force field) come in later phases.

export type NucleicNodeData = {
  sequence?: string;
  kind?: "dna" | "rna";
  form?: "" | "B" | "A" | "RNA"; // "" = auto (atomipy picks B for DNA, A/RNA for RNA)
  doubleStranded?: boolean;
  periodic?: boolean;
  phosphate5?: boolean;
  // Advanced (all optional; blank = atomipy default)
  basesPerTurn?: string;
  rise?: string;
  turns?: string;
  padding?: string;
};

const BASES_DNA = new Set(["A", "C", "G", "T", "N"]);
const BASES_RNA = new Set(["A", "C", "G", "U", "N"]);

/** Uppercase and keep only nucleotide letters valid for the chosen kind. */
const sanitizeSequence = (raw: string, kind: "dna" | "rna"): string => {
  const allowed = kind === "rna" ? BASES_RNA : BASES_DNA;
  return (raw || "")
    .toUpperCase()
    .split("")
    .filter((ch) => allowed.has(ch))
    .join("");
};

export function NucleicNode({ id, data = {} }: NodeComponentProps<NucleicNodeData>) {
  const { updateNodeData } = useReactFlow();
  const [showMore, setShowMore] = useState(false);

  const kind = data.kind ?? "dna";
  const seq = data.sequence ?? "";
  const cleanSeq = sanitizeSequence(seq, kind);
  const form = data.form ?? "";
  const doubleStranded = data.doubleStranded ?? true;

  const set = (patch: Partial<NucleicNodeData>) => updateNodeData(id, { ...data, ...patch });

  const onKindChange = (nextKind: "dna" | "rna") => {
    // Re-sanitise the sequence for the new alphabet (T<->U are dropped, not swapped,
    // so the user re-types intentionally) and reset an RNA-only form when leaving RNA.
    const patch: Partial<NucleicNodeData> = { kind: nextKind };
    if (nextKind === "dna" && form === "RNA") patch.form = "";
    set(patch);
  };

  return (
    <div className="bg-card w-[240px] shadow-lg rounded-xl border border-emerald-500/50 overflow-hidden font-sans select-none">
      <NodeHeader id={id} title="DNA / RNA Builder" Icon={Dna} colorClass="text-emerald-600" className="bg-emerald-500/10" />
      <div className="p-4 space-y-3 bg-background">
        {/* Sequence */}
        <div>
          <label className="text-xs text-muted-foreground block mb-1">
            Sequence <span className="text-[10px]">(5′→3′, {kind === "rna" ? "A U G C" : "A T G C"})</span>
          </label>
          <textarea
            className="nodrag w-full text-sm font-mono bg-muted border border-border rounded-md py-1 px-2 resize-y min-h-[48px] tracking-wider"
            placeholder={kind === "rna" ? "GCGAAUUCGC" : "GCGAATTCGC"}
            value={seq}
            spellCheck={false}
            onChange={(e) => set({ sequence: e.target.value })}
            onPointerDown={(e) => e.stopPropagation()}
          />
          <div className="text-[10px] text-muted-foreground mt-0.5">
            {cleanSeq.length} nt{doubleStranded ? ` · ${cleanSeq.length} bp duplex` : " · single strand"}
            {seq && cleanSeq.length !== seq.replace(/\s/g, "").length ? (
              <span className="text-amber-600"> · non-{kind.toUpperCase()} letters ignored</span>
            ) : null}
          </div>
        </div>

        {/* Kind + Form */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs text-muted-foreground block mb-1">Type</label>
            <select
              className="nodrag w-full text-sm bg-muted border border-border rounded-md py-1 px-1"
              value={kind}
              onChange={(e) => onKindChange(e.target.value as "dna" | "rna")}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <option value="dna">DNA</option>
              <option value="rna">RNA</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground block mb-1">Form</label>
            <select
              className="nodrag w-full text-sm bg-muted border border-border rounded-md py-1 px-1"
              value={form}
              onChange={(e) => set({ form: e.target.value as NucleicNodeData["form"] })}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <option value="">Auto</option>
              <option value="B">B</option>
              <option value="A">A</option>
              {kind === "rna" ? <option value="RNA">RNA</option> : null}
            </select>
          </div>
        </div>

        {/* Toggles */}
        <div className="space-y-1.5">
          <label className="nodrag flex items-center justify-between text-xs text-muted-foreground">
            Double-stranded (duplex)
            <input
              type="checkbox"
              className="nodrag"
              checked={doubleStranded}
              onChange={(e) => set({ doubleStranded: e.target.checked })}
              onPointerDown={(e) => e.stopPropagation()}
            />
          </label>
          <label className="nodrag flex items-center justify-between text-xs text-muted-foreground">
            Periodic (infinite helix along z)
            <input
              type="checkbox"
              className="nodrag"
              checked={data.periodic ?? false}
              onChange={(e) => set({ periodic: e.target.checked })}
              onPointerDown={(e) => e.stopPropagation()}
            />
          </label>
          <label className="nodrag flex items-center justify-between text-xs text-muted-foreground">
            5′ phosphate
            <input
              type="checkbox"
              className="nodrag"
              checked={data.phosphate5 ?? false}
              onChange={(e) => set({ phosphate5: e.target.checked })}
              onPointerDown={(e) => e.stopPropagation()}
            />
          </label>
        </div>

        <button
          type="button"
          className="nodrag w-full flex items-center justify-between text-xs font-semibold text-muted-foreground border border-border rounded-md px-2 py-1.5 bg-background hover:bg-muted/50"
          onClick={() => setShowMore((prev) => !prev)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          Advanced helix options
          {showMore ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {showMore && (
          <div className="space-y-2 border border-border rounded-md p-2 bg-muted/30">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-muted-foreground block mb-0.5">Bases / turn</label>
                <input
                  type="number" step="0.1" placeholder="auto"
                  className="nodrag w-full text-sm bg-muted border border-border rounded-md py-1 px-1"
                  value={data.basesPerTurn ?? ""}
                  onChange={(e) => set({ basesPerTurn: e.target.value })}
                  onPointerDown={(e) => e.stopPropagation()}
                />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground block mb-0.5">Rise (Å)</label>
                <input
                  type="number" step="0.01" placeholder="auto"
                  className="nodrag w-full text-sm bg-muted border border-border rounded-md py-1 px-1"
                  value={data.rise ?? ""}
                  onChange={(e) => set({ rise: e.target.value })}
                  onPointerDown={(e) => e.stopPropagation()}
                />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground block mb-0.5">Turns</label>
                <input
                  type="number" step="1" min="1" placeholder="auto"
                  className="nodrag w-full text-sm bg-muted border border-border rounded-md py-1 px-1"
                  value={data.turns ?? ""}
                  onChange={(e) => set({ turns: e.target.value })}
                  onPointerDown={(e) => e.stopPropagation()}
                />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground block mb-0.5">Padding (Å)</label>
                <input
                  type="number" step="1" placeholder="10"
                  className="nodrag w-full text-sm bg-muted border border-border rounded-md py-1 px-1"
                  value={data.padding ?? ""}
                  onChange={(e) => set({ padding: e.target.value })}
                  onPointerDown={(e) => e.stopPropagation()}
                />
              </div>
            </div>
            <div className="text-[10px] text-muted-foreground leading-tight">
              Blank = atomipy default for the chosen form. Periodic mode uses turns/rise to make the
              helix repeat commensurate with the box (O3′–P wraps across z).
            </div>
          </div>
        )}
      </div>

      <Handle type="source" position={Position.Right} id="out" className="w-3 h-3 bg-primary" />
    </div>
  );
}
