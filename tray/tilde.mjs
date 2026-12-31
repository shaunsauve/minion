// Paths this app shows, stores in its own files, or reads back from its own tables are written with "/" on every platform.
//
// WHY: the config tables (skills/roots.mjs ROOTS), the docs, expandHome() and every test fixture already speak "/". A native-separator
// string therefore round-trips through none of them: on Windows a roots pattern never matched (split on path.sep), and a "~" path came
// back as "~\\.claude\\CLAUDE.md", which expandHome() does not recognise. Windows accepts "/" in fs calls, so nothing is lost by
// normalising at the boundary instead of teaching each caller about both separators.
//
// See also:
//   tray/projects/registry.mjs - the folder registry whose paths are shown through tilde().
//   tray/skills/roots.mjs - expandHome(), the other half of the round trip.
export const slash = (p) => (typeof p === "string" ? p.replace(/\\/g, "/") : p);

// The path with the home folder written as "~", or the path itself (still "/"-separated) when it is not under home.
export const tilde = (p, home) => {
  if (typeof p !== "string") return p;
  const np = slash(p);
  const nh = home ? slash(home).replace(/\/+$/, "") : "";
  if (!nh) return np;
  if (np === nh) return "~";
  if (np.startsWith(nh + "/")) return "~/" + np.slice(nh.length + 1);
  return np;
};

// True when `p` is `dir` or lies under it, whichever separator either side was written with.
export const under = (p, dir) => {
  if (typeof p !== "string" || typeof dir !== "string") return false;
  const np = slash(p), nd = slash(dir).replace(/\/+$/, "");
  return np === nd || np.startsWith(nd + "/");
};
