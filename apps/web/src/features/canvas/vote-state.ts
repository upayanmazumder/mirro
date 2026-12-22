/** What the canvas knows about dot voting. The board page builds it from the shared session. */
export interface VoteState {
  /** True while people can place votes. */
  active: boolean;
  /** True once voting ended and every total shows. */
  revealed: boolean;
  /** The votes to show on a sticky. */
  count: (id: string) => number;
  /** Places a vote on the sticky, or takes one back. It returns true when it changed a vote. */
  cast: (id: string, remove: boolean) => boolean;
}
