import { type NextRequest, NextResponse } from 'next/server';
import { API_URL } from './lib/api-url';
import { addTrace } from './lib/trace-headers';

/**
 * Scripts and styles run only with the nonce of this request. "strict-dynamic" lets a script with the
 * nonce load the others, which is how Next.js loads a page. The drawings use style attributes.
 */
function contentSecurityPolicy(nonce: string): string {
  const isDevelopment = process.env.NODE_ENV === 'development';
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' ${isDevelopment ? `'unsafe-inline'` : `'nonce-${nonce}'`}`,
    `style-src-attr 'unsafe-inline'`,
    `img-src 'self' data:`,
    // Files go straight to the storage.
    `connect-src 'self' ${process.env.STORAGE_ORIGIN ?? ''}`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
  ].join('; ');
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // The browser talks to one address only, so the session cookie is first-party and needs no CORS.
  // Not in next.config.ts, because rewrites there are fixed when the image is built.
  if (pathname.startsWith('/api/')) {
    const headers = new Headers(request.headers);
    addTrace(headers);
    return NextResponse.rewrite(new URL(pathname + search, API_URL), { request: { headers } });
  }

  const policy = contentSecurityPolicy(Buffer.from(crypto.randomUUID()).toString('base64'));
  const headers = new Headers(request.headers);
  // Next.js reads the nonce from here and puts it on its own scripts.
  headers.set('Content-Security-Policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  matcher: ['/api/:path*', '/((?!api/|_next/static|_next/image|.*\\.).*)'],
};
