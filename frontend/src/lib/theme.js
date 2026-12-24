export const PRESETS = {
  leones: { label: "Leones Crimson (host club + NERM)", primary: "#b3121b", highlight: "#f2c14e", dark: "#1c1012", green: "#2e7454", background: "#faf6f2" },
  forest: { label: "NERM Forest", primary: "#2e7454", highlight: "#e9b949", dark: "#13231b", green: "#2e7454", background: "#f5f7f3" },
  earth: { label: "African Earth", primary: "#b5532f", highlight: "#e0a526", dark: "#3a2312", green: "#3b6e44", background: "#faf7f2" },
  monsoon: { label: "Monsoon Teal", primary: "#0f766e", highlight: "#f59e0b", dark: "#0b1f24", green: "#15803d", background: "#f3f7f7" },
  dusk: { label: "Hill Dusk", primary: "#9d174d", highlight: "#fb923c", dark: "#1e1b2e", green: "#3f6212", background: "#f8f5f8" },
};

const hsl = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
};

export function resolveTheme(s = {}) {
  const base = PRESETS[s.theme_preset] || PRESETS.leones;
  const pick = (k) => (s.theme_preset === "custom" && /^#[0-9a-f]{6}$/i.test(s[`theme_${k}`] || "") ? s[`theme_${k}`] : base[k]);
  return { primary: pick("primary"), highlight: pick("highlight"), dark: pick("dark"), green: pick("green"), background: pick("background") };
}

export function applyTheme(s) {
  const t = resolveTheme(s);
  const root = document.documentElement.style;
  const [h, sat, l] = hsl(t.primary);
  const [bh, bs, bl] = hsl(t.background);
  root.setProperty("--primary", `${h} ${sat}% ${l}%`);
  root.setProperty("--ring", `${h} ${sat}% ${l}%`);
  root.setProperty("--chart-1", `${h} ${sat}% ${l}%`);
  root.setProperty("--accent", `${h} ${Math.min(sat, 80)}% 96%`);
  root.setProperty("--accent-foreground", `${h} ${sat}% ${Math.max(l - 18, 15)}%`);
  root.setProperty("--background", `${bh} ${bs}% ${bl}%`);
  root.setProperty("--terracotta", t.primary);
  root.setProperty("--ochre", t.primary);
  root.setProperty("--mustard", t.highlight);
  root.setProperty("--chocolate", t.dark);
  root.setProperty("--forest", t.green);
  root.setProperty("--olive", t.green);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.dark);
}
