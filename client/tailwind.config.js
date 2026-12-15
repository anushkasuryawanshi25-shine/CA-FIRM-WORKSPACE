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
        teal: {
          DEFAULT: '#0D9488',
          light: '#CCFBF1',
        },
        canvas: '#F8FAFC',
        surface: '#FFFFFF',
        line: '#E2E8F0',
        success: {
          DEFAULT: '#16A34A',
          soft: '#DCFCE7',
        },
        warning: {
          DEFAULT: '#D97706',
          soft: '#FEF3C7',
        },
        danger: {
          DEFAULT: '#DC2626',
          soft: '#FEE2E2',
        },
      },
      fontFamily: {
        display: ['Manrope', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.05)',
        elevated: '0 10px 25px -5px rgba(15, 23, 42, 0.08)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};
