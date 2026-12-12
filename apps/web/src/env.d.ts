interface ImportMetaEnv {
  readonly VITE_FOLKSTEAD_APP_VERSION: string;
  /** The backend origin of a `native-debug` build; unset in every other build. */
  readonly FOLKSTEAD_NATIVE_BACKEND?: string;
}

declare module "virtual:folkstead-changelog" {
  /** Newest first; generated from git by tools/app-version-history.ts when the app is built or served. */
  const releases: ({ version: string; date: string; changes: string[] } & ({ prNumber: number } | { commitSha: string }))[];
  export default releases;
}
