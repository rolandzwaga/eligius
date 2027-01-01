/**
 * An error in the configuration, with the JSON path of the offending value,
 * so that the linter does not have to read it from the message.
 */
export class ConfigurationPathError extends Error {
  constructor(
    readonly path: string,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options);
  }
}
