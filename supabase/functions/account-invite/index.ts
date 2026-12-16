import { liveUserGatewayDeps } from "../_shared/core/gateway.ts";
import { observe } from "../_shared/core/observability.ts";
import { createAccountFromEnv } from "../_shared/auth/accounts.ts";
import { createAccountInviteHandler } from "./handler.ts";

Deno.serve(observe("account-invite", createAccountInviteHandler({
  ...liveUserGatewayDeps(),
  createAccount: createAccountFromEnv(),
})));
