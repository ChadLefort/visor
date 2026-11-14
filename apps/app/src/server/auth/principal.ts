export type OwnerPrincipal = { id: string; username: string; name: string };

export type OwnerSession = { owner: OwnerPrincipal; sessionId: string };
