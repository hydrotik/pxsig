/** The inspector's Runtime section (features.ts): what the story's page said while it rendered. */
import type { Feature } from '../features.ts';

export const INSPECTOR_RUNTIME: Feature[] = [
  {
    id: 'inspector.runtime',
    section: 'inspector',
    title: 'Runtime',
    purpose:
      "What the story's page said while pxsig rendered it, from the check: in the side panel, after Accessibility, a Runtime section with each error (an uncaught exception, an unhandled rejection or a console.error, in the danger tone) and each warning (a console.warn, a React development warning (React (dev)), the main-thread tasks over 50 ms, and a page whose messages could not be read, in the warning tone: alerts), first lines only, and how many more there were than the list keeps. The line above the list follows the runtime gate the check ran with: on enforce the errors fail the check even when the pixels pass, on warn they would, and off it says the gate is off; for an entry the last check skipped it says the messages are from an earlier check. Absent when the page said nothing.",
    states: {},
    interactions: [],
    copy: ['inspector.sections.runtime', 'inspector.runtime'],
    components: ['StatusBadge'],
    files: ['inspector/side/RuntimeSection', 'inspector/side/Side'],
    screens: [
      {
        // The Runtime section is below the side panel's fold. Its heading cannot reach the top
        // here (the panel ends first), and at the panel's end the region buttons sit clipped under
        // the toolbar: scrolled to Pixel Changes instead, so they stay in view, Runtime below them.
        scenario: 'runtime',
        hash: '#inspect=ui-button--primary',
        actions: [{ scroll: { role: 'heading', name: 'Pixel Changes', exact: true } }],
        wait: { text: 'TypeError: Cannot read properties of undefined', exact: true },
      },
      {
        // Scrolled to its heading.
        scenario: 'runtime',
        hash: '#inspect=ui-card--default',
        actions: [{ scroll: { role: 'heading', name: 'Runtime', exact: true } }],
        wait: { text: 'The size prop is deprecated', exact: true },
      },
    ],
  },
];
