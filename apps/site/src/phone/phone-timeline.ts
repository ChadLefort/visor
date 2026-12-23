export const PHONE_LOOP = 8;
const ANSWERED_AT = 3.2;
export const PHONE_REST = ANSWERED_AT + 1;

export const answeredAt = (t: number) => t >= ANSWERED_AT;
