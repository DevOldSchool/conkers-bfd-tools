const iconPaths: Record<string, string> = {
  bone: '<path d="M7 12 12 7C9 2 16 0 17 5c5-1 6 6 1 6l-1-.2L11 17c2 5-5 7-5 2-5 1-6-6-1-6Z"/>',
  rig: '<circle cx="12" cy="5" r="3"/><path d="M12 8v5m-8 2v-3h16v3"/><circle cx="4" cy="18" r="3"/><circle cx="20" cy="18" r="3"/>',
  pen: '<path d="M4 20l4-1L21 6l-4-4L4 15l-1 5Z"/><path d="m14 5 4 4M12 20h9"/>',
  saved: '<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z"/>',
  saveAdd:
    '<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z"/><path d="M12 6v7m-3.5-3.5h7"/>',
  export: '<path d="M12 3v12m-5-5 5 5 5-5M3 15v6h18v-6"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M3 15v6h18v-6"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1"/>',
  trash: '<path d="M3 6h18M9 5V3h6v2m4 1-1 15H6L5 6m5 4v7m4-7v7"/>',
  mark: '<path d="M8 3H4v18h4m8-18h4v18h-4M7 12h10"/>',
  eyeOff:
    '<path d="m3 3 18 18M9 5A12 12 0 0 1 22 12a16 16 0 0 1-3 4m-4 2Q7 21 2 12q1-3 4-5M10 10a3 3 0 0 0 4 4"/>',
  alpha:
    '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 3v18M3 12h18"/><path fill="currentColor" d="M4 4h8v8H4ZM12 12h8v8h-8Z"/>',
  stack: '<path d="m12 2 10 5-10 5L2 7l10-5ZM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  logo: '<path fill="currentColor" stroke="none" d="m12 1 9.6 5.4-4.1 2.4L8 3.3zm-6 3.5 9.5 5.4-3.5 2L2.4 6.5zm-4.1 4 9 5.1V23l-9-5.2z"/><path fill="currentColor" opacity=".65" stroke="none" d="m13 13.6 3.7-2.1v4l2-1.1v-4L22 8.5v9.3L13 23Z"/>',
  gallery:
    '<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
  cube: '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10"/>',
  split:
    '<rect x="2.6" y="4" width="18.8" height="16" rx="2.4"/><path d="M12 4v16"/>',
  wipe: '<path d="M12 2v20M9 5H4a2 2 0 0 0-2 2v10c0 1 1 2 2 2h5M15 5h5a2 2 0 0 1 2 2v10c0 1-1 2-2 2h-5M5 12h4m-2-2 2 2-2 2m12-2h-4m2-2-2 2 2 2"/>',
  compare:
    '<rect x="2" y="4" width="8" height="16" rx="1.5"/><rect x="14" y="4" width="8" height="16" rx="1.5"/>',
  folder:
    '<path d="M3 17V5a1.6 1.6 0 0 1 1.6-1.6H10l2.5 3h6C20 6.4 21 7 21 9M3 18l2.7-7.5H23l-3 8.2A2 2 0 0 1 18 20H5a2 2 0 0 1-2-2Z"/>',
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 1.5V4m0 16v2.5M1.5 12H4m16 0h2.5M4.5 4.5l1.8 1.8m11.4 11.4 1.8 1.8m0-15-1.8 1.8M6.3 17.7l-1.8 1.8"/>',
  moon: '<path d="M21.4 14A9.5 9.5 0 1 1 10 2.6 7.8 7.8 0 0 0 21.4 14Z"/>',
  key: '<rect x="2" y="5" width="20" height="14" rx="2.4"/><path d="M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15.4h8"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3.2 3.2 0 1 1 5 2.6c-1.2.7-2 1.2-2 2.4m0 3h.01"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.1"/><path d="m16 16 5 5"/>',
  star: '<path d="m12 2.2 3 6.3 6.9 1-5 4.9 1.2 6.9-6.1-3.2-6.1 3.2 1.2-6.9-5-4.9 6.9-1z"/>',
  filter:
    '<path d="M3 7h3m4 0h11M3 17h11m4 0h3"/><circle cx="8" cy="7" r="2.3"/><circle cx="16" cy="17" r="2.3"/>',
  reset: '<path d="M4 5v5h5M4 10a8.4 8.4 0 1 1 1 7"/>',
  parts: '<path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  expand: '<path d="M3.5 10V4h6M14 4h6.5v6m0 4v6H14m-4 0H3.5v-6"/>',
  shrink: '<path d="M4 10h6V4m4 0v6h6M4 14h6v6m4 0v-6h6"/>',
  camera:
    '<path d="M3 9a2 2 0 0 1 2-2h3l2-3h4l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="4"/>',
  orbit:
    '<ellipse cx="12" cy="12" rx="11" ry="4.6" transform="rotate(-32 12 12)"/><circle cx="12" cy="12" r="6.8"/><circle cx="20" cy="5" r="1.6" fill="currentColor"/>',
  pan: '<path d="M7 12V5.6a1.6 1.6 0 1 1 3.2 0V10 3.6a1.6 1.6 0 1 1 3.2 0V10 5a1.6 1.6 0 1 1 3.2 0v6-3a1.6 1.6 0 1 1 3.2 0v6c0 5-2.4 8-7 8h-1C8 22 6 19 4 15.7L2.3 13c-1-2 1.5-3.4 2.9-1.9l1.8 2Z"/>',
  grid: '<path d="m6.5 4-5 16h21l-5-16ZM4.5 10h15M3 15h18M10 4 8 20m6-16 2 16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4"/><rect x="7.5" y="8" width="9" height="8" rx="1"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  close: '<path d="M6 6l12 12M6 18 18 6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  arrow: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
  play: '<path d="M7 4.5 19 12 7 19.5Z" fill="currentColor"/>',
  pause: '<path d="M7 5h3v14H7zm7 0h3v14h-3z" fill="currentColor"/>',
  next: '<path d="M6 5l10 7-10 7ZM19 5v14"/>',
  prev: '<path d="M18 5 8 12l10 7ZM5 5v14"/>',
  loop: '<path d="m15 2 4 4-4 4m4-4H7c-2.8 0-4 1.8-4 5m6 11-4-4 4-4m-4 4h12c2.8 0 4-1.8 4-5"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4M7 12h10"/>',
  wire: '<path d="M12 2 2 20h20ZM7 11h10l-5 9Z"/>',
  half: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor" stroke="none"/>',
  image:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.7"/><path d="m4 18 5-5 3 3 5-6 4 4"/>',
  eye: '<path d="M2 12Q12-2 22 12 12 26 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  link: '<path d="M9 15l6-6m-4-2 2-2a4.2 4.2 0 1 1 6 6l-2 2m-4 4-2 2a4.2 4.2 0 1 1-6-6l2-2"/>',
  swap: '<path d="M3 8h17l-4-4M21 16H4l4 4"/>',
  target:
    '<circle cx="12" cy="12" r="7.5"/><path d="M12 1v5m0 12v5m-11-11h5m12 0h5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  mouse: '<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 6v4"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  palette:
    '<path d="M12 2A10 10 0 1 0 12 22c2 0 2-2 1-3s0-3 2-3h3a4 4 0 0 0 4-4A10 10 0 0 0 12 2Z"/><path d="M6 12h.1M8 7.5h.1M13 6h.1M17 9h.1" stroke-width="3"/>',
  shield: '<path d="m12 2 9 4v6c0 4-5 9-9 10-4-1-9-6-9-10V6ZM8 12l3 3 5-6"/>',
};
function viewerIcon(name: string, size = 18, className = "") {
  return (
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" class="viewerIcon ' +
    className +
    '" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
    iconPaths[name] +
    "</svg>"
  );
}

export { viewerIcon };
