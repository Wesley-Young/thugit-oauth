import { array, minLength, object, parse, pipe, string } from 'valibot';

const oauthAccessTokenResponseSchema = object({
  access_token: string(),
});

const userInfoResponseSchema = object({
  name: string(),
  username: string(),
  identities: pipe(
    array(
      object({
        extern_uid: string(),
      }),
    ),
    minLength(1),
  ),
  email: string(),
});

/** 请求选项 */
export interface RequestOptions {
  /** 用于主动取消请求 */
  signal?: AbortSignal;
  /** 请求超时毫秒数，默认为 10000；设为 0 可禁用超时 */
  timeoutMs?: number;
}

/** OAuth 选项 */
export interface OauthOptions extends RequestOptions {
  /** 在 Tsinghua Git 上注册的 OAuth 应用的 ID */
  oauthAppId: string;
  /** 在 Tsinghua Git 上注册的 OAuth 应用的密钥 */
  oauthAppSecret: string;
  /** 从 Tsinghua Git 获取的授权码 */
  authorizationCode: string;
  /** 在 Tsinghua Git 上注册的 OAuth 应用的重定向 URI */
  redirectUri: string;
}

/** Tsinghua Git 用户信息 */
export interface TsinghuaGitUserInfo {
  /** 真实姓名 */
  realName: string;
  /** 用户名 */
  username: string;
  /** 学号 */
  studentId: string;
  /** 邮箱地址 */
  email: string;
}

/** Tsinghua Git 返回非成功 HTTP 状态码 */
export class TsinghuaGitHttpError extends Error {
  readonly status: number;
  readonly statusText: string;
  readonly responseBody: unknown;
  readonly url: string;

  constructor(response: Response, responseBody: unknown) {
    const statusText = response.statusText ? ` ${response.statusText}` : '';
    super(`Tsinghua Git request failed with HTTP ${response.status}${statusText}`);
    this.name = 'TsinghuaGitHttpError';
    this.status = response.status;
    this.statusText = response.statusText;
    this.responseBody = responseBody;
    this.url = response.url;
  }
}

/** Tsinghua Git 请求超过配置的时间限制 */
export class TsinghuaGitTimeoutError extends Error {
  readonly timeoutMs: number;
  override readonly cause: unknown;

  constructor(timeoutMs: number, cause: unknown) {
    super(`Tsinghua Git request timed out after ${timeoutMs} ms`);
    this.name = 'TsinghuaGitTimeoutError';
    this.timeoutMs = timeoutMs;
    this.cause = cause;
  }
}

async function requestJson(url: string, init: RequestInit, options: RequestOptions = {}): Promise<unknown> {
  const { signal, timeoutMs = 10_000 } = options;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
    throw new RangeError('timeoutMs must be a finite, non-negative number');
  }

  const controller = new AbortController();
  const forwardAbort = () => {
    if (!controller.signal.aborted) {
      controller.abort(signal?.reason);
    }
  };

  if (signal?.aborted) {
    forwardAbort();
  } else {
    signal?.addEventListener('abort', forwardAbort, { once: true });
  }

  let didTimeout = false;
  const timeoutId =
    timeoutMs > 0 && !controller.signal.aborted
      ? setTimeout(() => {
          if (!controller.signal.aborted) {
            didTimeout = true;
            controller.abort();
          }
        }, timeoutMs)
      : undefined;

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });

    if (!response.ok) {
      const responseText = await response.text();
      let responseBody: unknown;
      if (responseText) {
        try {
          responseBody = JSON.parse(responseText);
        } catch {
          responseBody = responseText;
        }
      }
      throw new TsinghuaGitHttpError(response, responseBody);
    }

    return await response.json();
  } catch (error) {
    if (didTimeout) {
      throw new TsinghuaGitTimeoutError(timeoutMs, error);
    }
    throw error;
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
    signal?.removeEventListener('abort', forwardAbort);
  }
}

/**
 * 获取 Tsinghua Git 的 OAuth 访问令牌
 * @param oauthOptions 包含 OAuth 应用的 ID、密钥、授权码和重定向 URI
 * @throws TsinghuaGitHttpError 当请求返回非成功 HTTP 状态码时抛出
 * @throws TsinghuaGitTimeoutError 当请求超过配置的时间限制时抛出
 */
export async function getOauthAccessToken({
  oauthAppId,
  oauthAppSecret,
  authorizationCode,
  redirectUri,
  signal,
  timeoutMs,
}: OauthOptions): Promise<string> {
  const data = parse(
    oauthAccessTokenResponseSchema,
    await requestJson(
      'https://git.tsinghua.edu.cn/oauth/token',
      {
        method: 'post',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: oauthAppId,
          client_secret: oauthAppSecret,
          code: authorizationCode,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri,
        }).toString(),
      },
      { signal, timeoutMs },
    ),
  );
  return data.access_token;
}

/**
 * 获取 Tsinghua Git 用户信息
 * @param oauthToken
 * @param requestOptions 请求取消与超时选项
 * @returns 用户的真实姓名、用户名、学号和邮箱地址
 * @throws TsinghuaGitHttpError 当请求返回非成功 HTTP 状态码时抛出
 * @throws TsinghuaGitTimeoutError 当请求超过配置的时间限制时抛出
 */
export async function getUserInfoByToken(
  oauthToken: string,
  requestOptions: RequestOptions = {},
): Promise<TsinghuaGitUserInfo> {
  const userInfo = parse(
    userInfoResponseSchema,
    await requestJson(
      'https://git.tsinghua.edu.cn/api/v4/user',
      {
        headers: {
          Authorization: `Bearer ${oauthToken}`,
        },
      },
      requestOptions,
    ),
  );
  return {
    realName: userInfo.name,
    username: userInfo.username,
    studentId: userInfo.identities[0].extern_uid,
    email: userInfo.email,
  };
}
