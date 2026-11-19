/**
 * Shared design tokens (Global Rules, D-29).
 * Replaces purple styling from the supplied mockups while keeping their layout & workflows.
 */
export const DesignTokens = {
  colors: {
    brown: '#3B241B', // navigation, headings, main buttons
    beige: '#F2E8DA', // page background
    surface: '#FFFCF7', // cards
    lightBlue: '#8EC5FF', // accents, links, focus; always use deep text #24150F on it
    deepText: '#24150F',
    secondaryText: '#80695B',
    paleBlue: '#DCEEFF',
    success: '#24845A',
    warning: '#D68A26',
    error: '#C44848',
  },
} as const;
