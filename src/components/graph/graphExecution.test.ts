import { describe, it, expect } from 'vitest';
import { generatePythonCode } from './graphExecution';
import type { Node, Edge } from '@xyflow/react';

describe('graphExecution Python Generator', () => {
  it('generates correct logic for organic node parametrization', () => {
    const nodes: Node[] = [
      {
        id: 'node-1',
        type: 'organic',
        position: { x: 0, y: 0 },
        data: { smiles: 'CCO', forcefield: 'gaff-2.11' }
      }
    ];
    
    const edges: Edge[] = [];
    
    const code = generatePythonCode(nodes, edges, 'minimal');

    // Import is now COORDS-ONLY (fast, no acpype); parametrization is deferred to
    // a Forcefield node. basename names the GROMACS moleculetype; a single organic
    // stays 'organic'.
    expect(code).toContain("ap.embed_organic('CCO', basename='organic', is_file=False)");
    expect(code).not.toContain("ap.parametrize_organic_gaff");
  });

  it('names multiple distinct organics organic_1 / organic_2', () => {
    const nodes: Node[] = [
      { id: 'orgA', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'organic', smiles: 'CO' } },
      { id: 'orgB', type: 'structure', position: { x: 0, y: 100 }, data: { source: 'organic', smiles: 'CCO' } },
      { id: 'add1', type: 'add', position: { x: 100, y: 50 }, data: {} },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'orgA', target: 'add1', targetHandle: 'in' },
      { id: 'e2', source: 'orgB', target: 'add1', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    // Coords-only import keeps the distinct per-molecule basenames.
    expect(code).toContain("ap.embed_organic('CO', basename='organic_1', is_file=False)");
    expect(code).toContain("ap.embed_organic('CCO', basename='organic_2', is_file=False)");
  });

  it('loads a bundled library molecule coords-only, stashing the source for later parametrization', () => {
    const nodes: Node[] = [
      { id: 'org-1', type: 'organic', position: { x: 0, y: 0 },
        data: { inputMode: 'library', libraryMolecule: 'amino_acids/L-alanine.cjson', forcefield: 'gaff-2.11' } },
    ];
    const edges: Edge[] = [];
    const code = generatePythonCode(nodes, edges, 'minimal');

    // Curated geometry is loaded (coords only). NO parametrization at import — the
    // library path + kind are stashed for a downstream Forcefield node.
    expect(code).toContain("ap.load_molecule('amino_acids/L-alanine.cjson')");
    expect(code).toContain("_organic_src, ");
    expect(code).toContain("'amino_acids/L-alanine.cjson', 'library'");
    expect(code).not.toContain('parametrize_organic');
  });

  it('defers library molecule to a downstream forcefield node via the .sdf path', () => {
    const nodes: Node[] = [
      { id: 'struct-1', type: 'structure', position: { x: 0, y: 0 },
        data: { source: 'organic', inputMode: 'library', libraryMolecule: 'nucleobases/adenine.cjson' } },
      { id: 'ff-1', type: 'forcefield', position: { x: 100, y: 0 }, data: { forcefield: 'gaff' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'struct-1', target: 'ff-1', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');

    // Structure node imports coords-only (load_molecule) and stashes the library
    // source; the Forcefield node parametrizes it later from _organic_src.
    expect(code).toContain("ap.load_molecule('nucleobases/adenine.cjson')");
    expect(code).toContain("_organic_src");
    expect(code).toContain("'nucleobases/adenine.cjson', 'library'");
    // The Forcefield node reads the stashed source and writes the SDF there.
    expect(code).toContain("getattr(structure_atoms_0, '_organic_src', None) is not None");
    expect(code).toContain("ap.write_sdf(_lm, 'organic.sdf')");
    expect(code).toContain("ap.parametrize_organic_file('organic.sdf'");
  });

  it('propagates a molecule name set on the forcefield node to the early-parametrizing structure node', () => {
    // Structure(organic) -> Transform -> Forcefield(gaff, moleculeName="LIG").
    // The transform forces the structure node to parametrize early; the name set
    // on the forcefield node must still reach that early call (basename='LIG').
    const nodes: Node[] = [
      { id: 'struct-1', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'organic', smiles: 'CCO' } },
      { id: 'tf-1', type: 'transform', position: { x: 100, y: 0 }, data: {} },
      { id: 'ff-1', type: 'forcefield', position: { x: 200, y: 0 }, data: { forcefield: 'gaff', moleculeName: 'LIG' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'struct-1', target: 'tf-1', targetHandle: 'in' },
      { id: 'e2', source: 'tf-1', target: 'ff-1', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    // The early (structure-node) parametrization must use LIG, not 'organic'.
    expect(code).toContain("basename='LIG'");
    expect(code).not.toContain("basename='organic'");
  });

  it('loads an uploaded structure from its full session path (not the bare filename)', () => {
    const nodes: Node[] = [
      { id: 'struct-1', type: 'structure', position: { x: 0, y: 0 },
        data: { source: 'upload', filename: 'Pyr_0181afb498d5.pdb', path: 'uploads/default_session/Pyr_0181afb498d5.pdb' } },
    ];
    const code = generatePythonCode(nodes, [], 'minimal');
    expect(code).toContain("ap.import_auto(f'uploads/default_session/Pyr_0181afb498d5.pdb')");
    expect(code).not.toContain("ap.import_auto(f'uploads/Pyr_0181afb498d5.pdb')");
  });

  it('falls back to uploads/<filename> when no path is stored', () => {
    const nodes: Node[] = [
      { id: 'struct-1', type: 'structure', position: { x: 0, y: 0 },
        data: { source: 'upload', filename: 'legacy.pdb' } },
    ];
    const code = generatePythonCode(nodes, [], 'minimal');
    expect(code).toContain("ap.import_auto(f'uploads/legacy.pdb')");
  });

  it('insert node loads library templates: preset via UC_conf, crystal via load_crystal', () => {
    const presetNodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'library', librarySource: 'preset', value: 'Pyrophyllite.pdb' } },
      { id: 'ins', type: 'insert', position: { x: 100, y: 0 }, data: { source: 'library', librarySource: 'preset', value: 'Pyrophyllite.pdb', numMolecules: 3 } },
    ];
    const presetEdges: Edge[] = [{ id: 'e', source: 's', target: 'ins', targetHandle: 'in' }];
    const presetCode = generatePythonCode(presetNodes, presetEdges, 'minimal');
    expect(presetCode).toContain("ap.import_auto(f'UC_conf/Pyrophyllite.pdb')");

    const crystalNodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'library', librarySource: 'preset', value: 'Pyrophyllite.pdb' } },
      { id: 'ins', type: 'insert', position: { x: 100, y: 0 }, data: { source: 'library', librarySource: 'crystal', value: 'oxides/MnO.cif', numMolecules: 5 } },
    ];
    const crystalCode = generatePythonCode(crystalNodes, presetEdges, 'minimal');
    expect(crystalCode).toContain("ap.load_crystal('oxides/MnO.cif')");
  });

  it('coordinate-only nodes (wrap) re-attach the organic topology carriers', () => {
    const nodes: Node[] = [
      { id: 'org', type: 'organic', position: { x: 0, y: 0 }, data: { smiles: 'CCO', forcefield: 'gaff-2.11' } },
      { id: 'w', type: 'pbc', position: { x: 100, y: 0 }, data: {} },
      { id: 'sim', type: 'simulate', position: { x: 200, y: 0 }, data: { simType: 'nvt' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'org', target: 'w', targetHandle: 'in' },
      { id: 'e2', source: 'w', target: 'sim', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    // the wrap output re-attaches .itp/_defines/_top_path so the organic topology survives
    expect(code).toMatch(/_carry = \[a for a in \('itp', '_defines', '_top_path', '_mol_counts_override', '_organic_src', '_organic_kind'\)/);
  });

  it('export writes the dummy topology for a Dummy-FF system', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'library', librarySource: 'crystal', value: 'oxides/MnO.cif' } },
      { id: 'ff', type: 'forcefield', position: { x: 100, y: 0 }, data: { forcefield: 'dummy' } },
      { id: 'exp', type: 'export', position: { x: 200, y: 0 }, data: { outputName: 'sys', topologyFormat: 'itp' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 's', target: 'ff', targetHandle: 'in' },
      { id: 'e2', source: 'ff', target: 'exp', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain("_exp_dummy = bool([a for a in");
    expect(code).toContain("ap.write_dummy_system_top(");
  });

  it('export can write the atom-toolbox GROMACS workflow', () => {
    const graph = (ff: string, extra: Record<string, unknown> = {}) => {
      const nodes: Node[] = [
        { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'library', librarySource: 'crystal', value: 'oxides/MnO.cif' } },
        { id: 'ff', type: 'forcefield', position: { x: 100, y: 0 }, data: { forcefield: ff, ...extra } },
        { id: 'exp', type: 'export', position: { x: 200, y: 0 },
          data: { outputName: 'sys', topologyFormat: 'atom', splitMoleculetypes: true } },
      ];
      const edges: Edge[] = [
        { id: 'e1', source: 's', target: 'ff', targetHandle: 'in' },
        { id: 'e2', source: 'ff', target: 'exp', targetHandle: 'in' },
      ];
      return generatePythonCode(nodes, edges, 'minimal');
    };
    const code = graph('minff');
    expect(code).toContain("ap.write_atom_workflow(");
    expect(code).toContain("mineral_ff='minff', minff_variant='MINFF_k500'");
    expect(code).not.toContain("ap.write_merged_top(");
    // the workflow writes one moleculetype per layer itself; no MIN1/MIN2 renaming first
    expect(code).not.toContain("ap.split_slabs_by_molid(");
    const clay = graph('clayff');
    expect(clay).toContain("mineral_ff='clayff', minff_variant='CLAYFF_EXT'");
  });

  it('box node fit-to-molecule mode emits ap.fit_box with padding', () => {
    const nodes: Node[] = [
      { id: 'org', type: 'organic', position: { x: 0, y: 0 }, data: { smiles: 'CCO', forcefield: 'gaff-2.11' } },
      { id: 'box', type: 'box', position: { x: 100, y: 0 }, data: { inputMode: 'fit', padding: 12, cubic: true } },
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'org', target: 'box', targetHandle: 'in' }];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain('ap.fit_box(');
    expect(code).toContain('padding=12');
    expect(code).toContain('cubic=True');
    expect(code).toContain('center=True');                 // default centers the molecule
    expect(code).toContain('ap.Cell2Box_dim(ap.fit_box(');
  });

  it('box cell mode with empty fields passes the upstream cell through (no fabricated 50)', () => {
    // A crystal downstream Box starts empty (no static cell to seed). It must
    // reconstruct the real upstream cell, never override it with a 50³ box.
    const nodes: Node[] = [
      { id: 'imp', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'library', librarySource: 'crystal', value: 'oxides/SiO2-Quartz-alpha.cif' } },
      { id: 'box', type: 'box', position: { x: 100, y: 0 }, data: { inputMode: 'cell' } },
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'imp', target: 'box', targetHandle: 'in' }];
    const code = generatePythonCode(nodes, edges, 'minimal');
    // Pulls the real cell from the upstream box and rebuilds it — no hardcoded 50.
    expect(code).toContain('ap.Box_dim2Cell(');
    expect(code).toMatch(/cell_\d+\[0\]/);
    expect(code).not.toMatch(/Cell2Box_dim\(\[\s*50\b/);
  });

  it('box fit mode can keep original positions (center=False)', () => {
    const nodes: Node[] = [
      { id: 'org', type: 'organic', position: { x: 0, y: 0 }, data: { smiles: 'CCO', forcefield: 'gaff-2.11' } },
      { id: 'box', type: 'box', position: { x: 100, y: 0 }, data: { inputMode: 'fit', padding: 10, centerMol: false } },
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'org', target: 'box', targetHandle: 'in' }];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain('center=False');                // keep original coords, same box size
  });

  it('generates a frozen dummy-mineral path for the Dummy FF', () => {
    const nodes: Node[] = [
      { id: 'struct-1', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'MnO.cif' } },
      { id: 'ff-1', type: 'forcefield', position: { x: 100, y: 0 },
        data: { forcefield: 'dummy', dummyMetalSite: 'Alo', dummyChargeScale: 0.5 } },
      { id: 'sim-1', type: 'simulate', position: { x: 200, y: 0 }, data: { simType: 'nvt' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'struct-1', target: 'ff-1', targetHandle: 'in' },
      { id: 'e2', source: 'ff-1', target: 'sim-1', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    // Forcefield node assigns dummy params
    expect(code).toContain("ap.assign_dummy_mineral_params(");
    expect(code).toContain("metal_site='Alo'");
    expect(code).toContain("charge_mode='pauling'");
    expect(code).toContain("lj_mode='shannon'");                     // default: Shannon r_min LJ (UFF-only)
    expect(code).toMatch(/assign_dummy_mineral_params\([^)]*Box=/);  // coordination for O charges
    // Simulate node detects the dummy framework, builds the bond-free top, and freezes
    expect(code).toContain("_dummy_frame = [a for a in");
    expect(code).toContain("ap.write_dummy_system_top(");
    expect(code).toContain("system.setParticleMass(_fi, 0.0)");
    expect(code).toContain("_defines = []");  // dummy branch must set _defines for chaining/output
  });

  it('forcefield charges-only: assignTypes=false emits assign_types=False', () => {
    const base: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'pyrophyllite.pdb' } },
    ];
    const edge: Edge[] = [{ id: 'e1', source: 's', target: 'ff', targetHandle: 'in' }];
    // minff, types ON (default) -> no assign_types arg
    const onMinff = generatePythonCode(
      [...base, { id: 'ff', type: 'forcefield', position: { x: 1, y: 0 }, data: { forcefield: 'minff' } }],
      edge, 'minimal');
    expect(onMinff).toContain('ap.minff(');
    expect(onMinff).not.toContain('assign_types=False');
    // minff, types OFF -> charges only
    const offMinff = generatePythonCode(
      [...base, { id: 'ff', type: 'forcefield', position: { x: 1, y: 0 }, data: { forcefield: 'minff', assignTypes: false } }],
      edge, 'minimal');
    expect(offMinff).toContain('ap.minff(');
    expect(offMinff).toContain('assign_types=False');
    // clayff, types OFF -> charges only
    const offClayff = generatePythonCode(
      [...base, { id: 'ff', type: 'forcefield', position: { x: 1, y: 0 }, data: { forcefield: 'clayff', assignTypes: false } }],
      edge, 'minimal');
    expect(offClayff).toContain('ap.clayff(');
    expect(offClayff).toContain('assign_types=False');
    // dummy, types OFF -> charges only
    const offDummy = generatePythonCode(
      [...base, { id: 'ff', type: 'forcefield', position: { x: 1, y: 0 }, data: { forcefield: 'dummy', assignTypes: false } }],
      edge, 'minimal');
    expect(offDummy).toContain('ap.assign_dummy_mineral_params(');
    expect(offDummy).toContain('assign_types=False');
    // dummy, types ON (default) -> no assign_types arg
    const onDummy = generatePythonCode(
      [...base, { id: 'ff', type: 'forcefield', position: { x: 1, y: 0 }, data: { forcefield: 'dummy' } }],
      edge, 'minimal');
    expect(onDummy).toContain('ap.assign_dummy_mineral_params(');
    expect(onDummy).not.toContain('assign_types=False');
  });

  it('names consecutive simulation outputs by type: EM_1, NVT_1, NPT_1', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'pyrophyllite.pdb' } },
      { id: 'ff', type: 'forcefield', position: { x: 1, y: 0 }, data: { forcefield: 'minff' } },
      { id: 'em', type: 'simulate', position: { x: 2, y: 0 }, data: { simType: 'minimize' } },
      { id: 'nvt', type: 'simulate', position: { x: 3, y: 0 }, data: { simType: 'nvt' } },
      { id: 'npt', type: 'simulate', position: { x: 4, y: 0 }, data: { simType: 'npt' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 's', target: 'ff', targetHandle: 'in' },
      { id: 'e2', source: 'ff', target: 'em', targetHandle: 'in' },
      { id: 'e3', source: 'em', target: 'nvt', targetHandle: 'in' },
      { id: 'e4', source: 'nvt', target: 'npt', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    // type-based trajectory/coords/result names, in execution order
    expect(code).toContain("'EM_1.pdb'");
    expect(code).toContain("'NVT_1.pdb'");
    expect(code).toContain("'NPT_1.pdb'");
    expect(code).toContain('"EM_1.top"');     // first node builds the topology
    expect(code).toContain('"NVT_1.gro"');    // chained nodes write their own coords
    expect(code).toContain('"NVT_1.top"');    // ...and a self-contained copy of the topology
    expect(code).toContain('"EM_1_final.pdb"');
    // old index-based names are gone
    expect(code).not.toContain('traj_2.pdb');
    expect(code).not.toContain('sim_input.top');
    expect(code).not.toContain('result_2.pdb');
  });

  it('loads inorganic-library materials: crystal via load_crystal, preset via UC_conf', () => {
    const crystal: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 },
        data: { source: 'library', librarySource: 'crystal', value: 'oxides/MnO-Manganosite.cif' } },
    ];
    let code = generatePythonCode(crystal, [], 'minimal');
    expect(code).toContain("ap.load_crystal('oxides/MnO-Manganosite.cif')");

    const preset: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 },
        data: { source: 'library', librarySource: 'preset', value: 'Pyrophyllite_GII_0.0.pdb' } },
    ];
    code = generatePythonCode(preset, [], 'minimal');
    expect(code).toContain("ap.import_auto(f'UC_conf/Pyrophyllite_GII_0.0.pdb')");
  });

  it('blocks NPT for a frozen dummy mineral', () => {
    const nodes: Node[] = [
      { id: 'struct-1', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'MnO.cif' } },
      { id: 'ff-1', type: 'forcefield', position: { x: 100, y: 0 }, data: { forcefield: 'dummy' } },
      { id: 'sim-1', type: 'simulate', position: { x: 200, y: 0 }, data: { simType: 'npt' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'struct-1', target: 'ff-1', targetHandle: 'in' },
      { id: 'e2', source: 'ff-1', target: 'sim-1', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain("support EM/NVT only");
  });

  it('generates mixed system logic for merge node when organic node is upstream', () => {
    const nodes: Node[] = [
      {
        id: 'org-1',
        type: 'organic',
        position: { x: 0, y: 0 },
        data: { smiles: 'CCO', forcefield: 'gaff-2.11' }
      },
      {
        id: 'clay-1',
        type: 'structure',
        position: { x: 0, y: 100 },
        data: { source: 'preset', value: 'pyrophyllite.pdb' }
      },
      {
        id: 'merge-1',
        type: 'merge',
        position: { x: 100, y: 50 },
        data: { typeMode: 'molid', minDistance: 2.0 }
      }
    ];
    
    const edges: Edge[] = [
      { id: 'e1', source: 'org-1', target: 'merge-1', targetHandle: 'inA' },
      { id: 'e2', source: 'clay-1', target: 'merge-1', targetHandle: 'inB' }
    ];
    
    const code = generatePythonCode(nodes, edges, 'minimal');

    // The spatial Merge node guards against itp-bearing (organic) inputs and
    // redirects topology merges to the 'Add' node; mineral-only inputs go
    // through ap.merge.
    expect(code).toContain("if hasattr(organic_atoms_0, 'itp') or hasattr(structure_atoms_1, 'itp'):");
    expect(code).toContain("please use the 'Add' node instead.");
    expect(code).toContain("merged_2 = ap.merge(organic_atoms_0, structure_atoms_1, organic_box_0, type_mode='molid', min_distance=2)");
  });

  it('generates mixed system logic for export node', () => {
    const nodes: Node[] = [
      {
        id: 'org-1',
        type: 'organic',
        position: { x: 0, y: 0 },
        data: { smiles: 'CCO', forcefield: 'gaff-2.11' }
      },
      {
        id: 'export-1',
        type: 'export',
        position: { x: 100, y: 0 },
        data: { outputName: 'mixed_sys', structureFormat: 'pdb', topologyFormat: 'itp' }
      }
    ];

    const edges: Edge[] = [
      { id: 'e1', source: 'org-1', target: 'export-1', targetHandle: 'in' }
    ];

    const code = generatePythonCode(nodes, edges, 'minimal');

    // Structure is written unconditionally; GROMACS topology writes a full,
    // self-contained .top via write_merged_top (organics #included) plus a
    // modular .itp for the inorganic part.
    expect(code).toContain("ap.write_pdb(list(organic_atoms_0), organic_box_0, 'mixed_sys.pdb', write_conect=False, write_element=True)");
    expect(code).toContain("from atomipy.classify import classify_atom as _classify");
    expect(code).toContain("ap.write_merged_top(list(organic_atoms_0), _exp_itp,");
    expect(code).toContain("'mixed_sys.top'");
    expect(code).toContain("ap.write_itp(_inorg,");
  });

  it('generates join_and_reorder logic for add node', () => {
    const nodes: Node[] = [
      { id: 'org-1', type: 'organic', position: { x: 0, y: 0 }, data: { smiles: 'CCO', forcefield: 'gaff-2.11' } },
      { id: 'clay-1', type: 'structure', position: { x: 0, y: 100 }, data: { source: 'preset', value: 'pyrophyllite.pdb' } },
      { id: 'add-1', type: 'add', position: { x: 100, y: 50 }, data: { reorder: true } }
    ];
    
    const edges: Edge[] = [
      { id: 'e1', source: 'org-1', target: 'add-1', targetHandle: 'in' },
      { id: 'e2', source: 'clay-1', target: 'add-1', targetHandle: 'in' }
    ];
    
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain("ap.join_and_reorder(*_list_branches)");
  });

  it('replicates an organic as nx*ny*nz molecules and preserves its .itp', () => {
    const nodes: Node[] = [
      { id: 'org-1', type: 'organic', position: { x: 0, y: 0 }, data: { smiles: 'CCO', forcefield: 'gaff-2.11' } },
      { id: 'rep-1', type: 'replicate', position: { x: 100, y: 0 }, data: { x: 2, y: 2, z: 1 } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'org-1', target: 'rep-1', targetHandle: 'in' },
    ];

    const code = generatePythonCode(nodes, edges, 'minimal');

    // Topology-carrying input -> distinct molids (so [ molecules ] count = 2*2*1)
    expect(code).toMatch(/_repl_has_itp = getattr\(\w+, 'itp', None\) is not None/);
    expect(code).toContain("keep_molid=(False if _repl_has_itp else True)");
    // .itp is re-attached to the replicated output (otherwise it'd be dropped)
    expect(code).toMatch(/if _repl_has_itp: \w+\.itp = \w+\.itp/);
    // default (all axes "same") -> organic auto-separates, inorganic stays one molecule
    expect(code).toContain("keep_molid=(False if _repl_has_itp else True)");
  });

  it('replicates clay layers: continuous in x,y but separate molecules in z', () => {
    const nodes: Node[] = [
      { id: 'clay-1', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'pyrophyllite.pdb' } },
      { id: 'rep-1', type: 'replicate', position: { x: 100, y: 0 },
        data: { x: 2, y: 2, z: 3, sameMoleculeX: true, sameMoleculeY: true, sameMoleculeZ: false } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'clay-1', target: 'rep-1', targetHandle: 'in' },
    ];

    const code = generatePythonCode(nodes, edges, 'minimal');

    // X and Y are "same molecule" (one continuous layer); Z is "separate".
    expect(code).toContain("replicate=[2, 1, 1], keep_molid=(False if _repl_has_itp else True)");
    expect(code).toContain("replicate=[1, 2, 1], keep_molid=(False if _repl_has_itp else True)");
    expect(code).toContain("replicate=[1, 1, 3], keep_molid=False");
    // Separate axis (Z) must be applied AFTER the same axes (X, Y) so molids stay contiguous.
    expect(code.indexOf("replicate=[1, 1, 3]")).toBeGreaterThan(code.indexOf("replicate=[2, 1, 1]"));
    expect(code.indexOf("replicate=[1, 1, 3]")).toBeGreaterThan(code.indexOf("replicate=[1, 2, 1]"));
  });

  it('topology editor attaches a [molecules] override that export forwards', () => {
    const nodes: Node[] = [
      { id: 'org-1', type: 'organic', position: { x: 0, y: 0 }, data: { smiles: 'CCO', forcefield: 'gaff-2.11' } },
      { id: 'topo-1', type: 'topology', position: { x: 100, y: 0 },
        data: { molecules: [{ name: 'organic', count: '3' }, { name: 'SOL', count: '196' }, { name: '', count: '' }] } },
      { id: 'exp-1', type: 'export', position: { x: 200, y: 0 },
        data: { outputName: 'sys', structureFormat: 'pdb', topologyFormat: 'itp' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'org-1', target: 'topo-1', targetHandle: 'in' },
      { id: 'e2', source: 'topo-1', target: 'exp-1', targetHandle: 'in' },
    ];

    const code = generatePythonCode(nodes, edges, 'minimal');

    // Editor rows -> explicit override (blank rows dropped); export forwards it.
    expect(code).toContain("._mol_counts_override = [('organic', 3), ('SOL', 196)]");
    expect(code).toContain("mol_counts_override=getattr(");
    // The node emits the detected sequence so the editor can auto-populate.
    expect(code).toContain("print('__MOLSEQ__topo-1=");
    expect(code).toContain("ap.get_mol_sequence_typed(");
  });
});

describe('graphExecution — review-fix regressions', () => {
  const struct: Node = {
    id: 's', type: 'structure', position: { x: 0, y: 0 },
    data: { source: 'upload', filename: 'x.pdb', path: 'uploads/default_session/x.pdb' },
  };
  const edgeTo = (target: string): Edge => ({ id: `e-${target}`, source: 's', target, targetHandle: 'in' });

  it('analysis "occupancy" mode calls ap.occupancy_atom (not the non-existent ap.occupancy)', () => {
    const nodes: Node[] = [struct,
      { id: 'a', type: 'analysis', position: { x: 100, y: 0 },
        data: { mode: 'occupancy', occupancyRmax: 1.5, occupancyOutputBase: 'occ' } }];
    const code = generatePythonCode(nodes, [edgeTo('a')], 'minimal');
    expect(code).toContain('ap.occupancy_atom(');
    expect(code).toContain('rmax=1.5');
    expect(code).not.toMatch(/ap\.occupancy\(/);   // the crashing call must be gone
  });

  it('analysis "cn" mode guards against an empty result (no ZeroDivisionError)', () => {
    const nodes: Node[] = [struct,
      { id: 'a', type: 'analysis', position: { x: 100, y: 0 },
        data: { mode: 'cn', atomTypeA: 'OW', cutoff: 3.4, cnOutputBase: 'cn' } }];
    const code = generatePythonCode(nodes, [edgeTo('a')], 'minimal');
    expect(code).toContain('ap.coordination_number(');
    expect(code).toContain('if cn_data:');                 // empty-list guard present
    expect(code).not.toMatch(/mean=\{sum\(cn_data\)\/len\(cn_data\)/);  // old unguarded f-string gone
  });

  it('analysis "distortion" mode emits ap.tetrahedral_rotation with the knobs + pools over frames', () => {
    const nodes: Node[] = [struct,
      { id: 'a', type: 'analysis', position: { x: 100, y: 0 },
        data: { mode: 'distortion', distAxis: 'z', distBondCutoff: 1.9, distTetTetCutoff: 3.6,
                distAlignTol: 0.5, distOutputBase: 'distort', distPlot: 'alpha' } }];
    const code = generatePythonCode(nodes, [edgeTo('a')], 'minimal');
    expect(code).toContain('ap.tetrahedral_rotation(');
    expect(code).toContain("sheet_axis='z'");
    expect(code).toContain('bond_cutoff=1.9');
    expect(code).toContain('tet_tet_cutoff=3.6');
    expect(code).toContain('align_tol=0.5');
    expect(code).toContain('for _datoms, _dbox in _frames:');   // per-frame, pools over a trajectory
    expect(code).toContain("open('distort.dat'");               // ASCII summary
    expect(code).toContain("open('distort_perframe.dat'");      // per-frame series
    expect(code).toContain('__PLOT_a__:');                       // default alpha plot to a connected plotter
    expect(code).not.toContain('tet_types=');                    // no explicit types -> engine default set
  });

  it('analysis "distortion" mode passes custom tetrahedral types when set', () => {
    const nodes: Node[] = [struct,
      { id: 'a', type: 'analysis', position: { x: 100, y: 0 },
        data: { mode: 'distortion', distTetTypes: 'Sit, Alt' } }];
    const code = generatePythonCode(nodes, [edgeTo('a')], 'minimal');
    expect(code).toContain("tet_types=['Sit', 'Alt']");
  });

  it('xrd node emits the __XRD_DATA_ marker at runtime (not the broken __PLOT_DATA__)', () => {
    const nodes: Node[] = [struct, { id: 'x', type: 'xrd', position: { x: 100, y: 0 }, data: {} }];
    const code = generatePythonCode(nodes, [edgeTo('x')], 'minimal');
    expect(code).toContain('__XRD_DATA_x__:');
    expect(code).not.toContain('__PLOT_DATA__');
  });

  it('xrd node forwards the profile to a connected Data Plotter via __PLOT_<id>__', () => {
    const nodes: Node[] = [struct,
      { id: 'x', type: 'xrd', position: { x: 100, y: 0 }, data: {} },
      { id: 'p', type: 'plot', position: { x: 200, y: 0 }, data: {} }];
    const edges: Edge[] = [edgeTo('x'), { id: 'e-xp', source: 'x', target: 'p', targetHandle: 'in' }];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain('__XRD_DATA_x__:');        // own inline plot still fed
    expect(code).toContain('__PLOT_p__:');            // profile streamed to the plotter
    expect(code).toContain("'xLabel': '2θ (degrees)'");
  });

  it('xrd node emits no __PLOT_ marker when no plotter is connected', () => {
    const nodes: Node[] = [struct, { id: 'x', type: 'xrd', position: { x: 100, y: 0 }, data: {} }];
    const code = generatePythonCode(nodes, [edgeTo('x')], 'minimal');
    expect(code).not.toMatch(/__PLOT_[^_]/);
  });

  it('xrd node requests the labeled peak list and includes it in the marker', () => {
    const nodes: Node[] = [struct, { id: 'x', type: 'xrd', position: { x: 100, y: 0 }, data: {} }];
    const code = generatePythonCode(nodes, [edgeTo('x')], 'minimal');
    expect(code).toContain('return_peaks=True');
    expect(code).toContain('_xrd_tt, _xrd_I, _xrd_peaks = ap.xrd(');
    expect(code).toContain("'peaks': _xrd_peaks");
  });

  it('xrd node reads the 2θ range from twoThetaMin/twoThetaMax (not the dead thetaMin keys)', () => {
    const nodes: Node[] = [struct,
      { id: 'x', type: 'xrd', position: { x: 100, y: 0 }, data: { twoThetaMin: 7, twoThetaMax: 70 } }];
    const code = generatePythonCode(nodes, [edgeTo('x')], 'minimal');
    expect(code).toContain('two_theta_range=(7, 70)');
  });

  it('xrd node wires broadening, preferred orientation, B-factor, lorentzian and neutral atoms', () => {
    const nodes: Node[] = [struct,
      { id: 'x', type: 'xrd', position: { x: 100, y: 0 }, data: {
        angleStep: 0.05, fwhm00l: 1.3, fwhmhk0: 0.4, fwhmhkl: 0.6,
        bAll: 0.8, lorentzianFactor: 0.7, neutralAtoms: true,
        pref: 0.5, prefH: 0, prefK: 0, prefL: 1 } }];
    const code = generatePythonCode(nodes, [edgeTo('x')], 'minimal');
    expect(code).toContain('angle_step=0.05');
    expect(code).toContain('fwhm_00l=1.3');
    expect(code).toContain('fwhm_hk0=0.4');
    expect(code).toContain('fwhm_hkl=0.6');
    expect(code).toContain('b_all=0.8');
    expect(code).toContain('lorentzian_factor=0.7');
    expect(code).toContain('neutral_atoms=True');
    expect(code).toContain('pref=0.5');
    expect(code).toContain('preferred_orientation=(0, 0, 1)');
  });

  it('ions node with neutralize computes the count from the net charge', () => {
    const nodes: Node[] = [struct,
      { id: 'i', type: 'ions', position: { x: 100, y: 0 }, data: {
        method: 'random', ionType: 'Ca', count: 7, neutralize: true } }];
    const code = generatePythonCode(nodes, [edgeTo('i')], 'minimal');
    expect(code).toMatch(/(_n_ions_\d+), _ = ap\.neutralizing_ions\(list\(\w+\), 'Ca'\)/);
    const n = code.match(/(_n_ions_\d+), _ = ap\.neutralizing_ions/)![1];
    // the computed count feeds both placement paths; the stale manual count is ignored
    expect(code).toContain(`'Ca', 'Ca', ${n}, min_distance=`);
    expect(code).toContain(`num_ions=${n},`);
    expect(code).not.toContain('num_ions=7');
  });

  it('ions node without neutralize keeps the explicit count', () => {
    const nodes: Node[] = [struct,
      { id: 'i', type: 'ions', position: { x: 100, y: 0 }, data: { method: 'random', ionType: 'Na', count: 7 } }];
    const code = generatePythonCode(nodes, [edgeTo('i')], 'minimal');
    expect(code).not.toContain('neutralizing_ions');
    expect(code).toContain('num_ions=7,');
  });

  it('xrd node defaults the supercell to (1, 1, 1) and passes a custom replication', () => {
    const def = generatePythonCode(
      [struct, { id: 'x', type: 'xrd', position: { x: 100, y: 0 }, data: {} }], [edgeTo('x')], 'minimal');
    expect(def).toContain('supercell=(1, 1, 1)');
    const sc = generatePythonCode(
      [struct, { id: 'x', type: 'xrd', position: { x: 100, y: 0 }, data: { superX: 2, superY: 2, superZ: 1 } }],
      [edgeTo('x')], 'minimal');
    expect(sc).toContain('supercell=(2, 2, 1)');
  });

  it('stats node emits a parseable __PLOT_ marker at runtime (not the broken __PLOT_DATA__)', () => {
    const nodes: Node[] = [struct, { id: 'st', type: 'stats', position: { x: 100, y: 0 }, data: {} }];
    const code = generatePythonCode(nodes, [edgeTo('st')], 'minimal');
    expect(code).toMatch(/__PLOT_[^_]/);        // __PLOT_<target>__ , not __PLOT_DATA__
    expect(code).not.toContain('__PLOT_DATA__');
  });

  it('these markers are omitted from the strict script', () => {
    const nodes: Node[] = [struct, { id: 'x', type: 'xrd', position: { x: 100, y: 0 }, data: {} }];
    const code = generatePythonCode(nodes, [edgeTo('x')], 'strict');
    expect(code).not.toContain('__XRD_DATA_');
  });

  it('plot node with no streaming upstream reads its named file (default output.log)', () => {
    const code = generatePythonCode(
      [struct, { id: 'p', type: 'plot', position: { x: 100, y: 0 }, data: {} }],
      [edgeTo('p')], 'minimal');
    expect(code).toContain('_pf = "output.log"');
    expect(code).toContain('__PLOT_p__:');
    expect(code).toContain('_os.path.isfile(_pf)');
  });

  it('plot node honours a custom fileName', () => {
    const code = generatePythonCode(
      [struct, { id: 'p', type: 'plot', position: { x: 100, y: 0 }, data: { fileName: 'energy.log' } }],
      [edgeTo('p')], 'minimal');
    expect(code).toContain('_pf = "energy.log"');
  });

  it('plot node fed by a streaming emitter does NOT read a file (live data wins)', () => {
    const code = generatePythonCode(
      [struct,
       { id: 'an', type: 'analysis', position: { x: 100, y: 0 }, data: {} },
       { id: 'p', type: 'plot', position: { x: 200, y: 0 }, data: {} }],
      [edgeTo('an'), { id: 'e-an-p', source: 'an', target: 'p', targetHandle: 'in' }], 'minimal');
    expect(code).toContain('fed live by a connected node');
    expect(code).not.toContain('_pf = "output.log"');
  });

  it('OpenMM simulate streams live thermo points (__PLOTPT_) to a connected plot', () => {
    const code = generatePythonCode(
      [struct,
       { id: 'sim', type: 'simulate', position: { x: 100, y: 0 }, data: { engine: 'openmm', simType: 'nvt', thermoPlots: ['potential', 'temperature'] } },
       { id: 'p', type: 'plot', position: { x: 200, y: 0 }, data: {} }],
      [edgeTo('sim'), { id: 'e-sim-p', source: 'sim', target: 'p', targetHandle: 'in' }], 'minimal');
    expect(code).toContain('_LivePlotStream');
    expect(code).toContain('__PLOTPT_p__:');
  });

  it('no live thermo stream without a connected plot node', () => {
    const code = generatePythonCode(
      [struct, { id: 'sim', type: 'simulate', position: { x: 100, y: 0 }, data: { engine: 'openmm', simType: 'nvt', thermoPlots: ['potential'] } }],
      [edgeTo('sim')], 'minimal');
    expect(code).not.toContain('_LivePlotStream');
  });

  it('OpenMM simulate: dcd format adds a DCDReporter, xtc adds an XTCReporter', () => {
    const dcd = generatePythonCode(
      [struct, { id: 'sim', type: 'simulate', position: { x: 100, y: 0 }, data: { engine: 'openmm', simType: 'nvt', trajFormat: 'dcd' } }],
      [edgeTo('sim')], 'minimal');
    expect(dcd).toContain('app.DCDReporter(');
    expect(dcd).toContain('.dcd');
    const xtc = generatePythonCode(
      [struct, { id: 'sim', type: 'simulate', position: { x: 100, y: 0 }, data: { engine: 'openmm', simType: 'nvt', trajFormat: 'xtc' } }],
      [edgeTo('sim')], 'minimal');
    expect(xtc).toContain('app.XTCReporter(');
  });

  it('GROMACS simulate: xtc/trr format converts via _gmx.trjconv', () => {
    const code = generatePythonCode(
      [struct, { id: 'sim', type: 'simulate', position: { x: 100, y: 0 }, data: { engine: 'gromacs', simType: 'nvt', trajFormat: 'trr' } }],
      [edgeTo('sim')], 'minimal');
    expect(code).toContain('_gmx.trjconv(');
    expect(code).toContain('.trr');
  });

  it('trajectory extract mode saves a single (clamped) frame as the structure', () => {
    const code = generatePythonCode(
      [{ id: 'tr', type: 'trajectory', position: { x: 0, y: 0 },
         data: { mode: 'import', trajPath: 'uploads/default_session/t.dcd', trajName: 't.dcd', extractMode: true, frameIndex: 5 } }],
      [], 'minimal');
    expect(code).toContain('_uframes[_fi]');           // one frame becomes the structure
    expect(code).toContain('min(max(0, 5)');           // frame index clamped to range
  });

  it('uploaded .xtc trajectory + topology flows into analysis via import_traj(top=)', () => {
    const nodes: Node[] = [
      { id: 'tr', type: 'trajectory', position: { x: 0, y: 0 },
        data: { mode: 'import', trajPath: 'uploads/default_session/t.xtc', trajName: 't.xtc',
                topPath: 'uploads/default_session/c.gro', topName: 'c.gro' } },
      { id: 'an', type: 'analysis', position: { x: 100, y: 0 }, data: { mode: 'msd', atomTypeA: 'OW' } },
    ];
    const edges: Edge[] = [{ id: 'e', source: 'tr', target: 'an', targetHandle: 'in' }];
    const code = generatePythonCode(nodes, edges, 'minimal');
    // both the trajectory node's own load and the downstream analysis pass top=
    expect(code).toContain("ap.import_traj('uploads/default_session/t.xtc', top='uploads/default_session/c.gro')");
    expect(code).toContain('ap.msd(_frames');   // analysis runs over the imported frames
  });
});

describe('graphExecution — organic lazy parametrization', () => {
  it('an uploaded organic imports coords-only via embed_organic(is_file=True)', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 },
        data: { source: 'organic', inputMode: 'file', uploadedFilePath: 'uploads/default_session/lig.mol2' } },
    ];
    const code = generatePythonCode(nodes, [], 'minimal');
    expect(code).toContain("ap.embed_organic('uploads/default_session/lig.mol2', basename='organic', is_file=True)");
    expect(code).not.toContain('ap.parametrize_organic');
  });

  it('a Forcefield node parametrizes a coords-only organic from its stashed SMILES source', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'organic', smiles: 'CCO' } },
      { id: 'ff', type: 'forcefield', position: { x: 100, y: 0 }, data: { forcefield: 'gaff', chargeMethod: 'am1bcc' } },
    ];
    const edges: Edge[] = [{ id: 'e', source: 's', target: 'ff', targetHandle: 'in' }];
    const code = generatePythonCode(nodes, edges, 'minimal');
    // import is coords-only; the FF node does the acpype parametrization from _organic_src
    expect(code).toContain("ap.embed_organic('CCO', basename='organic', is_file=False)");
    expect(code).toContain("getattr(structure_atoms_0, '_organic_src', None) is not None");
    expect(code).toContain('ap.parametrize_organic_gaff(_osrc');
    expect(code).toContain("charge_method='am1bcc'");
  });

  it('Simulate guards against an organic with no force field', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'organic', smiles: 'CCO' } },
      { id: 'sim', type: 'simulate', position: { x: 100, y: 0 }, data: { engine: 'openmm', simType: 'nvt' } },
    ];
    const edges: Edge[] = [{ id: 'e', source: 's', target: 'sim', targetHandle: 'in' }];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain("getattr(structure_atoms_0, '_organic_src', None) is not None and getattr(structure_atoms_0, 'itp', None) is None");
    expect(code).toContain('has no force field');
  });

  it('Export guards a topology export of an unparametrized organic, but allows coords-only export', () => {
    const withTop = generatePythonCode(
      [{ id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'organic', smiles: 'CCO' } },
       { id: 'x', type: 'export', position: { x: 100, y: 0 }, data: { outputName: 'lig', structureFormat: 'pdb', topologyFormat: 'itp' } }],
      [{ id: 'e', source: 's', target: 'x', targetHandle: 'in' }], 'minimal');
    expect(withTop).toContain('Cannot export a topology for organic');

    const coordsOnly = generatePythonCode(
      [{ id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'organic', smiles: 'CCO' } },
       { id: 'x', type: 'export', position: { x: 100, y: 0 }, data: { outputName: 'lig', structureFormat: 'pdb', topologyFormat: 'none' } }],
      [{ id: 'e', source: 's', target: 'x', targetHandle: 'in' }], 'minimal');
    expect(coordsOnly).not.toContain('Cannot export a topology for organic');
  });

  it('nucleic node emits build_nucleic with the core duplex args and normalises the box', () => {
    const nodes: Node[] = [
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 0 },
        data: { sequence: 'GCGAATTCGC', kind: 'dna', form: '', doubleStranded: true, periodic: false, phosphate5: false } },
    ];
    const code = generatePythonCode(nodes, [], 'minimal');
    expect(code).toContain("ap.build_nucleic('GCGAATTCGC', kind='dna', double_stranded=True, periodic=False, phosphate5=False)");
    // Box returned by build_nucleic is normalised the same way as structure imports.
    expect(code).toContain('ap.Cell2Box_dim(');
    // Auto form (blank) must NOT emit a form= kwarg.
    expect(code).not.toContain("form=''");
  });

  it('nucleic node sanitises the sequence (uppercases, drops non-RNA letters) and passes form + advanced opts', () => {
    const nodes: Node[] = [
      { id: 'rna', type: 'nucleic', position: { x: 0, y: 0 },
        data: { sequence: ' gcg aauu cgc 123 ', kind: 'rna', form: 'A', doubleStranded: false, periodic: true,
                phosphate5: true, turns: '2', rise: '2.81', padding: '12' } },
    ];
    const code = generatePythonCode(nodes, [], 'minimal');
    // whitespace/digits removed, lowercased -> uppercased, kept as a contiguous RNA string
    expect(code).toContain("ap.build_nucleic('GCGAAUUCGC', kind='rna', form='A', double_stranded=False, periodic=True, phosphate5=True");
    expect(code).toContain('turns=2');
    expect(code).toContain('rise=2.81');
    expect(code).toContain('padding=12');
  });

  it('nucleic node strips a stray T from an RNA sequence (T not in the RNA alphabet)', () => {
    const nodes: Node[] = [
      { id: 'rna', type: 'nucleic', position: { x: 0, y: 0 },
        data: { sequence: 'GCGTAUUC', kind: 'rna' } },
    ];
    const code = generatePythonCode(nodes, [], 'minimal');
    expect(code).toContain("ap.build_nucleic('GCGAUUC', kind='rna'");
  });

  it('exporting a standalone DNA system emits the OL24 write_nucleic_gmx path + bundles the ff', () => {
    const nodes: Node[] = [
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 0 }, data: { sequence: 'GCGAATTCGC', kind: 'dna' } },
      { id: 'exp', type: 'export', position: { x: 200, y: 0 }, data: { outputName: 'dna_sys', structureFormat: 'pdb', topologyFormat: 'itp' } },
    ];
    const code = generatePythonCode(nodes, [{ id: 'e', source: 'dna', target: 'exp', targetHandle: 'in' }], 'minimal');
    expect(code).toContain("_nuc_atoms = [a for a in");
    expect(code).toContain("ap.write_nucleic_gmx(");
    expect(code).toContain("amber14sb_OL24.ff");
    // no upstream Solvent node -> water=None (no broken water #include)
    expect(code).toContain("periodic=None, water=None)");
    // mixed DNA+mineral is handled by the _nuc_mixed merged-topology branch
    expect(code).toContain("_nuc_mixed = bool(_nuc_atoms) and bool(_non_nuc)");
    expect(code).toContain("if _nuc_mixed:");
  });

  it('a Solvent node upstream of a DNA export maps to an OL24-supported water #include', () => {
    const nodes: Node[] = [
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 0 }, data: { sequence: 'GCGAATTCGC', kind: 'dna' } },
      { id: 'sol', type: 'solvent', position: { x: 100, y: 0 }, data: { waterModel: 'tip3p' } },
      { id: 'exp', type: 'export', position: { x: 200, y: 0 }, data: { outputName: 'dna_sys', structureFormat: 'gro', topologyFormat: 'itp' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'dna', target: 'sol', targetHandle: 'in' },
      { id: 'e2', source: 'sol', target: 'exp', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain("water='tip3p')");
  });

  it('simulating a dry DNA with the GROMACS engine writes the OL24 topology and skips stage_minff', () => {
    const nodes: Node[] = [
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 0 }, data: { sequence: 'GCGAATTCGC', kind: 'dna' } },
      { id: 'sim', type: 'simulate', position: { x: 200, y: 0 }, data: { engine: 'gromacs', simType: 'minimize' } },
    ];
    const code = generatePythonCode(nodes, [{ id: 'e', source: 'dna', target: 'sim', targetHandle: 'in' }], 'minimal');
    expect(code).toContain("_nuc_dry = bool(_nuc_atoms)");
    expect(code).toContain("ap.write_nucleic_gmx(");
    // stage_minff must be skipped for the self-contained dry OL24 topology
    expect(code).toContain("if not _nuc_dry:");
    // DNA + mineral is handled by the _nuc_mixed merged-topology branch (Phase 4)
    expect(code).toContain("_nuc_mixed = bool(_nuc_atoms) and bool(_non_nuc_sim)");
  });

  it('simulating a SOLVATED DNA merges OL24 + min.ff water/ions via write_merged_top(nucleic=)', () => {
    const nodes: Node[] = [
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 0 }, data: { sequence: 'GCGAATTCGC', kind: 'dna' } },
      { id: 'sol', type: 'solvent', position: { x: 100, y: 0 }, data: { waterModel: 'spce' } },
      { id: 'ions', type: 'ions', position: { x: 150, y: 0 }, data: { ion: 'Na', ionCount: 18 } },
      { id: 'sim', type: 'simulate', position: { x: 200, y: 0 }, data: { engine: 'gromacs', simType: 'minimize' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'dna', target: 'sol', targetHandle: 'in' },
      { id: 'e2', source: 'sol', target: 'ions', targetHandle: 'in' },
      { id: 'e3', source: 'ions', target: 'sim', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain("_nuc_solv = bool(_nuc_atoms)");
    expect(code).toContain("write_nucleic_merge_files as _wnmf");
    // [ molecules ] auto-derived from nucleic=_nuc since 312c08d; the nucleic call takes no mol_counts_override
    expect(code).toContain("ion_model='SPCE_HFE_LM', nucleic=_nuc)");
    expect(code).toContain("water_model='spce'");
    // solvated path reconstructs DNA from the OL24 rows and still stages min.ff
    expect(code).toContain("for _o, _r in _nuc['rows']:");
  });

  it('simulating DNA with the OpenMM engine is guarded with a switch-to-GROMACS error', () => {
    const nodes: Node[] = [
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 0 }, data: { sequence: 'GCGAATTCGC', kind: 'dna' } },
      { id: 'sim', type: 'simulate', position: { x: 200, y: 0 }, data: { engine: 'openmm', simType: 'minimize' } },
    ];
    const code = generatePythonCode(nodes, [{ id: 'e', source: 'dna', target: 'sim', targetHandle: 'in' }], 'minimal');
    expect(code).toContain("Switch the Simulate node's engine to GROMACS");
  });

  // ---- Phase 4: DNA/RNA + mineral in one merged topology ----
  // Graph: structure(pyrophyllite) -> ff(minff) \
  //                                               add -> simulate/export
  //                        nucleic(dna) ---------/
  it('simulating DNA + MINFF mineral emits the _nuc_mixed merged-topology branch', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'pyrophyllite.pdb' } },
      { id: 'ff', type: 'forcefield', position: { x: 100, y: 0 }, data: { forcefield: 'minff' } },
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 100 }, data: { sequence: 'GCGAATTCGC', kind: 'dna' } },
      { id: 'add', type: 'add', position: { x: 200, y: 50 }, data: {} },
      { id: 'sim', type: 'simulate', position: { x: 300, y: 50 }, data: { engine: 'gromacs', simType: 'minimize' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 's', target: 'ff', targetHandle: 'in' },
      { id: 'e2', source: 'ff', target: 'add', targetHandle: 'in' },
      { id: 'e3', source: 'dna', target: 'add', targetHandle: 'in' },
      { id: 'e4', source: 'add', target: 'sim', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain("_nuc_mixed = bool(_nuc_atoms) and bool(_non_nuc_sim)");
    expect(code).toContain("if _nuc_mixed:");
    // mineral itp built from the non-nucleic atoms, DNA rebuilt from OL24 rows
    expect(code).toContain("ap.merge_top({'atoms': _min_only, 'itp': None");
    expect(code).toContain("_wnmf(_dna_only, '.'");
    // mineral FIRST, then DNA chains, then water, then ions
    expect(code).toContain("_all = list(_min_only) + _dnar + _wat + _ion");
    // one merged .top carrying both the mineral itp and nucleic=
    expect(code).toContain("ap.write_merged_top(_all, _mitp");
    expect(code).toContain("mineral_ff='minff'");
    expect(code).toContain("nucleic=_nuc");
  });

  it('exporting DNA + MINFF mineral emits a single merged .top and bundles min.ff', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'pyrophyllite.pdb' } },
      { id: 'ff', type: 'forcefield', position: { x: 100, y: 0 }, data: { forcefield: 'minff' } },
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 100 }, data: { sequence: 'GCGAATTCGC', kind: 'dna' } },
      { id: 'add', type: 'add', position: { x: 200, y: 50 }, data: {} },
      { id: 'exp', type: 'export', position: { x: 300, y: 50 }, data: { outputName: 'dna_min', structureFormat: 'gro', topologyFormat: 'itp' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 's', target: 'ff', targetHandle: 'in' },
      { id: 'e2', source: 'ff', target: 'add', targetHandle: 'in' },
      { id: 'e3', source: 'dna', target: 'add', targetHandle: 'in' },
      { id: 'e4', source: 'add', target: 'exp', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain("_nuc_mixed = bool(_nuc_atoms) and bool(_non_nuc)");
    expect(code).toContain("if _nuc_mixed:");
    expect(code).toContain("ap.write_merged_top(_all, _mitp");
    expect(code).toContain("nucleic=_nuc");
    expect(code).toContain("mineral_ff='minff'");
    // bundle min.ff next to the .top for a self-contained download
    expect(code).toContain("_gmxexp.stage_minff('.', defines=[])");
  });

  it('exporting DNA + CLAYFF mineral selects the clayff macro', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'pyrophyllite.pdb' } },
      { id: 'ff', type: 'forcefield', position: { x: 100, y: 0 }, data: { forcefield: 'clayff' } },
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 100 }, data: { sequence: 'GCGAATTCGC', kind: 'dna' } },
      { id: 'add', type: 'add', position: { x: 200, y: 50 }, data: {} },
      { id: 'exp', type: 'export', position: { x: 300, y: 50 }, data: { outputName: 'dna_clay', structureFormat: 'gro', topologyFormat: 'itp' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 's', target: 'ff', targetHandle: 'in' },
      { id: 'e2', source: 'ff', target: 'add', targetHandle: 'in' },
      { id: 'e3', source: 'dna', target: 'add', targetHandle: 'in' },
      { id: 'e4', source: 'add', target: 'exp', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain("if _nuc_mixed:");
    expect(code).toContain("mineral_ff='clayff'");
  });

  // ---- Transform node: Rotate Box (rigidly rotate the whole system) ----
  it('Transform node "rotate_box" rotates the whole system, atoms and box, via ap.rotate_system', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'pyrophyllite.pdb' } },
      { id: 'cf', type: 'coordFrame', position: { x: 100, y: 0 }, data: { mode: 'rotate_box', rbx: 90, rby: 0, rbz: 45 } },
    ];
    const code = generatePythonCode(nodes, [{ id: 'e', source: 's', target: 'cf', targetHandle: 'in' }], 'minimal');
    // atoms AND the box come back from rotate_system (the box is reoriented, not copied)
    const m = code.match(/(\w+), (\w+) = ap\.rotate_system\((\w+), (\w+), \[90, 0, 45\]\)/);
    expect(m).not.toBeNull();
    const [, , outBox, , inBox] = m!;
    expect(code).not.toContain(`${outBox} = ${inBox}\n`);
  });

  // ---- Order-agnostic ions: replace solvent (genion-style) when the box is already solvated ----
  it('Ions node (random) emits the order-agnostic ionize_into_solvent branch', () => {
    const nodes: Node[] = [
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 0 }, data: { sequence: 'GCGAATTCGC', kind: 'dna' } },
      { id: 'sol', type: 'solvent', position: { x: 100, y: 0 }, data: { waterModel: 'spce' } },
      { id: 'ions', type: 'ions', position: { x: 200, y: 0 }, data: { method: 'random', ionType: 'Na', count: 18 } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'dna', target: 'sol', targetHandle: 'in' },
      { id: 'e2', source: 'sol', target: 'ions', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    // when solvent is present at runtime, replace water with ions instead of void placement
    expect(code).toContain("_ions_box_full =");
    expect(code).toContain("ap.ionize_into_solvent(");
    // void placement remains as the else-branch fallback
    expect(code).toContain("ap.ionize('Na'");
  });

  it('surface/bulk ion placement keeps void placement (no solvent replacement)', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'pyrophyllite.pdb' } },
      { id: 'ions', type: 'ions', position: { x: 200, y: 0 }, data: { method: 'random', ionType: 'Na', count: 4, placement: 'surface' } },
    ];
    const code = generatePythonCode(nodes, [{ id: 'e', source: 's', target: 'ions', targetHandle: 'in' }], 'minimal');
    expect(code).toContain("_ions_box_full = False");
  });

  // ---- EM->NVT carry-forward keeps the merged-topology atom order for nucleic systems ----
  it('solvated DNA Simulate builds _carry_atoms for a correct stage hand-off', () => {
    const nodes: Node[] = [
      { id: 'dna', type: 'nucleic', position: { x: 0, y: 0 }, data: { sequence: 'GCGAATTCGC', kind: 'dna' } },
      { id: 'sol', type: 'solvent', position: { x: 100, y: 0 }, data: { waterModel: 'spce' } },
      { id: 'ions', type: 'ions', position: { x: 150, y: 0 }, data: { method: 'random', ionType: 'Na', count: 18 } },
      { id: 'sim', type: 'simulate', position: { x: 200, y: 0 }, data: { engine: 'gromacs', simType: 'minimize' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'dna', target: 'sol', targetHandle: 'in' },
      { id: 'e2', source: 'sol', target: 'ions', targetHandle: 'in' },
      { id: 'e3', source: 'ions', target: 'sim', targetHandle: 'in' },
    ];
    const code = generatePythonCode(nodes, edges, 'minimal');
    expect(code).toContain("_carry_atoms = None");
    expect(code).toContain("_carry_atoms = [dict(_o) for _o, _r in _nuc['rows']]");
    // carry-forward prefers _carry_atoms over a positional copy of the pre-EM list
    expect(code).toContain("_out_atoms = _carry_atoms if ('_carry_atoms' in dir() and _carry_atoms is not None) else");
  });

  // ---- Edit node: platelet (auto hexagonal mineral particle by Miller edge planes) ----
  it('Edit node platelet shape emits ap.build_platelet with edges/radius/mirror', () => {
    const nodes: Node[] = [
      { id: 's', type: 'structure', position: { x: 0, y: 0 }, data: { source: 'preset', value: 'pyrophyllite.pdb' } },
      { id: 'cut', type: 'edit', position: { x: 200, y: 0 }, data: {
        mode: 'millerCut', cutShape: 'platelet',
        cutPlanes: [ { h: 0, k: 1, l: 0 }, { h: 1, k: 1, l: 0 }, { h: 1, k: -1, l: 0 } ],
        plateletRadius: 25, plateletMirror: true, plateletVacuum: 15, plateletReplicateAuto: true, cutWholeMolecules: true,
      } },
    ];
    const code = generatePythonCode(nodes, [{ id: 'e', source: 's', target: 'cut', targetHandle: 'in' }], 'minimal');
    expect(code).toContain("ap.build_platelet(");
    expect(code).toContain("[(0, 1, 0), (1, 1, 0), (1, -1, 0)]");
    expect(code).toContain("radius=25");
    expect(code).toContain("mirror=True");
    expect(code).toContain("whole_molecules=True");
    expect(code).toContain("replicate='auto'");
    expect(code).toContain("vacuum=15");
  });
});
