/** RFC 8693 §4.1: the party acting for a token's subject; `act` nests the actor before it. */
export interface DelegationAct {
  /** The actor's id: an agent's, a service principal's or a person's. */
  sub: string;
  actor_type?: "agent" | "service" | "user" | (string & {});
  /** Set when the actor is an agent. */
  agent_id?: string;
  /** The actor that acted before this one. */
  act?: DelegationAct;
}

/** One actor in a chain, without its nested `act`. */
export type DelegationActor = Omit<DelegationAct, "act">;

/** The server allows chains five exchanges deep; reading stops well past that. */
const MAX_CHAIN = 16;

/** Lists a token's actors from the first to act for its subject to the current one; empty when nobody acts. */
export function delegationChain(act: DelegationAct | undefined): DelegationActor[] {
  const out: DelegationActor[] = [];
  for (let cur = act; cur !== undefined && out.length < MAX_CHAIN; cur = cur.act) {
    const { act: _nested, ...actor } = cur;
    out.unshift(actor);
  }
  return out;
}

/** Whether a token exchange made the token, so someone acts for its subject. */
export function isDelegated(claims: { act?: DelegationAct; exchange_depth?: number }): boolean {
  return claims.act !== undefined || (claims.exchange_depth ?? 0) > 0;
}
