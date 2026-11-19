import type { Config } from 'tailwindcss';

/**
 * Global Rules design tokens (D-29):
 * - Brown #3B241B (navigation, headings, main buttons)
 * - Beige #F2E8DA (page background)
 * - Soft white #FFFCF7 (cards)
 * - Light blue #8EC5FF (accents, links, focus; use dark text #24150F on it)
 * - Deep text #24150F
 * - Secondary text #80695B
 * - Pale blue #DCEEFF
 * - Semantic: green / amber / red only for success / warning / error.
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          brown: '#3B241B',
          'brown-hover': '#4E3125',
          beige: '#F2E8DA',
          surface: '#FFFCF7',
          blue: '#8EC5FF',
          'blue-pale': '#DCEEFF',
          text: '#24150F',
          muted: '#80695B',
          border: '#E2D4C3',
          success: '#24845A',
          warning: '#D68A26',
          error: '#C44848',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
    },
  },
  plugins: [],
} satisfies Config;
