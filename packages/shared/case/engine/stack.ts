export interface StackUnits {
  count?: number;
  /** Only units brought in with an original value are tracked. Snapshots share immutable arrays. */
  origins?: readonly { readonly source?: string; readonly value: number; readonly durability?: number }[];
}

/** Consume untracked units first. Split/merge moves the same units instead of copying their origin. */
export function removeUnits(stack: StackUnits, amount: number, destination?: StackUnits) {
  const left = (stack.count ?? 1) - amount;
  if (stack.origins && stack.origins.length > left) {
    const moved = stack.origins.slice(left);
    if (destination) destination.origins = [...(destination.origins ?? []), ...moved];
    if (left) stack.origins = stack.origins.slice(0, left);
    else delete stack.origins;
  }
  stack.count = left;
  if (destination) destination.count = (destination.count ?? 1) + amount;
}
