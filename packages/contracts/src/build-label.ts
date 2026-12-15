/**
 * "build 92" for CI builds (0.1.92), the plain version otherwise: how the
 * app names a build to the user, in Updates and in Backups after a rollback.
 */
export function buildLabel(version: string): string {
  const build = /^0\.1\.(\d+)$/.exec(version);
  return build ? `build ${build[1]}` : `version ${version}`;
}
