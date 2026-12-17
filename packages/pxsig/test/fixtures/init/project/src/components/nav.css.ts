// vanilla-extract: the conditions are strings under '@media' and '@container' keys.
export const nav = {
  display: 'grid',
  '@media': {
    'screen and (min-width: 48em)': { display: 'flex' },
  },
  '@container': {
    'sidebar (inline-size > 30rem)': { gap: '1rem' },
  },
};
