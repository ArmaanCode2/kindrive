// What travels over a direct link (P5), next to the room's own formats in protocol.ts. All little-endian.
//
// `state` channel (binary, unordered, never re-sent):
//   LINK_CAR   0 u8 type, 1 u8 zero, 2..3 u16 sequence, 4..5 u16 run id (low bits), 6..43 a car-state frame
//   LINK_HEAD  0 u8 type, 1 u8 zero, 2..3 u16 sequence, 4..7 a head-state frame
//   LINK_PING  0 u8 type, 1 u8 flags (HEARS_YOU), 2..3 u16 number
//   LINK_PONG  0 u8 type, 1 u8 flags (HEARS_YOU), 2..3 u16 number, 4..11 f64 the answering side's session clock, ms
//              (NaN while it is not synced)
// The player id inside a car or head frame is not used: who sent it is known from the link.
// The run id is there because a direct frame can overtake the room's message about a new run.
import { CAR_STATE_BYTES, HEAD_STATE_BYTES } from './protocol';

export const LINK_CAR = 3;
export const LINK_HEAD = 4;
export const LINK_PING = 5;
export const LINK_PONG = 6;
export const LINK_CAR_AT = 6;
export const LINK_HEAD_AT = 4;
export const LINK_CAR_BYTES = LINK_CAR_AT + CAR_STATE_BYTES;
export const LINK_HEAD_BYTES = LINK_HEAD_AT + HEAD_STATE_BYTES;
export const LINK_PING_BYTES = 4;
export const LINK_PONG_BYTES = 12;
/** Ping and pong flag: the sender gets the other side's car and head frames over this link right now. */
export const HEARS_YOU = 1;

/** Whether u16 sequence number `a` comes after `b` (wrapping). */
export function seqAfter(a: number, b: number): boolean {
  const d = (a - b) & 0xffff;
  return d !== 0 && d < 0x8000;
}
