// Tailwind 3: theme.screens, and extend.screens with a max-only range.
export default {
  theme: {
    screens: { sm: '640px', md: '768px' },
    extend: {
      screens: { '3xl': '1600px', tablet: { max: '1023px' } },
    },
  },
};
