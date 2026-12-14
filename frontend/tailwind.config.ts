import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ivory: {
          50: '#FDFCF9',
          100: '#FAF8F3',
          200: '#F3EFE6',
          300: '#E7E0D3',
        },
        charcoal: {
          950: '#111214',
          900: '#18191C',
          800: '#27292E',
          700: '#3D4047',
          500: '#686D76',
          400: '#8F959F',
        },
        bronze: {
          700: '#765B36',
          600: '#947346',
          500: '#AC8A5A',
          100: '#F4EDE2',
        },
        sage: {
          700: '#234C3E',
          600: '#2E6250',
          100: '#E8F1ED',
        },
      },
      fontFamily: {
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        subtle: '0 1px 2px rgba(17, 18, 20, 0.04), 0 8px 24px rgba(17, 18, 20, 0.04)',
        elevated: '0 12px 36px -8px rgba(17, 18, 20, 0.12)',
      },
    },
  },
  plugins: [],
};

export default config;
