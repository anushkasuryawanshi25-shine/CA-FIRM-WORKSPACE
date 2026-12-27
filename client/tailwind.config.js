import tailwindcssAnimate from 'tailwindcss-animate';

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#4F46E5',
          hover: '#4338CA',
          foreground: '#FFFFFF',
        },
        navy: {
          DEFAULT: '#0F172A',
          light: '#1E293B',
        },
        darkSurface: {
          DEFAULT: '#111827',
          hover: '#1E293B',
          border: '#334155',
          foreground: '#E2E8F0',
          secondary: '#CBD5E1',
          muted: '#94A3B8',
        },
        sidebar: {
          DEFAULT: '#111827',
          hover: '#1E293B',
          border: '#334155',
          text: '#E2E8F0',
          muted: '#94A3B8',
        },
        teal: {
          DEFAULT: '#0F766E',
          light: '#CCFBF1',
        },
        body: '#334155',
        secondary: '#475569',
        canvas: '#F8FAFC',
        surface: '#FFFFFF',
        line: {
          DEFAULT: '#CBD5E1',
          subtle: '#E2E8F0',
        },
        success: {
          DEFAULT: '#047857',
          soft: '#ECFDF5',
        },
        warning: {
          DEFAULT: '#B45309',
          soft: '#FFFBEB',
        },
        danger: {
          DEFAULT: '#DC2626',
          soft: '#FEF2F2',
        },
        info: {
          DEFAULT: '#2563EB',
          soft: '#EFF6FF',
        },
      },
      fontFamily: {
        display: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.05)',
        elevated: '0 10px 25px -5px rgba(15, 23, 42, 0.1)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};
