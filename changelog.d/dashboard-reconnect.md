### Fixed

- **The dashboard catches up when its event stream comes back.** After `pxsig serve` restarted, or
  the page's connection dropped and returned, the page kept the data it had while its top bar read
  "Live", kept "Can approve" after the server had lost the dashboard link's session, and could keep
  showing a check as running after it ended. When the stream comes back, the page fetches its data
  again, asks the server again whether it can approve, and, when no project in the workspace is running a
  check at that moment, stops showing one that ended.
- **A run refused for want of the dashboard link turns the page read only.** Measure renders and
  its Cancel, and the React Compiler analysis' Analyse and Skip, refused without the link turn the
  page read only, as a refused approval does, instead of failing with the server's message while
  the page still offered them.
- **A render error shows a message instead of a blank page.** When the dashboard cannot draw a
  report (data it does not expect), it says so and asks to reload the page.
