### Fixed

- **Building the dashboard from a design-system folder without its dependencies installed names
  the fix.** With `PXSIG_DS_SOURCE` set to a folder whose dependencies were never installed, the
  build failed with one Vite error per design-system import (176 on the current design system),
  none of which said to install. The build now checks the folder first and stops with one line:
  the design-system folder (`PXSIG_DS_SOURCE`) has no installed dependencies, run `pnpm install` in
  that folder. Its messages no longer print the folder's path.
