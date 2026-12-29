---
status: accepted
date: 2026-12-25
---

# Keep a Foundry group's recap in The Lobby's table

> Amended on 2026-12-28 by [ADR 0027](0027-foundry-admins-share-the-recap-and-group.md). Foundry Admins also read and write the recap and manage the group. The site withdraws a card when the Member who published it can no longer write. Where the text below says otherwise, ADR 0027 applies.

Between sessions a returning player may want to remember where the story stood, and the Foundry server is usually off then. A "Previously on…" card gives one group's players the last decision, the current objective and one open question. The group's own writer types it, and nobody has to start the server to read it. #247 tested the idea with a throwaway model. Craig tried it on 2026-12-24 and asked for a build (#402).

The recap lives in the site's existing DynamoDB table, one record for each group. This extends the exception to separate Tool backends in ADR 0001, as ADR 0019 did for Wish Lists. The group and its writer are facts about Members, and the site's own table is where Members are. The card also has to answer while the Foundry server is stopped and its backend is out of reach.

## What Craig decided

Craig decided four questions on 2026-12-25 and took the recommendation on each.

1. The Owner names the group and its writer, on Lobby Admin. A place in the group decides who reads the story, and only the Owner invites Members. The writer does not choose the players, and there is no command for it.
2. When the writer can no longer write, the site withdraws the published card at that moment. Only the writer can withdraw a card by hand, so a card left up would have nobody to take it down. It also lets the Owner take a card down by changing the writer.
3. The site drops a withdrawn card and keeps only the draft. A stored copy that nobody reads is one more copy to guard. A draft not edited since it was published still holds the same words, and publishing sends them again.
4. The site has one group now, and one record for each group so that a second can follow. One group limits what a mistake can disclose while the rule is new.

## Who reads and who writes

Reading takes a place in the group and the `foundry` grant, both. Writing takes being the group's writer and being able to read. `foundry-admin` and `lobby-admin` add nothing to either, and the writer cannot start or stop Foundry without `foundry-admin`. Each rule is written once, on the record (`FoundryRecap.MayRead` and `MayWrite`), and every route and the store use it.

A place in the group and the writer's role each belong to a membership, which is an address and the generation of its invitation, as for a co-editor in ADR 0019. A person removed and invited again is a new membership. The Owner has to name them again.

Card text leaves the site in two answers. The published card goes to the group's players. The draft goes to the writer. A Member with `foundry` outside the group gets `{"recap":null}`, byte for byte what a player gets when nothing is published, so the answer does not say that there is a group. The Owner's answer says whether a card is published and whether the draft holds anything. It has no text, no session and no day. The logs say which change was made and never an address or card text.

## The record

The record holds the group's name, its Members, its writer, the draft, the published card with its time, and a revision. The draft and the published card are separate copies, so players keep what was published while the writer edits. Where the card stands follows from the record. It is published when there is a published card, withdrawn when there is none but there is a time, and otherwise a draft.

Every change that the writer or the Owner makes to the recap checks the revision, and is one transaction with a check on the Member making it. The check is an update that changes nothing, as in ADR 0019, because the site's role cannot perform a ConditionCheck (ADR 0011). A Member who loses the grant between the access check and the write is refused. No change needs a new permission or a table setting.

The record itself refuses two changes. One is publishing a draft with an empty part, and the other is withdrawing when nothing is published. Such a request makes the same two checks, with writes that change nothing, and answers its refusal only after them. A refusal therefore never judges a record that changed after it was read, and never answers a writer who lost the grant meanwhile.

## How a card is withdrawn with its writer

Four events leave the writer unable to write, and each withdraws the card in its own way.

- The Owner names another writer or none. The write that names them drops the card and the draft. A draft can hold what players must not read, and the next writer may be one of the players.
- The Owner takes the writer out of the group. The write that does it drops the card and keeps the draft, since the writer may be given a place again.
- The Owner takes `foundry` from the writer, on Lobby Admin or with the Owner command. Both go through `store.ReplaceMember`, which changes the Member's record and the recap in one transaction. That transaction checks who the writer is, which only the Owner changes, and not the revision. The writer moves the revision with every save, so a check on it would let a writer who keeps saving hold the Owner's change up, and any other Member's loss of `foundry` with it. The recap's part is one update that takes the card away and adds one to the revision. It names no draft, so the draft stays as it was last saved. It takes away a card published after the read too. It adds to the revision even when no card is published, so a save from a copy read earlier fails, also once `foundry` is back. If the Owner names another writer meanwhile, or another transaction is under way, the store reads the recap again and tries again, a few times at most. If it still cannot, neither record changes and the Owner sees a failure. Giving `foundry` back does not bring the card back.
- The Owner removes the Member. A removal marks the Member's record first, and what follows can fail and be tried again (ADR 0013). From the mark on, no read answers the card. The removal's cleanup then drops the card and the draft and takes the membership out of the group, before it deletes the Member's record.

A guard on every read covers the time between the mark and the cleanup. The store answers a published card only when the writer's Member record, read after the recap, says that the writer can write now. Otherwise it answers the recap as withdrawn. The guard is inside the store's one read of a recap, so no caller can skip it. It costs one more read, and only while a card is published. It writes nothing.

Taking `foundry` from a Member who is not the writer changes nothing in the recap. The same transaction holds only that they are still not the writer, so a publish by someone who becomes the writer meanwhile cannot slip between the two.

Access can also change while a request to read is on its way. The card and the draft are the two answers that give text to a read. Each route checks who is asking twice, before it reads the recap and again after, and answers text only when both checks pass. One check left two cases open. A card published after a player's access ended went to a request that had already passed. Someone who lost `foundry` just before the Owner gave them a place got text without holding both at once.

## No way to the Foundry backend

`internal/recap` is a package of its own, apart from `internal/foundry`. It is given the store, the access check, a clock and a log. It has no backend address, no signer and no HTTP client, so no recap request can start, stop or ask the server for anything. A test holds the package to that, and another counts what reaches a stand-in backend.

A recap that cannot be read answers 503, in the same words for every Member with `foundry`. The server's status is another request, and a failing recap leaves it as it was.

## The order of refusals

The model answered every refusal before it read the recap. The site cannot, because who the writer is stands in the record. It refuses a request without a Sign-in session, without the grant or from another site before it reads anything. Then it reads the record, and refuses anyone who cannot write now before it reads the request's body. So on a writer's route a failed read answers 503 to a Member with `foundry` who is not the writer, where the model answered 403. Neither says anything about the group.

## What to know later

A second group needs more than a second record. Taking `foundry` away and removing a Member change the one group's record by its key, so a second group has to be added to both first. The routes name no group either.

The writer can still hold up the Owner's changes for a moment, in two ways. The first is the revision, which a draft saved, a card published and a card withdrawn each move. The Owner's save of the group checks the revision that Lobby Admin read, and is tried once. A write of the writer's that lands meanwhile refuses it. The page then reads the group again, and the Owner makes the change again. Removing a Member of the group other than the writer takes them out of the group in a write that checks the revision too. The site tries it up to five times. If a write of the writer's lands before each try, the removal stops there. The Member has had no access since the mark, but their address cannot be invited until the Owner removes them again. Taking `foundry` from a Member does not check the revision, so a write of the writer's that has finished never holds it up.

The second is DynamoDB, which refuses a write to a record while a transaction that includes the same record is under way. Each write of the writer's is a transaction that includes the recap's record and, as with a wish list (ADR 0019), the writer's own record. While one is under way, DynamoDB can refuse another write that includes either record. The Owner's save of the group, the cleanup that takes a removed Member out of the group, and taking `foundry` from any Member include the recap's record. A change to the writer's Tools and the mark that starts their removal include the writer's record. The site tries that cleanup and taking `foundry` up to five times, and the others once. Then the Owner tries again. Taking `foundry` from the writer ends their saves. The Lambda's concurrency cap (ADR 0002) bounds how many writes can be under way at once.

If the Owner saves the group while a Member in it is being removed, the ended membership can be written back after the cleanup. It lets nobody read or write, and the Owner's answer leaves it out. Its address stays in the record until the Owner next saves the group.

A card or a draft that the site drops stays in the table's recovery window. The table keeps 35 days of point-in-time recovery (`infra/modules/site/dynamodb.tf`). Until they pass, the dropped text can be read from a restored copy of the table, which takes the Owner's admin profile. The site never reads one. [Restore the table](../pipeline.md#restore-the-table) never copies a recap back, so a restore publishes nothing and brings back no draft. The Privacy page says that a recovery copy is used only for a list lost by mistake and for Member records (#424).

The time an answer takes is not made the same for everyone. While a card is published, the guard's extra read also happens for a Member with `foundry` outside the group. Timing many answers could tell that Member that a card is up. It could not tell them the text or who is in the group. Nobody has measured it.

The previous version of the site does not know the recap. While it runs nobody can read a card. If it takes `foundry` from the writer, the published card stays in the record. The guard hides it from this version for as long as the writer lacks the grant, but giving the grant back shows it again. If it removes a Member, their membership, and the writer's card and draft, stay in the record until the Owner next saves the group. The guard hides that card for good.
