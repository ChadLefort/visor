import AppKit
import VisorKit

extension UnpackedExtension {
  var image: NSImage? { manifest.icon.flatMap { NSImage(contentsOf: folder.appending(path: $0)) } }
}

struct InstalledExtension: Identifiable, Equatable {
  let id: String
  let unpacked: UnpackedExtension
  let isOn: Bool
  let icon: NSImage?

  var name: String { unpacked.name }
  var manifest: ExtensionManifest { unpacked.manifest }

  init?(_ listed: [String: Any]) {
    guard let id = listed["id"] as? String, let path = listed["path"] as? String,
      let unpacked = UnpackedExtension(in: URL(filePath: path, directoryHint: .isDirectory))
    else { return nil }

    self.id = id
    self.unpacked = unpacked
    isOn = listed["enabled"] as? Bool ?? false
    icon = unpacked.image
  }

  func page(_ path: String) -> String {
    path.hasPrefix("chrome-extension://") ? path : "chrome-extension://\(id)/\(path.trimmingPrefix("/"))"
  }
}
