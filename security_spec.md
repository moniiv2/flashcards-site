# FlashLearn! Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership**: Every document, chunk, deck, flashcard, quiz, question, and quiz attempt belongs strictly to `users/{userId}` where `request.auth.uid == userId`, `request.auth.token.email_verified == true`, and `data.ownerId == request.auth.uid`.
2. **Parent Existence (Master Gate)**:
   - A `DocumentChunk` cannot exist without its parent `StudyDocument` (`existsAfter(...)` on create, `exists(...)` on delete).
   - A `FlashcardItem` cannot exist without its parent `StudyDeck`.
   - A `QuizQuestionDoc` cannot exist without its parent `StudyQuiz`.
3. **Immutable Audit & Identity Fields**: `id`, `ownerId`, `uid`, `deckId`, `documentId`, `quizId`, `createdAt`, and `completedAt` are immutable after creation; `createdAt` and `completedAt` must equal `request.time`.
4. **Bounded Payloads**: Every string, ID, integer range, enum, and `selectedIndices` array has explicit min/max boundaries to block resource-exhaustion payloads.
5. **No Blanket Reads or Client Query Trust**: Every `allow list` verifies `isOwner(userId)` and `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-user read**: Signed-in user `alice` calls `get(/users/bob/decks/deck1)`.
2. **Cross-user list**: Signed-in user `alice` calls `list(/users/bob/documents)`.
3. **Spoofed ownerId on create**: Signed-in user `alice` creates `/users/alice/decks/d1` with `ownerId: "bob"`.
4. **Unverified email write**: Signed-in user with `email_verified: false` attempts to create `/users/alice/decks/d1`.
5. **Shadow / ghost field**: User `alice` creates `/users/alice/decks/d1` with extra key `isAdmin: true`.
6. **Client-forged timestamp**: User `alice` creates `/users/alice/decks/d1` with `createdAt: Timestamp(2020-01-01)`.
7. **Mutating immutable ownerId on update**: User `alice` updates `/users/alice/decks/d1` changing `ownerId`.
8. **Mutating immutable createdAt on update**: User `alice` updates `/users/alice/decks/d1` changing `createdAt`.
9. **Oversized string poisoning**: User `alice` creates `/users/alice/decks/d1` with `courseName` of 500 characters (> 140 max).
10. **Invalid path ID poisoning**: User `alice` writes to `/users/alice/decks/bad$id` failing `^[a-zA-Z0-9_\\-]+$`.
11. **Orphaned subcollection card**: User `alice` creates `/users/alice/decks/missingDeck/cards/c1` without parent deck.
12. **Unbounded array / score tampering on attempt**: User `alice` creates `/users/alice/attempts/a1` with `scorePercent: 150` or 50 elements in `selectedIndices`, or updates an immutable `attempts` record.
