import type { Result } from "../shared/rpc.ts";
export interface OAuthService {
  exchange(
    client: string,
    code: string,
  ): Promise<Result<{ grant: string; openid: string }>>;
  identity(
    client: string,
    grant: string,
  ): Promise<Result<{ openid: string; name: string; staff: boolean }>>;
  contact(
    client: string,
    grant: string,
    openid: string,
  ): Promise<Result<{ name: string; email: string | null }>>;
}
