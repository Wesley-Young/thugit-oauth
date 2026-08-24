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

export interface OauthOptions {
  /** 在 Tsinghua Git 上注册的 OAuth 应用的 ID */
  oauthAppId: string;
  /** 在 Tsinghua Git 上注册的 OAuth 应用的密钥 */
  oauthAppSecret: string;
  /** 从 Tsinghua Git 获取的授权码 */
  authorizationCode: string;
  /** 在 Tsinghua Git 上注册的 OAuth 应用的重定向 URI */
  redirectUri: string;
}

/**
 * Tsinghua Git 用户信息
 */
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

/**
 * 获取 Tsinghua Git 的 OAuth 访问令牌
 * @param oauthOptions 包含 OAuth 应用的 ID、密钥、授权码和重定向 URI
 */
export async function getOauthAccessToken({
  oauthAppId,
  oauthAppSecret,
  authorizationCode,
  redirectUri,
}: OauthOptions): Promise<string> {
  const data = parse(
    oauthAccessTokenResponseSchema,
    await fetch('https://git.tsinghua.edu.cn/oauth/token', {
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
    }).then((res) => res.json()),
  );
  return data.access_token;
}

/**
 * 获取 Tsinghua Git 用户信息
 * @param oauthToken
 * @returns 用户的真实姓名、用户名、学号和邮箱地址
 */
export async function getUserInfoByToken(oauthToken: string): Promise<TsinghuaGitUserInfo> {
  const userInfo = parse(
    userInfoResponseSchema,
    await fetch('https://git.tsinghua.edu.cn/api/v4/user', {
      headers: {
        Authorization: `Bearer ${oauthToken}`,
      },
    }).then((res) => res.json()),
  );
  return {
    realName: userInfo.name,
    username: userInfo.username,
    studentId: userInfo.identities[0].extern_uid,
    email: userInfo.email,
  };
}
