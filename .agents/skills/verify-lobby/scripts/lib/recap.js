"use strict";

const { find } = require("./aria");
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
  const seen = { missed: [] };
  // A press that finds no control would leave the check after it nothing to notice.
  const press = async (part, words) => {
    const found = await page.read(`(() => {
      const control = [...${part}.querySelectorAll("button, label")].find((each) => each.textContent.startsWith(${JSON.stringify(words)}));
      control?.click();
      return Boolean(control);
    })()`);
    if (!found) seen.missed.push(words);
  };
  // The list loads with its rows closed, and the row keeps its boxes and actions from here on.
  const openRow = async () => {
    await press(ROW, "Change access");
    await until(page, `${ROW}.querySelector("[type=checkbox]")`);
  };
  const type = (name) =>
    page.read(`(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(${NAME}, ${JSON.stringify(name)});
      ${NAME}.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
  const turn = (turns) => page.read(`void Object.assign(window, { turns: ${JSON.stringify(turns)}, letGo: null })`);
  const letGo = () => page.read("window.letGo()");

  await page.open("/lobby/admin");
  seen.there = (await until(page, says(CARD, "A card is published."))) && (await page.read(says(ROW, "Writes the Foundry recap.")));
  await openRow();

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
  seen.remove = await until(page, says(ROW, "If they’re the Foundry group’s writer, its draft is deleted and the group has no writer. If they published the card, it comes down."));
  await press(ROW, "Keep");
  await press(ROW, "Foundry");
  seen.take = await until(page, says(ROW, "We couldn’t read the Foundry recap. If they published its card, the card comes down. Giving Foundry back doesn’t bring it back."));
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
  await openRow();
  for (const control of ["Foundry", "Remove"]) {
    await press(ROW, control);
    seen.stands.push(await asked(ROW));
  }
  return seen;
}

// openRows opens these Members' rows at one size, as a person does, and says
// what each row had to press before and after, which of it is lower than
// 2.75rem, and how wide the page is.
async function openRows(cdp, origin, session, emails, { width, height, text }) {
  const page = await tab(cdp, origin, session, [width, height]);
  await page.become({ text });
  await page.open("/lobby/admin");
  await until(page, 'document.querySelector(".la-member")');
  const look = () =>
    page.read(`(() => {
      const root = document.documentElement;
      const rem = parseFloat(getComputedStyle(root).fontSize);
      const rows = ${JSON.stringify(emails)}.map((email) => {
        const row = [...document.querySelectorAll(".la-member")].find((each) => each.textContent.includes(email));
        return [...(row?.querySelectorAll("button, label") ?? [])].filter((each) => each.checkVisibility()).map((each) => ({
          name: each.textContent.replace(email, "").trim(),
          low: each.getBoundingClientRect().height < 2.75 * rem,
        }));
      });
      return { width: root.scrollWidth, text: rem, rows: rows.map((row) => row.map(({ name }) => name)), low: rows.flat().filter(({ low }) => low).map(({ name }) => name) };
    })()`);
  const closed = await look();
  for (const email of emails) {
    const [change] = find(await page.tree(), { role: "button", name: `Change access for ${email}` });
    if (change) await page.click(change);
    await page.settle();
  }
  const open = await look();
  await page.close();
  return { size: `${width} by ${height} with ${text} px text`, fits: open.width === width, drawn: open.text === text, closed: closed.rows, open: open.rows, low: open.low, width: open.width };
}

async function sharedDraft(cdp, origin, session, saveAsWriter, revoke) {
  const page = await tab(cdp, origin, session, [1280, 900], `(${between})();`);
  const group = "GET /api/foundry/recap/group";
  const writer = "somebody.with.a.long.address@example.test";
  const question = { role: "textbox", name: "Open question" };
  const seen = {};
  const opened = await page.open("/foundry");
  const [field] = find(opened.tree, question);
  seen.opened = opened.snapshot.includes(writer) && field?.value === "Who rang the drowned bell?";
  await saveAsWriter();
  const mine = "Who left the key?";
  if (field) await page.fill(field, mine);
  await until(page, says("document.body", "The draft was changed somewhere else"));
  const changed = await page.state();
  seen.conflict = page.requests.includes("409 PUT /api/foundry/recap/draft") &&
    find(changed.tree, question)[0]?.value === mine && changed.snapshot.includes("Who took the key?") &&
    changed.snapshot.includes('button "Use the saved draft"');

  await page.read(`window.turns[${JSON.stringify(group)}] = "refuse"`);
  await page.read('void document.dispatchEvent(new Event("visibilitychange"))');
  await until(page, says("document.body", "We couldn’t read the group just now."));
  const failed = await page.state();
  const [retry] = find(failed.tree, { role: "button", name: "Check again", within: "region=Group settings" });
  seen.isolated = Boolean(retry) && !failed.snapshot.includes(writer) && failed.snapshot.includes('link "Open Foundry"') &&
    failed.snapshot.includes('button "Start Foundry"') && find(failed.tree, question)[0]?.value === mine;

  await page.read(`window.turns[${JSON.stringify(group)}] = "hold"`);
  const before = page.requests.length;
  if (retry) await page.click(retry);
  const held = await until(page, "window.letGo") && page.requests.slice(before).includes(`200 ${group}`);
  revoke();
  await page.read('void document.dispatchEvent(new Event("visibilitychange"))');
  const lost = await until(page, says("document.body", "You can no longer start or stop Foundry."));
  await page.read("window.letGo?.()");
  const after = (await page.settle()).snapshot;
  seen.dropped = held && lost && after.includes('link "Open Foundry"') &&
    !after.includes(writer) && !after.includes("Group settings") && !after.includes("Write the recap") && !after.includes(mine);
  return seen;
}

module.exports = { answered, openRows, sharedDraft };
