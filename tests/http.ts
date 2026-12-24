import http from 'node:http';

interface Options {
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  body?: string;
}

/** Sends a request to a local port. Unlike `fetch`, it can send any Host and Origin header. */
export function request(port: number, { method = 'GET', path = '/', headers, body }: Options = {}) {
  return new Promise<{
    status: number | undefined;
    headers: http.IncomingHttpHeaders;
    body: string;
  }>((resolve, reject) => {
    // Asks the server to keep the connection. Otherwise, a server that answers before it has read
    // the whole body closes it while the rest is still on its way.
    const agent = new http.Agent({ keepAlive: true });
    const outgoing = http.request(
      { host: '127.0.0.1', port, method, path, headers, agent },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (text += chunk));
        response.on('end', () => {
          resolve({ status: response.statusCode, headers: response.headers, body: text });
          agent.destroy();
        });
        response.on('error', reject);
      }
    );
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

/** Submits a form the way a browser does. */
export function submit(
  port: number,
  path: string,
  fields: Record<string, string>,
  headers: Record<string, string>
) {
  return request(port, {
    method: 'POST',
    path,
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(fields).toString()
  });
}
