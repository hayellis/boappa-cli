/** Authentication failed or no usable login is cached; the user should run `boappa-cli login`. */
export class BoappaAuthError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "BoappaAuthError";
  }
}
