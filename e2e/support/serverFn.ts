import type { APIResponse, Page } from '@playwright/test';
import { toJSONAsync } from 'seroval';

/**
 * A server function call the browser made. Tests capture a real call rather
 * than hard-coding server function IDs (they're hashes that change whenever
 * the code moves), then replay it with changes.
 */
export interface ServerFnCall {
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** Runs `action` and returns the server function call it makes. */
export async function captureServerFnCall(
  page: Page,
  action: () => Promise<unknown>,
): Promise<ServerFnCall> {
  const request = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().includes('/_serverFn/'),
  );
  await action();
  const captured = await request;
  return {
    url: captured.url(),
    headers: await captured.allHeaders(),
    body: captured.postData() ?? '',
  };
}

/** Encodes server function input the way Start's client does. */
export async function encodeServerFnData(data: unknown): Promise<string> {
  return JSON.stringify(await toJSONAsync({ data }));
}

/**
 * Sends a captured call again from `page`'s browser context (so with its
 * cookies), optionally with other headers or another body.
 */
export async function replayServerFnCall(
  page: Page,
  call: ServerFnCall,
  changes: { headers?: Record<string, string>; body?: string } = {},
): Promise<APIResponse> {
  const headers = { ...call.headers, ...changes.headers };
  // Let the request context compute these for the new body and its cookies
  delete headers['content-length'];
  delete headers.cookie;
  return await page.request.post(call.url, {
    headers,
    data: changes.body ?? call.body,
  });
}
