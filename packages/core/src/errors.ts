/** One error type for the engine: machine-readable `code`, Spanish `userMessage`. */
export class EngineError extends Error {
  readonly code: string;
  readonly userMessage: string;
  readonly details?: unknown;

  constructor(code: string, userMessage: string, details?: unknown) {
    super(`${code}: ${userMessage}`);
    this.name = "EngineError";
    this.code = code;
    this.userMessage = userMessage;
    this.details = details;
  }
}
