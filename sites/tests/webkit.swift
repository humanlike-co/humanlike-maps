// The scenes of look.mjs in Apple's own browser engine, in a window beyond the edge of the screen that never takes the focus.
// swiftc -O tests/webkit.swift -o /tmp/webkit && /tmp/webkit dist tests/scenes.json /tmp/pictures [names of scenes …]
// The services are asked for real. A `site` that ends in .html is any other page below the folder: `/tmp/webkit .. …` with "ui/index.html"
// Online sites: their two addresses in place of the folder, Apple's style first: `/tmp/webkit https://one.example,https://two.example …`
import AppKit
import WebKit

struct Scene: Decodable {
  let name: String, site: String
  var width: Double?, height: Double?, dark: Bool?, at: String?
  let steps: [[Step]]
  enum Keys: String, CodingKey { case name, site, width, height, dark, at, steps = "do" }
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    name = try c.decode(String.self, forKey: .name); site = try c.decode(String.self, forKey: .site)
    width = try c.decodeIfPresent(Double.self, forKey: .width); height = try c.decodeIfPresent(Double.self, forKey: .height)
    dark = try c.decodeIfPresent(Bool.self, forKey: .dark); at = try c.decodeIfPresent(String.self, forKey: .at)
    steps = try c.decode([[Step]].self, forKey: .steps)
  }
}
enum Step: Decodable {
  case text(String), number(Double)
  init(from decoder: Decoder) throws { let c = try decoder.singleValueContainer(); if let n = try? c.decode(Double.self) { self = .number(n) } else { self = .text(try c.decode(String.self)) } }
  var text: String { if case .text(let t) = self { t } else { "" } }
  var number: Double { if case .number(let n) = self { n } else { 0 } }
}

@MainActor final class Runner: NSObject, NSApplicationDelegate, WKScriptMessageHandler {
  let folder: URL, online: [URL], scenes: [Scene], out: URL
  var notes: [String] = []
  init(folder: String, scenes: [Scene], out: URL) {
    self.folder = URL(fileURLWithPath: folder).absoluteURL; self.scenes = scenes; self.out = out
    online = folder.hasPrefix("https://") ? folder.split(separator: ",").compactMap { URL(string: String($0)) } : []
  }
  func applicationDidFinishLaunching(_: Notification) { Task { for s in scenes { await run(s) }; NSApp.terminate(nil) } }
  func userContentController(_: WKUserContentController, didReceive m: WKScriptMessage) { let t = "\(m.body)"; if !notes.contains(t) { notes.append(t) } }

  func js(_ web: WKWebView, _ code: String) async -> String? {
    do { let r = try await web.callAsyncJavaScript(code, contentWorld: .page); return r.map { "\($0)" } } catch { return "ERROR \((error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? error)" }
  }
  func rest(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }

  func run(_ s: Scene) async {
    notes = []
    let start = Date(), size = NSSize(width: s.width ?? 1440, height: s.height ?? 900), set = WKWebViewConfiguration()
    set.websiteDataStore = .nonPersistent()
    set.userContentController.add(self, name: "note")
    set.userContentController.addUserScript(WKUserScript(source: """
      const tell = (t) => webkit.messageHandlers.note.postMessage(t)
      addEventListener('error', (e) => tell('error ' + (e.message ?? ('no ' + (e.target?.src ?? e.target?.href)))), true)
      addEventListener('unhandledrejection', (e) => tell('unhandled ' + (e.reason?.message ?? e.reason)))
      for (const k of ['warn', 'error']) { const was = console[k]; console[k] = (...a) => { tell(k + ' ' + a.map((x) => x?.message ?? String(x)).join(' ').slice(0, 220)); was(...a) } }
      """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    let web = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: set)
    if web.responds(to: Selector(("_setWindowOcclusionDetectionEnabled:"))) { web.setValue(false, forKey: "windowOcclusionDetectionEnabled") }
    let window = NSWindow(contentRect: NSRect(origin: NSPoint(x: -12000, y: -12000), size: size), styleMask: [.borderless], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.appearance = NSAppearance(named: s.dark == true ? .darkAqua : .aqua)
    window.contentView = web
    window.orderBack(nil)
    let page = online.isEmpty ? folder.appendingPathComponent(s.site.hasSuffix(".html") ? s.site : "\(s.site)-style/index.html") : online[s.site == "google" ? online.count - 1 : 0]
    var address = URLComponents(url: page.absoluteURL, resolvingAgainstBaseURL: true)!
    if let at = s.at { address.percentEncodedFragment = String(at.dropFirst()) }
    if online.isEmpty { web.loadFileURL(address.url!, allowingReadAccessTo: page.deletingLastPathComponent()) } else { web.load(URLRequest(url: address.url!)) }
    var ready = false
    for _ in 0 ..< 120 where !ready { await rest(0.25); ready = await js(web, "return !!(globalThis.app?.map ?? globalThis.map)?.isStyleLoaded?.()") == "1" }
    if !ready { notes.append("the map did not get ready") }
    let took = Date().timeIntervalSince(start)
    for step in s.steps {
      let what = step[0].text, a = step.dropFirst().first
      switch what {
      case "wait": await rest(a!.number / 1000)
      case "idle": _ = await js(web, "await app.settled(9000)")
      case "js": if let r = await js(web, a!.text), r != "<null>" { notes.append("js → \(r.prefix(700))") }
      case "click": if let r = await js(web, "const e = document.querySelector(\(quoted(a!.text))); if (!e) return 'nothing to click: ' + \(quoted(a!.text)); e.click()"), r.contains("nothing") || r.hasPrefix("ERROR") { notes.append(r) }
      case "type": _ = await js(web, "const e = document.querySelector(\(quoted(a!.text))); e.focus(); for (const c of \(quoted(step[2].text))) { e.value += c; e.dispatchEvent(new InputEvent('input', { bubbles: true, data: c })); await new Promise((r) => setTimeout(r, 60)) }")
      case "key": _ = await js(web, "document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: \(quoted(a!.text)), bubbles: true, cancelable: true }))")
      case "shot": await shot(web, window, a!.text)
      case "hover": _ = await js(web, "const e = document.querySelector(\(quoted(a!.text))); for (const t of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'mousemove']) e?.dispatchEvent(new MouseEvent(t, { bubbles: !t.endsWith('enter') }))")
      case "right", "tap": _ = await js(web, "const x = \(a!.number), y = \(step[2].number), e = document.elementFromPoint(x, y), at = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: \(what == "right" ? 2 : 0) }; for (const t of \(what == "right" ? "['mousedown', 'contextmenu', 'mouseup']" : "['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']")) e.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, at))")
      case "print": break
      default: notes.append("what is \(what)?")
      }
    }
    window.close()
    print("\(s.name) ready after \(String(format: "%.1f", took)) s, all \(String(format: "%.0f", Date().timeIntervalSince(start))) s" + notes.map { "\n  \($0)" }.joined())
    fflush(stdout)
  }
  func quoted(_ t: String) -> String { String(data: try! JSONEncoder().encode(t), encoding: .utf8)! }
  // the window as the screen would show it, with the blur behind glass; the engine's own picture leaves that out
  typealias Grab = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
  func grab(_ window: NSWindow) -> CGImage? {
    guard let f = dlsym(dlopen(nil, RTLD_NOW), "CGWindowListCreateImage") else { return nil }
    return unsafeBitCast(f, to: Grab.self)(.null, 1 << 3, UInt32(window.windowNumber), 1 << 0 | 1 << 3)?.takeRetainedValue()
  }
  func shot(_ web: WKWebView, _ window: NSWindow, _ name: String) async {
    if let real = grab(window), real.width > 100, let jpg = NSBitmapImageRep(cgImage: real).representation(using: .jpeg, properties: [.compressionFactor: 0.82]) { try? jpg.write(to: out.appendingPathComponent("\(name).jpg")); return }
    notes.append("the engine's own picture: \(name)")
    let set = WKSnapshotConfiguration(); set.afterScreenUpdates = true
    guard let picture = try? await web.takeSnapshot(configuration: set), let tiff = picture.tiffRepresentation, let map = NSBitmapImageRep(data: tiff), let jpg = map.representation(using: .jpeg, properties: [.compressionFactor: 0.82]) else { notes.append("no picture \(name)"); return }
    try? jpg.write(to: out.appendingPathComponent("\(name).jpg"))
  }
}

let given = CommandLine.arguments
let wanted = Set(given.dropFirst(4))
let scenes = try JSONDecoder().decode([Scene].self, from: Data(contentsOf: URL(fileURLWithPath: given[2]))).filter { wanted.isEmpty || wanted.contains($0.name) }
let out = URL(fileURLWithPath: given[3])
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let runner = MainActor.assumeIsolated { Runner(folder: given[1], scenes: scenes, out: out) }
app.delegate = runner
app.run()
