/**
 * CanVibe Tailwind CSS design system.
 * Build:  npm run build:css   (writes css/tailwind.css)
 * Watch:  npm run watch:css
 * The CLI scans index.html, 404.html and js/*.js, so classes created in JavaScript are included.
 */
/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './404.html', './js/**/*.js'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Anton', 'Impact', 'sans-serif']
      },
      colors: {
        ink: { 950: '#07070d', 900: '#0b0b14', 800: '#13131f', 700: '#1c1c2b', 600: '#2a2a3d' },
        volt: { 300: '#ddff85', 400: '#c6ff3d', 500: '#a8e600', 700: '#4d6b00' },
        aqua: { 400: '#33ecff', 500: '#00e5ff', 600: '#00b8cc', 700: '#007786' },
        blaze: { 400: '#ff7a45', 500: '#ff5a1f' },
        berry: { 400: '#ff4f8b', 500: '#e0306f', 700: '#b0124a' }
      },
      boxShadow: {
        glow: '0 0 40px -8px rgba(198,255,61,.55)',
        card: '0 10px 30px -12px rgba(0,0,0,.35)'
      },
      keyframes: {
        fadeUp: { '0%': { opacity: 0, transform: 'translateY(12px)' }, '100%': { opacity: 1, transform: 'translateY(0)' } }
      },
      animation: {
        'fade-up': 'fadeUp .45s ease-out both'
      }
    }
  },
  plugins: [require('@tailwindcss/forms')]
};
