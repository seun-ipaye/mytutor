# Hash tables

## Beats (in order)
1. Hook: finding something in a list means checking item after item. A hash table jumps straight to it.
2. The table is a row of numbered buckets (draw 5 empty buckets).
3. Store pairs that MEAN something: the key is what you look up, the value is what you get back.
   Good: "apple: $2" (price list), "sam: 555-1234" (phone book), "the: 4" (word counts). Never meaningless numbers.
   Or, for a hash SET, store keys only ("apple") and say there's no value.
4. A hash function turns the key into a bucket number. Say it out loud: "apple hashes to 3", then add it to bucket 3.
   Use a different bucket for every key in this lesson.
5. Lookup: hash the key again, go straight to that bucket (highlight the bucket), and there it is. No searching.
6. Cost: insert, lookup and delete are O(1) on average, because the hash takes you straight there.

## Do NOT cover unless the student asks
- Collisions, chaining, open addressing, load factor and resizing. This is the intro: one key per bucket.
  If the student asks "what if two keys land in the same bucket?", THEN show chaining (add into the same bucket).

## Misconceptions
- "The table keeps things in order": no, the order is whatever the hash gives.
- "Hashing searches the table": no, it computes where to go.

## Canonical drawings
- One hash table `H` with 5 buckets; 3-4 entries, each in its own bucket.
- Optionally a `vars` box showing `hash("apple") = 3` as the key is hashed.
