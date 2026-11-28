import type { Beat } from "./types";

/** Exercises every kit + pointers without spending model calls. */
export const kitsDemo: Beat[] = [
  [{ op: "write", id: "t", text: "Binary search", at: "title" }, { op: "new", id: "A", kind: "array", title: "nums" },
    "Here's a sorted array. ", { op: "add", in: "A", id: "a0", label: "2" }, { op: "add", in: "A", id: "a1", label: "5" },
    { op: "add", in: "A", id: "a2", label: "8" }, { op: "add", in: "A", id: "a3", label: "12" }, { op: "add", in: "A", id: "a4", label: "16" },
    { op: "add", in: "A", id: "a5", label: "23" }, { op: "add", in: "A", id: "a6", label: "38" }, "Let's find twenty three."],
  ["Low starts at the left, ", { op: "pointer", id: "lo", target: "a0" }, "high at the right, ",
    { op: "pointer", id: "hi", target: "a6" }, "and mid sits in the middle.", { op: "pointer", id: "mid", target: "a3" }],
  ["Twelve is too small, so low jumps past it. ", { op: "pointer", id: "lo", target: "a4" }, { op: "pointer", id: "mid", target: "a5" },
    "New middle is twenty three. ", { op: "highlight", id: "h", target: "a5" }, "Found it."],
  [{ op: "erase", id: "h" }, "Now a stack. ", { op: "new", id: "S", kind: "stack", title: "stack" },
    "Push one, ", { op: "add", in: "S", id: "s1", label: "1" }, "push two, ", { op: "add", in: "S", id: "s2", label: "2" },
    "push three.", { op: "add", in: "S", id: "s3", label: "3" }],
  ["Pop takes from the top. ", { op: "remove", id: "s3" }, "And swapping in the array just slides things around. ",
    { op: "swap", a: "a0", b: "a6" }, { op: "set", id: "a1", label: "6" }],
];

/** Tree kit + code panel. */
export const treeDemo: Beat[] = [
  [{ op: "write", id: "t", text: "Binary search trees", at: "title" }, { op: "new", id: "T", kind: "tree", title: "BST" },
    { op: "code", id: "C", title: "insert", lines: ["def insert(node, x):", "    if node is None:", "        return Node(x)", "    if x < node.val:", "        node.left = insert(node.left, x)", "    else:", "        node.right = insert(node.right, x)", "    return node"] },
    "Here's how insert works in a binary search tree."],
  ["Start with an eight at the root. ", { op: "line", in: "C", n: 3 }, { op: "add", in: "T", id: "t8", label: "8" },
    "Three is smaller, ", { op: "line", in: "C", n: 4 }, "so it goes left. ", { op: "line", in: "C", n: 5 },
    { op: "add", in: "T", id: "t3", label: "3", parent: "t8", side: "left" }],
  ["Ten is bigger, ", { op: "line", in: "C", n: 7 }, "so right. ", { op: "add", in: "T", id: "t10", label: "10", parent: "t8", side: "right" },
    "Six: left of eight, ", { op: "pointer", id: "cur", target: "t8" }, "then right of three.", { op: "pointer", id: "cur", target: "t3" },
    { op: "add", in: "T", id: "t6", label: "6", parent: "t3", side: "right" }],
  [{ op: "pointer", id: "cur", target: null }, { op: "line", in: "C", n: null },
    "One goes all the way left, ", { op: "add", in: "T", id: "t1", label: "1", parent: "t3", side: "left" },
    "and fourteen all the way right. ", { op: "add", in: "T", id: "t14", label: "14", parent: "t10", side: "right" },
    { op: "highlight", id: "h", target: "C:L5" }, "Read it left to right and it's sorted."],
  [{ op: "erase", id: "h" }, "Removing three takes its whole subtree with it in this demo. ", { op: "remove", id: "t3" },
    "And swap on a tree swaps values, like a heap.", { op: "swap", a: "t8", b: "t14" }],
];

/** Graph kit: BFS from A with a queue, then a weighted shortest path. Vertices arrive with their edges. */
export const graphDemo: Beat[] = [
  [{ op: "write", id: "t", text: "Breadth-first search", at: "title" }, { op: "new", id: "G", kind: "graph", title: "graph" },
    "Here's a little map. ", { op: "add", in: "G", id: "A", label: "A" }, { op: "add", in: "G", id: "B", label: "B" },
    { op: "edge", in: "G", id: "eAB", from: "A", to: "B", w: "4" }, { op: "add", in: "G", id: "C", label: "C" },
    { op: "edge", in: "G", id: "eAC", from: "A", to: "C", w: "2" }, "A connects to B and C, ",
    { op: "add", in: "G", id: "D", label: "D" }, { op: "edge", in: "G", id: "eBD", from: "B", to: "D", w: "5" },
    { op: "edge", in: "G", id: "eCD", from: "C", to: "D", w: "8" }, "both reach D."],
  [{ op: "add", in: "G", id: "E", label: "E" }, { op: "edge", in: "G", id: "eCE", from: "C", to: "E", w: "10" },
    "C also goes to E, ", { op: "add", in: "G", id: "F", label: "F" }, { op: "edge", in: "G", id: "eDF", from: "D", to: "F", w: "2" },
    { op: "edge", in: "G", id: "eEF", from: "E", to: "F", w: "3" }, "and the far side meets at F."],
  ["Start at A. ", { op: "visit", id: "A" }, { op: "pointer", id: "cur", target: "A" }, { op: "new", id: "Q", kind: "array", title: "queue" },
    "Its neighbours go in the queue: ", { op: "add", in: "Q", id: "qB", label: "B" }, { op: "add", in: "Q", id: "qC", label: "C" }, "B, then C."],
  ["Take B off the front. ", { op: "remove", id: "qB" }, { op: "visit", id: "B" }, { op: "pointer", id: "cur", target: "B" },
    "B adds D. ", { op: "add", in: "Q", id: "qD", label: "D" }, "Then C, ", { op: "remove", id: "qC" }, { op: "visit", id: "C" },
    { op: "pointer", id: "cur", target: "C" }, "which adds E.", { op: "add", in: "Q", id: "qE", label: "E" }],
  ["Level by level, like ripples. ", { op: "remove", id: "qD" }, { op: "visit", id: "D" }, { op: "pointer", id: "cur", target: "D" },
    { op: "add", in: "Q", id: "qF", label: "F" }, { op: "remove", id: "qE" }, { op: "visit", id: "E" }, { op: "remove", id: "qF" },
    { op: "visit", id: "F" }, { op: "pointer", id: "cur", target: null }, "Everything's visited."],
  ["With weights, the cheapest way from A to F ", { op: "label", id: "dA", target: "A", text: "0" },
    { op: "edge", in: "G", id: "eAB", from: "A", to: "B", w: "4", mark: true }, "goes A, B, ",
    { op: "edge", in: "G", id: "eBD", from: "B", to: "D", w: "5", mark: true }, "D, ",
    { op: "edge", in: "G", id: "eDF", from: "D", to: "F", w: "2", mark: true }, "F, for eleven.", { op: "label", id: "dF", target: "F", text: "11" }],
];
