import {procurementHandler} from './procurement-http.mjs';

export const previewBranch = 'pilot/session-bound-procurement-http';
export const previewPath = '/api/pilot/procurement';

const hidden = () => new Response(null,{status:404,headers:{'cache-control':'no-store','x-robots-tag':'noindex','referrer-policy':'no-referrer'}});

// Unmounted by design. The Preview integration must supply a verified app-session
// resolver and isolated writer. Vercel authentication is a separate perimeter.
export function previewProcurement({env,origin,resolveVerifiedSession,write}) {
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'preview' ||
      env.VERCEL_TARGET_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== previewBranch ||
      env.ERP_ENABLE_PROCUREMENT_PREVIEW !== '1' || !env.VERCEL_URL ||
      origin !== 'https://'+env.VERCEL_URL || !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin) ||
      typeof resolveVerifiedSession !== 'function' || typeof write !== 'function') return hidden;

  const handler = procurementHandler({origin,resolveVerifiedSession,write});
  return request => {
    const url = new URL(request.url);
    if (url.origin !== origin || url.pathname !== previewPath || url.search) return hidden();
    return handler(request);
  };
}
