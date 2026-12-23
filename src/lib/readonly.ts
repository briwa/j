// Set READONLY=1 in .env, or in the build's environment, for a site without the editor: no
// New, Edit or Sign out, and no edit pages. It only decides what gets built; what keeps such a
// site from being written to is deploying it without the Worker.
export const READONLY = import.meta.env.READONLY === '1';
