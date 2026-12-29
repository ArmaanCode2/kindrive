// Named in src/net/contracts.ts, which the room only takes types from. Pages alone have one: the room never makes a connection to another page.
declare interface RTCPeerConnection { readonly onlyInPages: never }
