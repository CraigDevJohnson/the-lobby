import { useState } from "react";
import type { HoldAction, PurchaseChange, Wish, WishList } from "./api";
import { canChangePurchase, yourPurchases, type Outcome } from "./purchases";
import { ProblemLine, PurchaseControl, useFocusProblem, WishItem, type Failed } from "./WishCollection";

export function YourPurchases({ lists, busy, onPurchase, onHold, onOpenList, onDone }: {
  lists: WishList[];
  busy: boolean;
  onPurchase: (list: WishList, wish: Wish, change: PurchaseChange) => Promise<Outcome>;
  onHold: (list: WishList, wish: Wish, action: HoldAction) => Promise<Outcome>;
  onOpenList: (listID: string) => void;
  onDone: (message: string) => void;
}) {
  const [pending, setPending] = useState("");
  const [failed, setFailed] = useState<Failed | null>(null);
  useFocusProblem(failed);
  const groups = yourPurchases(lists);

  async function act(wish: Wish, send: () => Promise<Outcome>) {
    if (pending || busy) return;
    setPending(wish.id);
    setFailed(null);
    onDone("");
    const outcome = await send();
    setPending("");
    if (outcome.ok) onDone(outcome.message);
    else setFailed({ id: wish.id, message: outcome.message });
  }

  return (
    <>
      {failed && !groups.some(({ wishes }) => wishes.some((wish) => wish.id === failed.id)) && (
        <ProblemLine id={failed.id} message={failed.message} />
      )}
      {groups.length === 0 ? (
        <p className="wish-empty">You haven’t held or marked any wishes yet. A wish you hold or mark purchased on a family list shows up here.</p>
      ) : (
        <div className="wish-purchase-groups">
          {groups.map(({ list, wishes }) => (
            <section key={list.id} className="wish-purchase-group" aria-labelledby={`purchase-group-${list.id}`}>
              <div className="wish-purchase-group-header">
                <h3 id={`purchase-group-${list.id}`}>{list.name}</h3>
                <button className="quiet-button" type="button" onClick={() => onOpenList(list.id)}>
                  Open list<span className="visually-hidden">: {list.name}</span>
                </button>
              </div>
              <ul className="wish-items">
                {wishes.map((wish) => (
                  <WishItem
                    key={wish.id}
                    wish={wish}
                    headingLevel="h4"
                    problem={failed?.id === wish.id ? failed.message : ""}
                    actions={canChangePurchase(wish) && (
                      <PurchaseControl
                        wish={wish}
                        pending={busy || pending === wish.id}
                        onPurchase={(change) => void act(wish, () => onPurchase(list, wish, change))}
                        onHold={(action) => void act(wish, () => onHold(list, wish, action))}
                      />
                    )}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
