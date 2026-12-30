// Which site this is, and whether it still carries the Draft tag.
//
// The development site (GitHub Pages, built from `dev`) always shows the tag. The
// official site (FTP, built from `main` with VITE_CHANNEL=release in
// .github/workflows/deploy.yml) shows it only while RELEASE_IS_DRAFT is true. When the
// numbers have been checked, set it to false and merge dev into main: the official site
// drops the tag and the development site keeps it.
export const RELEASE_IS_DRAFT = true;

export const isRelease = import.meta.env.VITE_CHANNEL === 'release';
export const showDraft = !isRelease || RELEASE_IS_DRAFT;
