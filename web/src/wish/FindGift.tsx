import { useId, useRef } from "react";
import type { WishList } from "./api";
import { BlankTag } from "./art";
import { purchaseFilterNames, purchaseFilters, tagNames, wishCount } from "./browse";
import { defaultGiftSearch, findChoices, findGifts, findTags, type GiftSearch, type FindTag } from "./find";
import { ListName, WishItem } from "./WishCollection";

export const showInListID = (listID: string, wishID: string) => `find-${listID}-${wishID}`;

export function FindGift({ lists, giftSearch, onChange, onShow }: {
  lists: readonly WishList[];
  giftSearch: GiftSearch;
  onChange: (giftSearch: GiftSearch) => void;
  onShow: (listID: string, wishID: string) => void;
}) {
  const searchID = useId();
  const search = useRef<HTMLInputElement>(null);
  const { shoppable, groups } = findGifts(lists, giftSearch);
  const found = groups.flatMap(({ wishes }) => wishes);
  if (shoppable.length === 0) {
    return (
      <>
        <BlankTag />
        <p className="wish-empty">No family list has a wish to shop for yet.</p>
      </>
    );
  }

  const changed = giftSearch.purchase !== defaultGiftSearch.purchase || giftSearch.query !== ""
    || findTags.some((tag) => giftSearch.filters[tag] !== undefined);

  function filter(tag: FindTag, value: string) {
    const { [tag]: _, ...others } = giftSearch.filters;
    onChange({ ...giftSearch, filters: value ? { ...others, [tag]: value } : others });
  }

  return (
    <>
      <div className="wish-browse">
        <div className="wish-search">
          <label htmlFor={searchID}>Search</label>
          <p className="wish-browse-count" role="status">{wishCount(shoppable, found)}</p>
          <input id={searchID} ref={search} type="search" value={giftSearch.query} autoComplete="off" onChange={(event) => onChange({ ...giftSearch, query: event.target.value })} />
        </div>
        <div className="wish-browse-fields wish-gift-filters">
          <label>
            Purchase status
            <select
              value={giftSearch.purchase}
              onChange={(event) => onChange({ ...giftSearch, purchase: purchaseFilters.find((item) => item === event.target.value) ?? defaultGiftSearch.purchase })}
            >
              {purchaseFilters.map((value) => <option key={value} value={value}>{purchaseFilterNames[value]}</option>)}
            </select>
          </label>
          {findTags.map((tag) => (
            <label key={tag}>
              {tagNames[tag]}
              <select value={giftSearch.filters[tag] ?? ""} onChange={(event) => filter(tag, event.target.value)}>
                <option value="">Any</option>
                {findChoices(shoppable, tag, giftSearch.filters[tag]).map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          ))}
        </div>
        {changed && (
          <div className="wish-actions">
            <button className="quiet-button" type="button" onClick={() => { onChange(defaultGiftSearch); search.current?.focus(); }}>
              Reset search
            </button>
          </div>
        )}
      </div>
      {found.length === 0 ? <p className="wish-empty">No wishes match these filters.</p> : (
        <div className="wish-purchase-groups">
          {groups.map(({ list, wishes }) => (
            <section key={list.id} className="wish-purchase-group" aria-labelledby={`find-group-${list.id}`}>
              <div className="wish-purchase-group-header">
                <h3 id={`find-group-${list.id}`}><ListName list={list} /></h3>
              </div>
              <ul className="wish-items">
                {wishes.map((wish) => (
                  <WishItem
                    key={wish.id}
                    wish={wish}
                    headingLevel="h4"
                    productLinkID={`link-${list.id}-${wish.id}`}
                    actions={(
                      <button id={showInListID(list.id, wish.id)} className="quiet-button" type="button" onClick={() => onShow(list.id, wish.id)}>
                        Show in list<span className="visually-hidden">: {wish.title}, {list.name}</span>
                      </button>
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
