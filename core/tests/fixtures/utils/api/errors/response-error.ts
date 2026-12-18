export class TestApiClientResponseError extends Error {
  readonly name = 'TestApiClientResponseError';

  constructor(request: Request, response: Response, responseText?: string) {
    const { method, url } = request;
    const { pathname } = new URL(url);
    const { status, statusText } = response;

    const message = `
    BigCommerce API returned ${status}
    ${method} '${pathname}' failed with ${status} ${statusText}
    ${responseText}
    `;

    super(message);
  }

  static async create(request: Request, response: Response) {
    try {
      const text = await response.text();

      return new TestApiClientResponseError(request, response, prettyPrintJson(text));
    } catch {
      return new TestApiClientResponseError(request, response);
    }
  }
}

// Error bodies are usually JSON; indent them so they read well in test output.
function prettyPrintJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
