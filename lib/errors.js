/** A safe, user-facing failure raised by backup and restore operations. */
export class BackupError extends Error {
  /**
   * @param {string} code - stable machine-readable failure code.
   * @param {string} message - diagnostic safe to show in the UI.
   * @param {Record<string, unknown>} [details] - optional non-secret context.
   */
  constructor(code, message, details) {
    super(message)
    this.name = 'BackupError'
    this.code = code
    if (details !== undefined) this.details = details
  }
}
