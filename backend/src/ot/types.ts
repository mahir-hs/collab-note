export type Op =
  | { type: "insert"; pos: number; text: string }
  | { type: "delete"; pos: number; length: number };
