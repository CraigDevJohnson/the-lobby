// Opens pages in WebKit, the engine of Safari, as this Mac has it. webkit.js
// starts it and says why. A line in is an order and a line out is its answer:
//   {"id": 1, "view": "a", "open": "http://127.0.0.1:8080/", "early": "a script for every page to run first"}
//   {"id": 2, "view": "a", "read": "document.title"}
//   {"id": 3, "view": "a", "close": true}
import AppKit
import WebKit

let app = NSApplication.shared
// No icon in the Dock, and no place in front of the person's own windows.
app.setActivationPolicy(.prohibited)

var windows: [String: NSWindow] = [:]

func say(_ answer: [String: Any]) {
  let line = try! JSONSerialization.data(withJSONObject: answer)
  FileHandle.standardOutput.write(line + Data("\n".utf8))
}

func open(_ address: URL, as view: String, early: String, cookies: [String: String], rules: WKContentRuleList, done: @escaping () -> Void) {
  let setup = WKWebViewConfiguration()
  // A store of its own, so no view has a file from the one before.
  setup.websiteDataStore = WKWebsiteDataStore(forIdentifier: UUID())
  setup.userContentController.add(rules)
  setup.userContentController.addUserScript(WKUserScript(source: early, injectionTime: .atDocumentStart, forMainFrameOnly: true))
  setup.preferences.inactiveSchedulingPolicy = .none
  let size = NSRect(x: 0, y: 0, width: 1280, height: 900)
  let page = WKWebView(frame: size, configuration: setup)
  // WebKit slows a page that is in no window, so it has one, off the screen.
  let window = NSWindow(contentRect: size.offsetBy(dx: -4000, dy: -4000), styleMask: .borderless, backing: .buffered, defer: false)
  window.isReleasedWhenClosed = false
  window.contentView = page
  window.orderBack(nil)
  windows[view] = window
  let group = DispatchGroup()
  let cookieStore = setup.websiteDataStore.httpCookieStore
  for (name, value) in cookies {
    if let cookie = HTTPCookie(properties: [
      .domain: address.host ?? "127.0.0.1",
      .path: "/",
      .name: name,
      .value: value,
    ]) {
      group.enter()
      cookieStore.setCookie(cookie) { group.leave() }
    }
  }
  group.notify(queue: .main) {
    page.load(URLRequest(url: address))
    done()
  }
}

func follow(_ order: [String: Any], rules: WKContentRuleList) {
  let id = order["id"]!
  let view = order["view"] as! String
  if let address = order["open"] as? String {
    let cookies = order["cookies"] as? [String: String] ?? [:]
    open(URL(string: address)!, as: view, early: order["early"] as! String, cookies: cookies, rules: rules) {
      say(["id": id])
    }
  } else if let expression = order["read"] as? String {
    (windows[view]!.contentView as! WKWebView).evaluateJavaScript(expression) { value, error in
      say(["id": id, "value": value ?? NSNull(), "error": error?.localizedDescription ?? NSNull()])
    }
  } else {
    windows.removeValue(forKey: view)?.close()
    say(["id": id])
  }
}

// The site uses 127.0.0.1 and the Access sign-in page uses localhost.
// Match through the slash after the port so neither can be URL user info.
let store = WKContentRuleListStore(url: URL(fileURLWithPath: CommandLine.arguments[1]))!
let onlyHere = """
  [{"trigger": {"url-filter": ".*"}, "action": {"type": "block"}},
   {"trigger": {"url-filter": "^(blob:)?http://127\\\\.0\\\\.0\\\\.1:[0-9]+/"}, "action": {"type": "ignore-previous-rules"}},
   {"trigger": {"url-filter": "^http://localhost:[0-9]+/"}, "action": {"type": "ignore-previous-rules"}}]
  """
store.compileContentRuleList(forIdentifier: "only-here", encodedContentRuleList: onlyHere) { rules, error in
  guard let rules else { fatalError("\(error!)") }
  say(["ready": true])
  Thread.detachNewThread {
    while let line = readLine() {
      let order = try! JSONSerialization.jsonObject(with: Data(line.utf8)) as! [String: Any]
      DispatchQueue.main.async { follow(order, rules: rules) }
    }
    exit(0)
  }
}
app.run()
