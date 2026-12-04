// The current (latest) version of each legal document. Must match the newest file in ./docs
// (checked by legal.test.ts). Bump it together with adding the new document file.
export const CURRENT_LEGAL_VERSIONS = { terms: 2, privacy: 2, accessibility: 2, advertisers: 1 } as const;
export type LegalDocName = keyof typeof CURRENT_LEGAL_VERSIONS;
