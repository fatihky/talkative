/*
 * ui/primitives/index.ts — barrel of the app's small presentational
 * atoms (icon button, kbd, meter, segmented
 * control, skeleton, switch), one file each.
 *
 * Business logic:
 * - App chrome imports atoms by name from this single path; a new
 *   primitive is a new file plus an export line here.
 */
export { IconButton } from './icon-button';
export { Kbd } from './kbd';
export { Meter } from './meter';
export { SegmentedControl } from './segmented-control';
export { Skeleton } from './skeleton';
export { Switch } from './switch';
