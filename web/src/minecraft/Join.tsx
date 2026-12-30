import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { selectForCopy, TellSomeone } from "../TellSomeone";
import { DeviceGlyph } from "./art";
import { useRise } from "./BoardMotion";
import { canTellWorld, javaAddress, readyFor, segments, worldTellAddress, type Device, type World } from "./logic";

// The joining help (.impeccable/surfaces/route-minecraft.md): an explicit, reversible
// device choice, each world's connection values for it, and the steps in
// Minecraft. The Launcher shows the choice across the top of its board, each
// world's values in that world's column, and the steps under the board.
// Choosing a device never touches a server.

// Each choice says where it plays, so nobody needs to know their edition's
// name first.
const DEVICES: readonly { id: Device; label: string; hint: string }[] = [
  { id: "java", label: "Java Edition", hint: "Windows, Mac, Linux" },
  { id: "bedrock", label: "Bedrock", hint: "Computer, phone, tablet" },
  { id: "console", label: "Console help", hint: "Xbox, PlayStation, Switch" },
];

// The choice is remembered on this browser only, as a convenience.
const REMEMBERED = "minecraft-device";

function remembered(): Device | null {
  try {
    const v = window.localStorage.getItem(REMEMBERED);
    return DEVICES.some((d) => d.id === v) ? (v as Device) : null;
  } catch {
    return null;
  }
}

// useDevice holds the device choice, which three places follow: the tabs,
// each world's values and the steps. The remembered choice is read after the
// first paint, so the prerendered page and the browser agree.
export function useDevice() {
  const [device, setDevice] = useState<Device | null>(null);
  useEffect(() => {
    const d = remembered();
    if (d) setDevice(d);
  }, []);
  const choose = useCallback((d: Device, focus = false) => {
    setDevice(d);
    try {
      window.localStorage.setItem(REMEMBERED, d);
    } catch {
      // Not remembered; the choice still holds on this page.
    }
    if (focus) requestAnimationFrame(() => document.getElementById(`tab-${d}`)?.focus());
  }, []);
  return { device: device ?? "java", defaulted: device === null, choose };
}

type Choose = (d: Device, focus?: boolean) => void;

// The device choice: a radio group drawn as tabs, since choosing changes
// what each world's column and the steps show rather than opening a panel
// of its own. Arrow keys move the choice, as in any radio group. One
// seafoam marker underlines the chosen tab and travels to the next choice,
// its leading edge first; until the script has measured the tabs, the
// chosen tab draws its own underline (styles.css).
export function DeviceTabs({ device, defaulted, choose }: { device: Device; defaulted: boolean; choose: Choose }) {
  const list = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  // Where the marker was last sent: under which tab, and its two edges.
  const sent = useRef<{ device: Device; edges: string } | null>(null);

  // place puts the marker under the chosen tab's words: inside the tab's
  // padding, on the same whole pixels the tab's own underline takes. It
  // travels there only for a new choice; when the bar itself changes shape
  // it is simply moved.
  const place = useCallback(() => {
    const tabs = list.current;
    const bar = marker.current;
    const tab = tabs?.querySelector<HTMLElement>(`#tab-${device}`);
    if (!tabs || !bar || !tab) return;
    const box = tab.getBoundingClientRect();
    const pad = getComputedStyle(tab);
    const start = tabs.getBoundingClientRect().left;
    const whole = (x: number) => Math.round(x * window.devicePixelRatio) / window.devicePixelRatio;
    const left = whole(box.left + parseFloat(pad.paddingLeft)) - start;
    const right = whole(box.right - parseFloat(pad.paddingRight)) - start;
    const edges = `${left.toFixed(2)} ${right.toFixed(2)}`;
    const from = sent.current;
    if (from?.device === device && from.edges === edges) return;
    const index = (d: Device) => DEVICES.findIndex((x) => x.id === d);
    tabs.dataset.marker = String(from && from.device !== device ? Math.sign(index(device) - index(from.device)) : 0);
    bar.style.setProperty("--mc-marker-l", `${left}px`);
    bar.style.setProperty("--mc-marker-r", `${right}px`);
    sent.current = { device, edges };
  }, [device]);

  useLayoutEffect(place, [place]);
  useEffect(() => {
    const tabs = list.current;
    if (!tabs || typeof ResizeObserver !== "function") return;
    const watch = new ResizeObserver(place);
    watch.observe(tabs);
    for (const tab of tabs.querySelectorAll(".mc-tab")) watch.observe(tab);
    return () => watch.disconnect();
  }, [place]);

  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const i = DEVICES.findIndex((d) => d.id === device);
    const to =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? (i + 1) % DEVICES.length
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? (i - 1 + DEVICES.length) % DEVICES.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? DEVICES.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    choose(DEVICES[to].id, true);
  };
  return (
    <div ref={list} className="mc-tabs" role="radiogroup" aria-labelledby="mc-device-question" onKeyDown={onKey}>
      {DEVICES.map((d) => (
        <button
          key={d.id}
          id={`tab-${d.id}`}
          className="mc-tab"
          type="button"
          role="radio"
          aria-label={d.label}
          aria-describedby={`hint-${d.id}`}
          aria-checked={device === d.id}
          tabIndex={device === d.id ? 0 : -1}
          onClick={() => choose(d.id)}
        >
          <DeviceGlyph device={d.id} />
          <span className="mc-tab-text">
            <span className="mc-tab-label">{d.label}</span>
            <span id={`hint-${d.id}`} className="mc-tab-hint">
              {d.hint}
              {d.id === "java" && <span className="mc-tab-default" aria-hidden={!defaulted}>Default</span>}
            </span>
          </span>
        </button>
      ))}
      <span ref={marker} className="mc-tab-marker" aria-hidden="true" />
    </div>
  );
}

const ADD_SERVER = { java: "Multiplayer → Add Server", bedrock: "Play → Servers → Add Server" };

export function JoinSteps({
  worlds, device, choose, back,
}: {
  worlds: readonly World[];
  device: Device;
  choose: Choose;
  back: ReactNode;
}) {
  const named = worlds.some((w) => w.id);
  const ready = worlds.find((w) => readyFor(w, device));
  const example = (ready ?? worlds.find((w) => device !== "console" && w.connection[device]))?.name;
  return (
    <>
      <div className="mc-before">
        <h3>Before you join</h3>
        <p>
          Allow multiplayer on your Minecraft account. Your Lobby sign-in doesn’t add that account to the {named ? "Worlds" : "server"}.
        </p>
        <p>{named ? "Empty Worlds turn themselves off after a while." : "An empty server turns itself off after a while."}</p>
        {device !== "console" && (
          <details className="mc-trouble">
            <summary>Can’t join?</summary>
            <p>
              Check that {named ? "your World" : "the server"} says Ready to join. Use the account Craig added and allow multiplayer.
              {device === "bedrock"
                ? " Check that you used the Bedrock address and entered the port separately."
                : " Check that you used the Java address, including any port after the colon."}{" "}
              If you still can’t connect, tell Craig which {named ? "World and " : ""}device you tried.
            </p>
          </details>
        )}
        {device !== "console" && (
          <p>
            <strong>Xbox, PlayStation or Switch?</strong>{" "}
            <button type="button" className="mc-text-button" onClick={() => choose("console", true)}>
              See console help
            </button>
          </p>
        )}
      </div>

      <Panel id="java" shown={device}>
        <p id="lead-java" className="mc-guide-lead">
          {ready
            ? "Open Minecraft Java Edition."
            : `When ${named ? "a World" : "the server"} is ready and has an address, open Minecraft Java Edition.`}
        </p>
        <Steps>
          <li>
            <span>
              Choose <strong>{ADD_SERVER.java}</strong>.
            </span>
          </li>
          <li>
            {named ? (
              <span>
                Name it after the World{example && `, such as ${example},`} and paste that World’s address into{" "}
                <strong>Server Address</strong>. Add each World you play the same way, once.
              </span>
            ) : (
              <span>
                Type or paste the address into <strong>Server Address</strong>.
              </span>
            )}
          </li>
          <li>
            <span>
              Choose <strong>Done</strong>, then <strong>Join Server</strong>.
            </span>
          </li>
        </Steps>
        {back}
      </Panel>

      <Panel id="bedrock" shown={device}>
        <p id="lead-bedrock" className="mc-guide-lead">
          {ready
            ? "Open Minecraft on your computer, phone or tablet."
            : `When ${named ? "a World" : "the server"} is ready and has an address, open Minecraft on your computer, phone or tablet.`}
        </p>
        <Steps>
          <li>
            <span>
              Choose <strong>{ADD_SERVER.bedrock}</strong>.
            </span>
          </li>
          <li>
            {named ? (
              <span>
                Give it the World’s name{example && `, such as ${example}`}, then enter that World’s address and port. Add each World
                you play the same way, once.
              </span>
            ) : (
              <span>Give it a name{example && `, such as ${example}`}, then enter the address and port shown here.</span>
            )}
          </li>
          <li>
            <span>
              Choose <strong>Save</strong>, then pick the server to join.
            </span>
          </li>
        </Steps>
        {back}
      </Panel>

      <Panel id="console" shown={device}>
        <div className="mc-console">
          <p id="lead-console" className="mc-guide-lead">Playing on Xbox, PlayStation or Switch? Console setup needs extra help.</p>
          <p>
            Consoles don’t have the <strong>Add Server</strong> option that Bedrock has on computers, phones and
            tablets, so the Bedrock steps don’t work there.
          </p>
          <p className="mc-unconfirmed">
            Joining {named ? "these Worlds" : "this server"} from your console hasn’t been confirmed yet.
          </p>
          <p>
            For now, play from a computer, phone or tablet with the Java Edition or Bedrock steps. Your console may also
            need its own online membership for multiplayer.
          </p>
        </div>
      </Panel>

    </>
  );
}

// One world's connection values for the chosen device, in that world's
// column beside its state and Start or Stop. Its Copy buttons share one feedback line
// under the values. A ready world's Copy address takes the custard face;
// every other Copy stays quiet.
export function WorldValues({
  world,
  device,
  named,
  onCopied,
}: {
  world: World;
  device: Device;
  named: boolean;
  // Called when the ready world's address really reached the clipboard.
  onCopied?: () => void;
}) {
  const ready = world.state === "ready";
  // Joining follows only from a world that is stopped or on its way up.
  const joinAfter = world.state === "stopped" || world.state === "starting";
  const name = named ? world.name : undefined;
  const values: Copyable[] =
    device === "java"
      ? [
          {
            label: name ? "Java address" : "Server address",
            value: world.connection.java ? javaAddress(world.connection.java) : undefined,
            copy: "Copy address",
            copyFor: name ? `Copy address, Java, ${name}` : undefined,
            copied: name ? `${name}’s address copied.` : "Address copied.",
            press: ready,
          },
        ]
      : device === "bedrock"
        ? [
            {
              label: name ? "Bedrock address" : "Server address",
              value: world.connection.bedrock?.address,
              copy: "Copy address",
              copyFor: name ? `Copy address, Bedrock, ${name}` : undefined,
              copied: name ? `${name}’s address copied.` : "Address copied.",
              press: ready,
            },
            {
              label: "Port",
              value: world.connection.bedrock ? String(world.connection.bedrock.port) : undefined,
              copy: "Copy port",
              copyFor: name ? `Copy port, ${name}` : undefined,
              copied: name ? `${name}’s port copied.` : "Port copied.",
              press: false,
            },
          ]
        : [];
  const key = `${world.id ?? ""}:${device}:${values.map((v) => v.value ?? "").join(" ")}`;
  const { outcome, copy, texts } = useCopy(key, onCopied);
  const tell = canTellWorld(world);
  const tellAddr = worldTellAddress(world.connection, device);
  const tellControl = tell && (
    <div className="mc-tell">
      <h3>Tell someone {name ?? "the server"} is up</h3>
      <TellSomeone
        key={key}
        target={{ kind: "world", name, address: tellAddr }}
        pagePath="/minecraft"
        context={name}
      />
    </div>
  );
  // Copy address rises onto its coral base as its world turns ready while
  // the page is open: the custard has moved from Start to here.
  const custard = useRef<HTMLButtonElement>(null);
  useRise(custard, ready);

  if (device === "console") return tellControl;

  const has = Boolean(values[0]?.value);
  const missing = world.connection.java
    ? "Choose Java Edition for its address."
    : world.connection.bedrock
      ? "Choose Bedrock for its address and port."
      : "Connection details unavailable";
  return (
    <div className="mc-join-values" data-setup={!ready || undefined}>
      {values.map((v) => {
        if (!has && v !== values[0]) return null;
        const where = `${world.id ?? ""}:${v.label}`;
        return (
          <div key={v.label} className="mc-value">
            <p className="mc-value-label">
              {v.label}
              {has && v === values[1] && <span className="mc-value-when">Note the port too. Copy address leaves it out.</span>}
              {has && !ready && v === values[0] && (
                <span className="mc-value-when">{joinAfter ? "Join after it’s ready" : "Save for later"}</span>
              )}
            </p>
            {v.value ? (
              <div className="mc-value-row">
                {/* The parts are seen and the whole value is read, as one
                    piece. Copying by hand selects the parts, so it sits
                    outside them and is never copied. */}
                <span className="visually-hidden mc-value-whole">{v.value}</span>
                <span
                  ref={(el) => {
                    if (el) texts.current.set(where, el);
                    else texts.current.delete(where);
                  }}
                  className="mc-value-text"
                  aria-hidden="true"
                >
                  {segments(v.value).map((part, j) => (
                    <span key={j} className="mc-seg">
                      {part}
                    </span>
                  ))}
                </span>
                <button
                  ref={v.press ? custard : undefined}
                  type="button"
                  className={v.press ? "tactile tactile-small mc-copy" : "quiet-button mc-copy"}
                  aria-label={v.copyFor}
                  onClick={() => void copy(where, v)}
                >
                  {v.copy}
                </button>
              </div>
            ) : (
              <p className="mc-value-missing">{missing}</p>
            )}
          </div>
        );
      })}
      {/* What a copy came to slides up into its line, and "copied" lets go
          just before it clears. Each copy says it afresh. */}
      <p className="mc-copy-outcome" role="status">
        {outcome && (
          <span
            className="mc-said"
            data-lasts={outcome.manual ? "" : undefined}
            style={{ "--said-for": `${COPIED_FOR_MS}ms` } as CSSProperties}
          >
            {outcome.text}
          </span>
        )}
      </p>
      {ready && has && (
        <div>
          <p className="mc-next-step">In Minecraft, choose <strong>{ADD_SERVER[device]}</strong>.</p>
          <a href="#join-title" className="mc-join-link">
            How to join with {device === "java" ? "Java Edition" : "Bedrock"}
          </a>
        </div>
      )}
      {tellControl}
    </div>
  );
}

// The help for one device, shown while it is chosen, and named by its own
// first line.
function Panel({ id, shown, children }: { id: Device; shown: Device; children: ReactNode }) {
  return (
    <div className="mc-panel" role="region" aria-labelledby={`lead-${id}`} hidden={id !== shown}>
      {children}
    </div>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="mc-steps" role="list">{children}</ol>;
}

type Copyable = {
  label: string;
  value: string | undefined;
  copy: string; // the button's words
  // The button's name, saying which edition and world after the words on
  // it, so it starts with what a voice user reads there (WCAG 2.5.3).
  copyFor?: string;
  copied: string;
  press: boolean;
};

const COPIED_FOR_MS = 4000;
type Outcome = { text: string; manual?: string } | null;

// useCopy copies a value and says how it went. New values (key) start
// without old feedback. Copying never claims to reach another device; when
// the clipboard refuses, the value is selected so it can be copied by hand.
function useCopy(key: string, onCopied?: () => void) {
  const [outcome, setOutcome] = useState<Outcome>(null);
  const texts = useRef(new Map<string, HTMLSpanElement>());
  // New values start without old feedback from the very render that shows
  // them. Cleared a moment later instead, the old line would still be there
  // as the rows are measured to settle, and they would land a line too tall.
  const [saidFor, setSaidFor] = useState(key);
  if (saidFor !== key) {
    setSaidFor(key);
    setOutcome(null);
  }
  useEffect(() => {
    if (!outcome) return;
    if (outcome.manual) {
      const value = texts.current.get(outcome.manual);
      if (value) return selectForCopy(value, () => setOutcome(null));
      return;
    }
    const t = window.setTimeout(() => setOutcome(null), COPIED_FOR_MS);
    return () => window.clearTimeout(t);
  }, [outcome]);
  const copy = async (where: string, { value, copied, press }: Copyable) => {
    if (!value) return;
    setOutcome(null);
    try {
      await navigator.clipboard.writeText(value);
      setOutcome({ text: copied });
      if (press) onCopied?.();
    } catch {
      if (texts.current.get(where)?.textContent === value)
        setOutcome({ text: "Copying didn’t work here. It’s selected above: copy it yourself.", manual: where });
    }
  };
  return { outcome, copy, texts };
}
