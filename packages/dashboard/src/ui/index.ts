/**
 * `@ui`: the active UI surface. Re-exports the build-selected adapter (`@ui-adapter`, see
 * vite.config.mjs) under the contract's names, with the plain fallback for any optional component
 * the adapter lacks, plus the contract types and the theme-mode runtime. Views, parts, the
 * inspector and App.tsx import components from here only.
 */
import React from 'react';
import * as selected from '@ui-adapter';
import {
  CONTRACT,
  CONTRACT_VERSION,
  COMPONENT_NAMES,
  ICON_DEFAULTS,
  type ComponentName,
  type ComponentProps,
  type DataTableProps,
  type IconName,
  type UiAdapter,
} from './contract';
import { fallbacks } from './fallbacks';
import { ThemeModeProvider, installTokens, useThemeMode } from './runtime';

export * from './contract';
export { useThemeMode };

/** The adapter module's named exports (`name`, `tokens`, the components). */
const adapter = selected as unknown as UiAdapter;
const missing = COMPONENT_NAMES.filter(
  (n) =>
    CONTRACT[n].required &&
    typeof (adapter as Record<string, unknown>)[n] !== 'function' &&
    typeof (adapter as Record<string, unknown>)[n] !== 'object'
);
if (missing.length)
  throw new Error(
    `[pxsig ui] the "${adapter.name ?? '?'}" adapter does not export the required component(s): ${missing.join(', ')}`
  );
installTokens(adapter.tokens);

/** The adapter's component, else the plain fallback (optional components only). */
function pick<K extends ComponentName>(name: K): React.ComponentType<ComponentProps[K]> {
  return ((adapter as Record<string, unknown>)[name] ??
    (fallbacks as Record<string, unknown>)[name]) as React.ComponentType<ComponentProps[K]>;
}

/**
 * The adapter's component with `pxsig-ui-<name>` added to its `className`, which a contract
 * component puts on its root: how `pxsig dashboard check` finds the regions whose rules an adapter
 * keeps (docs/ui/build-adapter.md, "Region rules"). A badge also takes `pxsig-ui-tone-<tone>`, the
 * tone it was given, which its wash and border may show (R4). Draws nothing.
 */
function marked<K extends 'TopNav' | 'StatGroup' | 'StatusBadge' | 'Badge'>(
  name: K,
  Component: React.ComponentType<ComponentProps[K]> = pick(name)
): React.ComponentType<ComponentProps[K]> {
  const Marked = (props: ComponentProps[K]) => {
    const tone =
      name === 'Badge'
        ? ` pxsig-ui-tone-${(props as ComponentProps['Badge']).tone ?? 'neutral'}`
        : '';
    const mark = `pxsig-ui-${name}${tone}`;
    return React.createElement(Component, {
      ...props,
      className: props.className ? `${props.className} ${mark}` : mark,
    } as ComponentProps[K] & React.Attributes);
  };
  // Named in React's tools and render counts: `Marked(Badge)`, not an anonymous component.
  Marked.displayName = `Marked(${name})`;
  return Marked;
}

const Provider = pick('UiProvider');
/** The app's root: owns theme mode and hands it to the adapter's provider. */
export function UiRoot({ children }: { children: React.ReactNode }) {
  return React.createElement(ThemeModeProvider, {
    render: (mode: 'light' | 'dark') =>
      // The children as createElement's argument: they are the provider's children, not a prop.
      React.createElement(Provider, { mode } as React.ComponentProps<typeof Provider>, children),
  });
}

export const AppShell = pick('AppShell');
export const AppMain = pick('AppMain');
export const TopNav = marked('TopNav');
export const NavList = pick('NavList');
export const NavLink = pick('NavLink');
export const NavEnd = pick('NavEnd');
export const Button = pick('Button');
export const IconButton = pick('IconButton');
export const Card = pick('Card');
export const CardHeader = pick('CardHeader');
export const CardTitle = pick('CardTitle');
export const CardDescription = pick('CardDescription');
export const CardContent = pick('CardContent');
const AdapterStatGroup = marked('StatGroup');
/** Read, not drawn: a 1px box clipped to nothing and out of flow, so nothing around it moves. */
const unseen: React.CSSProperties = {
  position: 'absolute',
  inlineSize: '1px',
  blockSize: '1px',
  padding: 0,
  margin: '-1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'pre',
  border: 0,
};
const gap = React.createElement('span', { style: unseen }, ' ');
/**
 * The adapter's StatGroup, with a space after each value that a unit follows: read, not drawn. The
 * figure and its unit are drawn apart by a margin only, so without it a tile's accessible name runs
 * them together ("1new · of 1"). Done here once, for every adapter and every tile.
 */
export const StatGroup = (props: ComponentProps['StatGroup']) =>
  React.createElement(AdapterStatGroup, {
    ...props,
    items: props.items.map((it) =>
      it.unit == null || it.unit === false || it.unit === ''
        ? it
        : { ...it, value: React.createElement(React.Fragment, null, it.value, gap) }
    ),
  });
export const DataTable = pick('DataTable') as unknown as <T>(
  props: DataTableProps<T>
) => React.ReactElement | null;
/**
 * The side panel's three parts come as a set: the adapter's when it exports all three, else the
 * three fallbacks (a design system's panel can need its own layout around it, since 1.3.0).
 */
const PANEL = ['SidePanelLayout', 'SidePanelMain', 'SidePanel'] as const;
const ownPanel = PANEL.every((n) => (adapter as Record<string, unknown>)[n] != null);
const panelPart = <K extends (typeof PANEL)[number]>(name: K) =>
  (ownPanel ? pick(name) : fallbacks[name]) as React.ComponentType<ComponentProps[K]>;
export const SidePanelLayout = panelPart('SidePanelLayout');
export const SidePanelMain = panelPart('SidePanelMain');
export const SidePanel = panelPart('SidePanel');
export const StatusBadge = marked('StatusBadge');
export const Badge = marked('Badge');
/** The contract version the adapter was written for (its conformance.json; the build defines it). */
declare const __PXSIG_ADAPTER_CONTRACT__: string | undefined;
const adapterContract =
  typeof __PXSIG_ADAPTER_CONTRACT__ === 'string' ? __PXSIG_ADAPTER_CONTRACT__ : CONTRACT_VERSION;
const older = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
};
const AdapterIcon = pick('Icon');
const iconDefaults: Partial<Record<IconName, { since: string; draw: IconName }>> = ICON_DEFAULTS;
/** The adapter's Icon; an icon newer than the adapter's contract is drawn as its default. */
export const Icon = (props: ComponentProps['Icon']) => {
  const d = iconDefaults[props.name];
  return React.createElement(
    AdapterIcon,
    d && older(adapterContract, d.since) ? { ...props, name: d.draw } : props
  );
};
export const Dialog = pick('Dialog');
export const DialogTitle = pick('DialogTitle');
export const DialogDescription = pick('DialogDescription');
/** The adapter's control, or the fallback while disabled on an adapter older than `min`. */
function since<K extends 'Switch' | 'Slider'>(name: K, min: string) {
  const own = pick(name);
  const fallback = fallbacks[name] as React.ComponentType<ComponentProps[K]>;
  const Since = (props: ComponentProps[K]) =>
    React.createElement(props.disabled && older(adapterContract, min) ? fallback : own, props);
  // Named in React's tools and render counts, as `marked` names its components.
  Since.displayName = `Since(${name})`;
  return Since;
}
export const Slider = since('Slider', '1.2.0');
export const Switch = since('Switch', '1.2.0');
export const SegmentedChoice = pick('SegmentedChoice');
export const Toolbar = pick('Toolbar');
export const ToolbarStart = pick('ToolbarStart');
export const ToolbarEnd = pick('ToolbarEnd');
export const ToolbarField = pick('ToolbarField');
export const ToolbarSummary = pick('ToolbarSummary');
export const CopyValue = pick('CopyValue');
export const Kbd = pick('Kbd');
export const Tooltip = pick('Tooltip');
export const Link = pick('Link');
export const Progress = pick('Progress');
export const KeyValueList = pick('KeyValueList');
export const KeyValueItem = pick('KeyValueItem');
export const Alert = pick('Alert');
export const AlertTitle = pick('AlertTitle');
export const AlertDescription = pick('AlertDescription');
export const SearchField = pick('SearchField');
export const TextField = pick('TextField');
export const Select = pick('Select');
export const Chart = pick('Chart');
export const Heatmap = pick('Heatmap');
