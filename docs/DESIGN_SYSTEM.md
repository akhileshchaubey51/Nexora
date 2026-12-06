# NEXORA CSS, Visual Design & Motion System Documentation

## 1. Architecture (`client/src/styles/`)
- `tokens/`: Primitive 50–950 brand/semantic color scales (`colors.css`), fluid `clamp()` typography (`typography.css`), spacing (`spacing.css`), corner radii (`radius.css`), depth shadows (`shadows.css`), motion timings/easings (`motion.css`), and gradients (`gradients.css`).
- `themes/`: Shared `dark.css` & `light.css` semantic layers plus 5 selectable presets:
  1. `oceanic-emerald.css` (**Default** — Deep Ocean `#092B35`, Primary Emerald `#20BFA9`, Deep Teal `#087F8C`, Soft Mint `#8BE3D0`, Soft Sky `#75CBE0`)
  2. `nordic-blue.css` (Nordic Blue & Ice)
  3. `graphite-mint.css` (Graphite & Electric Mint)
  4. `midnight-coral.css` (Midnight Ocean & Coral)
  5. `warm-sand.css` (Warm Sand & Teal)
- `base/`: Tailwind-safe `@layer base` reset (`reset.css`), typography helpers (`global.css`), WCAG 2.2 AA focus rings, skip links, and `prefers-reduced-motion` overrides (`accessibility.css`).
- `layout/`: Shell, sidebar, navbar, and container-query responsive utilities (`app-layout.css`, `sidebar.css`, `navbar.css`, `responsive.css`).
- `components/`: Buttons, cards, inputs, modals, dropdowns, tooltips, badges, tables, loaders (`nexora-skeleton`, `nexora-dots-loader`, `nexora-wave-loader`), and notifications.
- `modules/`: Scoped `--module-accent` identity tokens for Video (`--mod-video`), Screen Share (`--mod-screenshare`), Chat (`--mod-chat`), Whiteboard (`--mod-whiteboard`), Files (`--mod-files`), AI Assistant (`--mod-ai`), Calendar & Tasks (`--mod-tasks`), Analytics (`--mod-analytics`), Security (`--mod-security`), and Notifications (`--mod-notifications`).
- `effects/` & `animations/`: Glassmorphism, spotlight hover, CSS 3D perspective/flip utilities, noise/grid/aurora backdrop layers, entrance/exit/loader/scroll-driven keyframes.

## 2. Zero-Flash Theme Initialization
`client/index.html` runs a synchronous inline script before React mounts to apply `data-theme="dark|light"` and `data-preset="oceanic-emerald|..."` from `localStorage`, eliminating initial theme flash. Users can switch themes from the topbar palette menu or Settings (`ThemeContext.tsx`), persisting to both `localStorage` and `/api/v1/users/preferences`.
