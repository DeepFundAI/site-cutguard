// Built-in realistic defective CAD samples (real ASCII DXF & SVG sources parsed live by the engine).

const BRACKET_STEEL_DXF = [
  '0', 'SECTION', '2', 'HEADER',
  '9', '$ACADVER', '1', 'AC1015',
  '9', '$INSUNITS', '70', '4',
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  // Outer rounded bracket: bottom split with collinear partial overlap (0->90 & 25->120) + 0.30mm right gap + bulge corner
  '0', 'LINE', '8', 'OUTER', '10', '0', '20', '0', '11', '90', '21', '0',
  '0', 'LINE', '8', 'OUTER', '10', '25', '20', '0', '11', '120', '21', '0',
  // Exact reversed duplicate on bottom edge
  '0', 'LINE', '8', 'OUTER', '10', '90', '20', '0', '11', '0', '21', '0',
  // Right edge with 0.30mm micro-gap at bottom-right (120, 0.30) -> (120, 62)
  '0', 'LINE', '8', 'OUTER', '10', '120', '20', '0.30', '11', '120', '21', '62',
  // Top-right corner fillet via LWPOLYLINE with bulge + top edge to (8, 70)
  '0', 'LWPOLYLINE', '8', 'OUTER', '90', '3', '70', '0',
  '10', '120', '20', '62', '42', '0.41421356',
  '10', '112', '20', '70', '42', '0',
  '10', '8', '20', '70', '42', '0',
  // Collinear partial overlap on top edge (75,70 -> 15,70)
  '0', 'LINE', '8', 'OUTER', '10', '75', '20', '70', '11', '15', '21', '70',
  // Top-left fillet + left edge with 0.28mm micro-gap near (0, 0.28)
  '0', 'LWPOLYLINE', '8', 'OUTER', '90', '3', '70', '0',
  '10', '8', '20', '70', '42', '0.41421356',
  '10', '0', '20', '62', '42', '0',
  '10', '0', '20', '0.28', '42', '0',
  // 3 micro-sliver noise segments (< 0.05 mm)
  '0', 'LINE', '8', 'NOISE', '10', '60', '20', '35', '11', '60.02', '21', '35.01',
  '0', 'LINE', '8', 'NOISE', '10', '12', '20', '12', '11', '12.015', '21', '12',
  '0', 'LINE', '8', 'NOISE', '10', '108', '20', '58', '11', '108', '21', '58.025',
  // 4 mounting holes (1 intentionally duplicated on top of itself)
  '0', 'CIRCLE', '8', 'HOLES', '10', '14', '20', '14', '40', '4.5',
  '0', 'CIRCLE', '8', 'HOLES', '10', '14', '20', '14', '40', '4.5',
  '0', 'CIRCLE', '8', 'HOLES', '10', '106', '20', '14', '40', '4.5',
  '0', 'CIRCLE', '8', 'HOLES', '10', '14', '20', '56', '40', '4.5',
  '0', 'CIRCLE', '8', 'HOLES', '10', '106', '20', '56', '40', '4.5',
  // Center weight-relief window (closed LWPOLYLINE)
  '0', 'LWPOLYLINE', '8', 'SLOTS', '90', '4', '70', '1',
  '10', '36', '20', '22', '10', '84', '20', '22', '10', '84', '20', '48', '10', '36', '20', '48',
  // Intentional real 28mm open relief cut (46,11)->(74,11), stays flagged open
  '0', 'LINE', '8', 'RELIEF', '10', '46', '20', '11', '11', '74', '21', '11',
  // Smooth decorative/cable-routing B-spline (discretized into R12 polyline)
  '0', 'SPLINE', '8', 'ETCH', '70', '0', '71', '3',
  '10', '34', '20', '58', '10', '50', '20', '64', '10', '70', '20', '52', '10', '86', '20', '58',
  '0', 'ENDSEC', '0', 'EOF'
].join('\n');

const ENCLOSURE_PANEL_DXF = [
  '0', 'SECTION', '2', 'HEADER',
  '9', '$ACADVER', '1', 'AC1015',
  '9', '$INSUNITS', '70', '4',
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  // Exploded 160x100 faceplate perimeter (8 disconnected LINE pieces + 2 overlaps + 0.22mm gap)
  '0', 'LINE', '8', 'PANEL', '10', '0', '20', '0', '11', '80', '21', '0',
  '0', 'LINE', '8', 'PANEL', '10', '80', '20', '0', '11', '160', '21', '0',
  '0', 'LINE', '8', 'PANEL', '10', '40', '20', '0', '11', '120', '21', '0',
  '0', 'LINE', '8', 'PANEL', '10', '160', '20', '0', '11', '160', '21', '50',
  '0', 'LINE', '8', 'PANEL', '10', '160', '20', '50.22', '11', '160', '21', '100',
  '0', 'LINE', '8', 'PANEL', '10', '160', '20', '100', '11', '80', '21', '100',
  '0', 'LINE', '8', 'PANEL', '10', '80', '20', '100', '11', '0', '21', '100',
  '0', 'LINE', '8', 'PANEL', '10', '0', '20', '100', '11', '0', '21', '50',
  '0', 'LINE', '8', 'PANEL', '10', '0', '20', '50', '11', '0', '21', '0.20',
  // Exploded LCD display cutout (4 lines + 1 exact duplicate)
  '0', 'LINE', '8', 'LCD', '10', '24', '20', '34', '11', '104', '21', '34',
  '0', 'LINE', '8', 'LCD', '10', '104', '20', '34', '11', '104', '21', '80',
  '0', 'LINE', '8', 'LCD', '10', '104', '20', '80', '11', '24', '21', '80',
  '0', 'LINE', '8', 'LCD', '10', '24', '20', '80', '11', '24', '21', '34',
  '0', 'LINE', '8', 'LCD', '10', '24', '20', '80', '11', '104', '21', '80',
  // Rotary encoder & button cutouts (with 3 duplicated screw holes)
  '0', 'CIRCLE', '8', 'HOLES', '10', '132', '20', '66', '40', '9',
  '0', 'CIRCLE', '8', 'HOLES', '10', '132', '20', '36', '40', '6',
  '0', 'CIRCLE', '8', 'MOUNT', '10', '10', '20', '10', '40', '2.2',
  '0', 'CIRCLE', '8', 'MOUNT', '10', '10', '20', '10', '40', '2.2',
  '0', 'CIRCLE', '8', 'MOUNT', '10', '150', '20', '10', '40', '2.2',
  '0', 'CIRCLE', '8', 'MOUNT', '10', '150', '20', '10', '40', '2.2',
  '0', 'CIRCLE', '8', 'MOUNT', '10', '10', '20', '90', '40', '2.2',
  '0', 'CIRCLE', '8', 'MOUNT', '10', '150', '20', '90', '40', '2.2',
  '0', 'CIRCLE', '8', 'MOUNT', '10', '150', '20', '90', '40', '2.2',
  // Micro-slivers
  '0', 'LINE', '8', 'NOISE', '10', '50', '20', '15', '11', '50.03', '21', '15',
  '0', 'LINE', '8', 'NOISE', '10', '95', '20', '15', '11', '95', '21', '15.02',
  '0', 'ENDSEC', '0', 'EOF'
].join('\n');

const SIGN_STENCIL_SVG = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<svg xmlns="http://www.w3.org/2000/svg" width="180mm" height="90mm" viewBox="0 0 180 90">',
  '  <g id="badge" transform="translate(5 5)">',
  '    <path d="M 12 0 L 158 0 A 12 12 0 0 1 170 12 L 170 68 A 12 12 0 0 1 158 80 L 12 80 A 12 12 0 0 1 0 68 L 0 12.28" fill="none" stroke="#000" />',
  '    <path d="M 0 12 A 12 12 0 0 1 12 0" fill="none" stroke="#000" />',
  '    <line x1="30" y1="0" x2="140" y2="0" stroke="#000" />',
  '    <line x1="20" y1="80" x2="150" y2="80" stroke="#000" />',
  '    <circle cx="14" cy="40" r="4" fill="none" stroke="#000" />',
  '    <circle cx="14" cy="40" r="4" fill="none" stroke="#000" />',
  '    <circle cx="156" cy="40" r="4" fill="none" stroke="#000" />',
  '    <path d="M40 24 L72 24 L72 56 L40 56 L40 24.30" fill="none" stroke="#000" />',
  '    <path d="M90 56 C90 22 132 22 132 56 Z" fill="none" stroke="#000" />',
  '    <line x1="80" y1="15" x2="80.02" y2="15" stroke="#000" />',
  '  </g>',
  '</svg>'
].join('\n');

export const BUILTIN_SAMPLES = Object.freeze([
  {
    id: 'bracket',
    fileName: 'bracket-steel.dxf',
    label: 'Steel Bracket (.dxf)',
    presetId: 'fiber_steel_2mm',
    summary: 'Collinear partial overlaps, 0.30mm micro-gaps, 3 slivers, duplicate hole, spline + 28mm open relief cut.',
    content: BRACKET_STEEL_DXF
  },
  {
    id: 'enclosure',
    fileName: 'enclosure-panel.dxf',
    label: 'Enclosure Panel (.dxf)',
    presetId: 'co2_acrylic_3mm',
    summary: 'Exploded perimeter lines, 3 duplicate mount holes, overlapping base edge & 0.22mm micro-gap.',
    content: ENCLOSURE_PANEL_DXF
  },
  {
    id: 'sign',
    fileName: 'sign-stencil.svg',
    label: 'Workshop Sign (.svg)',
    presetId: 'co2_plywood_6mm',
    summary: 'Nested <g transform> curves, overlapping horizontal borders, duplicate hang hole & 0.30mm open paths.',
    content: SIGN_STENCIL_SVG
  }
]);
