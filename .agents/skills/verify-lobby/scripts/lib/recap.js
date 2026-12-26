"use strict";

// Does Lobby Admin keep its word on the Foundry recap while the site's answers
// are slow, lost or refused? No recipe can make them so. Here the page's own
// fetch does. checks.js says who opens the page and what the group is.

const { tab, until } = require("./waiting");

// This runs in the page. A call's turn says what becomes of it: "hold" keeps
// its answer back until it is let go, "lose" never sends it, and "refuse"
// answers that the site can't say.
function between() {
  const ask = window.fetch;
  Object.assign(window, { turns: {}, asked: [], letGo: null });
  window.fetch = async (path, init) => {
    const call = `${init?.method ?? "GET"} ${path}`;
    window.asked.push(call);
    const turn = window.turns[call];
    if (turn === "lose") throw new TypeError("no answer");
    if (turn === "refuse") return Response.json({ code: "unavailable", message: "" }, { status: 503 });
    const answer = await ask(path, init);
    if (turn === "hold") await new Promise((letGo) => (window.letGo = letGo));
    return answer;
  };
}

const READ = "GET /api/lobby/recap";
const SAVE = "POST /api/lobby/recap";
const GRANT = "POST /api/lobby/members/grant";
const LOST = "We couldn’t tell whether that change was saved. This is what the site has now.";

const CARD = 'document.querySelector(".la-recap")';
const ROW = '[...document.querySelectorAll(".la-member")].find((each) => each.textContent.includes("somebody.with.a.long.address@"))';
const NAME = `${CARD}.querySelector("input[type=text]")`;
const PLACE = `[...${CARD}.querySelectorAll("label")].find((each) => each.textContent.startsWith("somebody."))`;
const says = (part, words) => `${part}.textContent.includes(${JSON.stringify(words)})`;
const asks = (call) => `window.asked.filter((each) => each === ${JSON.stringify(call)}).length`;

// answered makes one page's answers slow, lost and refused in turn, and says
// what the page says and sends each time, and then how the card and its
// questions stand on a phone with larger text.
async function answered(cdp, origin, session) {
  const page = await tab(cdp, origin, session, [1280, 900], `(${between})();`);
  const press = (part, words) => page.read(`[...${part}.querySelectorAll("button, label")].find((each) => each.textContent.startsWith(${JSON.stringify(words)})).click()`);
  const type = (name) =>
    page.read(`(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(${NAME}, ${JSON.stringify(name)});
      ${NAME}.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
  const turn = (turns) => page.read(`void Object.assign(window, { turns: ${JSON.stringify(turns)}, letGo: null })`);
  const letGo = () => page.read("window.letGo()");
  const seen = {};

  await page.open("/lobby/admin");
  seen.there = (await until(page, says(CARD, "A card is published."))) && (await page.read(says(ROW, "Writes the Foundry recap.")));

  // A grant is on its way: the card's controls wait, and then the group is read again.
  await type("The Lantern Guild");
  await turn({ [GRANT]: "hold" });
  await press(ROW, "Wish Lists");
  await until(page, "window.letGo");
  await press(CARD, "Save group");
  await page.read(`${PLACE}.click()`);
  seen.cardWaited = await page.read(`${asks(GRANT)} === 1 && ${asks(SAVE)} === 0 && ${PLACE}.control.checked`);
  const reads = await page.read(asks(READ));
  await letGo();
  await until(page, says(ROW, "can open Wish Lists now."));
  seen.readsAfterGrant = (await page.read(asks(READ))) - reads;

  // The card's save is on its way: the list's controls wait.
  await turn({ [SAVE]: "hold" });
  await press(CARD, "Save group");
  await until(page, "window.letGo");
  await press(ROW, "Wish Lists");
  await press(ROW, "Remove");
  seen.listWaited = await page.read(`${asks(SAVE)} === 1 && ${asks(GRANT)} === 1 && !${ROW}.querySelector("[role=group]")`);
  await letGo();
  seen.saved = await until(page, says(CARD, "Group saved."));

  // A save that never arrives, and a slow read after it.
  await type("Never arrived");
  await turn({ [SAVE]: "lose", [READ]: "hold" });
  await press(CARD, "Save group");
  await until(page, "window.letGo");
  seen.early = await page.read(says(CARD, LOST));
  await letGo();
  seen.lost = await until(page, says(CARD, LOST));
  seen.name = await page.read(`${NAME}.value`);

  // Another, and a read after it that is refused.
  await type("Never arrived");
  await turn({ [SAVE]: "lose", [READ]: "refuse" });
  await press(CARD, "Save group");
  seen.unread = await until(page, says(CARD, "Check again to see whether your change was saved."));
  await press(ROW, "Remove");
  seen.remove = await until(page, says(ROW, "If they write the Foundry recap, its published card comes down, its draft is deleted and its group has no writer."));
  await press(ROW, "Keep");
  await press(ROW, "Foundry");
  seen.take = await until(page, says(ROW, "We couldn’t read the Foundry recap. If they write it, its published card comes down."));
  await press(ROW, "Keep Foundry");
  await turn({});
  await press(CARD, "Check again");
  seen.again = (await until(page, says(CARD, LOST))) && (await page.read(`${NAME}.value`)) === "The Lantern Guild";

  // The card at a phone's size, and then with every question the recap asks,
  // which takes Save group's place.
  await page.become({ width: 320, height: 640, text: 32 });
  await page.reload();
  await until(page, says(CARD, "A card is published."));
  const stands = (part) =>
    page.read(`(() => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const controls = [...${CARD}.querySelectorAll("label.la-tool, input[type=text], select, button"), ...${part}.querySelectorAll("[role=group] button")];
      return {
        width: document.documentElement.scrollWidth,
        low: controls.filter((each) => each.getBoundingClientRect().height < 2.75 * rem).map((each) => each.textContent || each.localName),
        custard: [...document.querySelectorAll(".la-board .tactile")].map((each) => each.textContent),
      };
    })()`);
  const asked = async (part) => ((await until(page, `${part}.querySelector("[role=group]")`)) ? stands(part) : null);
  seen.stands = [await stands(CARD)];
  await page.read(`${PLACE}.click()`);
  await press(CARD, "Save group");
  seen.stands.push(await asked(CARD));
  for (const control of ["Foundry", "Remove"]) {
    await press(ROW, control);
    seen.stands.push(await asked(ROW));
  }
  return seen;
}

module.exports = { answered };
