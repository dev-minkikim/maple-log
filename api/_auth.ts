/**
 * api/ 함수들이 함께 쓰는 로그인 확인과 오류 형식.
 *
 * 파일명이 _ 로 시작하면 Vercel 이 함수로 배포하지 않는다.
 * package.json 이 "type": "module" 이므로 불러올 때 확장자까지 적는다: import … from '../_auth.js'
 */

export type ProxyErrorCode =
  | 'BAD_REQUEST'
  | 'NOT_FOUND'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'NOT_CONFIGURED';

export class ProxyError extends Error {
  readonly status: 400 | 401 | 429 | 502 | 503;
  readonly code: ProxyErrorCode;
  constructor(status: 400 | 401 | 429 | 502 | 503, code: ProxyErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Supabase access token 을 검증하고 사용자 id 를 돌려준다. 실패 시 ProxyError(401/502/503) */
export async function verifyUser(request: Request): Promise<string> {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)?.trim().replace(/\/+$/, '');
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY)?.trim();
  if (!supabaseUrl || !anonKey) {
    throw new ProxyError(503, 'NOT_CONFIGURED', 'Supabase 설정이 없어 로그인 사용자를 확인할 수 없습니다.');
  }

  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]?.trim();
  if (!token) throw new ProxyError(401, 'UNAUTHORIZED', '로그인이 필요합니다.');

  let res: Response;
  try {
    res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      signal: AbortSignal.timeout(5000),
      headers: { apikey: anonKey, authorization: `Bearer ${token}`, accept: 'application/json' },
    });
  } catch {
    throw new ProxyError(502, 'UPSTREAM_ERROR', '로그인 확인 서버에 연결할 수 없습니다.');
  }
  if (res.status === 401 || res.status === 403) {
    throw new ProxyError(401, 'UNAUTHORIZED', '로그인이 만료되었거나 유효하지 않습니다.');
  }
  if (!res.ok) throw new ProxyError(502, 'UPSTREAM_ERROR', `로그인 확인 서버 오류 (${res.status})`);

  let user: { id?: unknown } | null = null;
  try {
    user = (await res.json()) as { id?: unknown };
  } catch {
    /* 아래에서 처리 */
  }
  if (!user || typeof user.id !== 'string' || !user.id.trim()) {
    throw new ProxyError(401, 'UNAUTHORIZED', '로그인이 만료되었거나 유효하지 않습니다.');
  }
  return user.id;
}
