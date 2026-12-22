import AppKit
import VisorKit

struct InstalledExtension: Identifiable, Equatable {
  let id: String
  let name: String
  let folder: URL
  let isOn: Bool
  let seesPrivate: Bool
  let manifest: ExtensionManifest
  let icon: NSImage?

  init?(_ listed: [String: Any], seesPrivate: (String) -> Bool) {
    guard let id = listed["id"] as? String, let path = listed["path"] as? String else { return nil }

    let folder = URL(filePath: path, directoryHint: .isDirectory)

    guard let data = try? Data(contentsOf: folder.appending(path: "manifest.json")),
      let manifest = try? JSONDecoder().decode(ExtensionManifest.self, from: data)
    else { return nil }

    self.id = id
    self.folder = folder
    self.manifest = manifest
    name = listed["name"] as? String ?? id
    isOn = listed["enabled"] as? Bool ?? false
    self.seesPrivate = seesPrivate(id)
    icon = manifest.icon.flatMap { NSImage(contentsOf: folder.appending(path: $0)) }
  }

  func page(_ path: String) -> String {
    path.hasPrefix("chrome-extension://") ? path : "chrome-extension://\(id)/\(path.trimmingPrefix("/"))"
  }
}
