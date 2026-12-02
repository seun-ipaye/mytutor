# Heaps

## Beats (in order)
1. Hook: a to-do list where you always want the most urgent thing right now (a priority queue). Sorting the whole
   list every time is wasteful; a heap only keeps the smallest (or biggest) on top.
2. The rule, a min heap: every parent is smaller than its children. So the smallest is always at the root.
   Build a heap of 5 values by adding them one at a time in an order that is ALREADY valid
   (e.g. 2, 5, 4, 9, 7). As each one lands, name where it went in the tree AND in the array underneath.
3. The shape is always a complete tree, filled left to right, which is why it fits in an array with no gaps.
   Point at a node and its two children in the array: children of index i are at 2i+1 and 2i+2.
4. Insert (show every step): add the new small value (e.g. 1) at the next slot, put a pointer on it, then compare
   with its parent and swap, one swap per sentence, until the parent is smaller. Say "bubble up".
5. Extract min (show every step): the root is the answer (highlight it). Swap the root with the last element,
   remove the last element, then sift the new root down: swap with the smaller child, one swap per sentence.
6. Cost: insert and extract are O(log n) because you only travel one path of the tree; peek at the min is O(1).
7. Where it shows up: priority queues, scheduling, Dijkstra, heap sort.

## Misconceptions
- "A heap is sorted": no, only parent vs child is ordered; siblings can be in any order.
- "The tree and the array are two things": it's ONE heap; the array is how it's stored.

## Canonical drawings
- One `heap` structure `P` (tree on top, array below, kept in sync automatically) with 5-7 values.
- A pointer (e.g. "cur") on the value being moved during bubble up and sift down.
- A `vars` box is optional (e.g. `min = 2`).
- Use swap ops for every move so the board shows each step; never just rewrite labels.
