### Behaviour changes

- **`pxsig affected` walks a folder under at most four names.** The source walk lists a folder
  reached by more than one name (`real/` and `link -> real`) under each of them. Links that do not
  loop can still give a folder very many names (n levels of two links to the next give the last
  level 2^n), and the walk read the folder under every one. The walk now reads each folder's
  entries in byte order of their names, and a folder reached by more than four names is listed
  under the first four in byte order of their names, so each folder is read at most four times per
  root the walk starts from.
  To update: nothing to do unless a story imports a file through a folder that has more than four
  names; import it through one of the first four in byte order of their names. The folder's own
  name counts as one of the four, so it can be the one left out.
