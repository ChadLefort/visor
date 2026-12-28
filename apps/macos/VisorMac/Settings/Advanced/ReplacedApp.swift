import AppKit

// oxlint-disable-next-line visor/comments -- macOS keeps an app running from memory after its files are replaced
/// An update puts the new Visor.app in this one's place while this one is still open.
enum ReplacedApp {
  private static let versionKey = "CFBundleShortVersionString"

  static func newVersion() -> String? {
    let info = NSDictionary(contentsOf: Bundle.main.bundleURL.appending(path: "Contents/Info.plist"))
    let installed = info?[versionKey] as? String

    return installed == Bundle.main.infoDictionary?[versionKey] as? String ? nil : installed
  }

  @MainActor
  static func reopen() {
    let opener = Process()

    opener.executableURL = URL(filePath: "/bin/sh")
    opener.arguments = [
      "-c",
      "for _ in $(/usr/bin/seq 300); do /bin/kill -0 \"$1\" 2>/dev/null || break; /bin/sleep 0.1; done; /usr/bin/open \"$2\"",
      "sh", String(ProcessInfo.processInfo.processIdentifier), Bundle.main.bundlePath,
    ]

    guard (try? opener.run()) != nil else { return }

    NSApp.terminate(nil)
  }
}
