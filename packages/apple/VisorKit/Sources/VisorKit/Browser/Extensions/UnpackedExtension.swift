import Foundation

public struct UnpackedExtension: Equatable, Sendable {
  private struct Message: Decodable { let message: String }

  public let folder: URL
  public let manifest: ExtensionManifest
  public let name: String
  public let shortcuts: [ExtensionShortcut]

  public init?(in folder: URL) {
    guard let data = try? Data(contentsOf: folder.appending(path: "manifest.json")),
      let manifest = try? ExtensionManifest(json: data)
    else { return nil }

    let words = Self.words(in: folder, or: manifest.language)

    self.folder = folder
    self.manifest = manifest
    name = Self.read(manifest.name, words)
    shortcuts = manifest.shortcuts.map {
      ExtensionShortcut(command: $0.command, about: $0.about.map { Self.read($0, words) }, chord: $0.chord)
    }
  }

  private static func words(in folder: URL, or language: String?) -> [String: String] {
    var words: [String: String] = [:]

    for language in ["en_US", "en", language].compactMap(\.self) {
      let file = folder.appending(path: "_locales/\(language)/messages.json")
      let decoder = JSONDecoder()

      decoder.allowsJSON5 = true

      guard let data = try? Data(contentsOf: file),
        let messages = try? decoder.decode([String: Message].self, from: data)
      else { continue }

      words.merge(messages.map { ($0.key.lowercased(), $0.value.message) }) { first, _ in first }
    }

    return words
  }

  private static func read(_ text: String, _ words: [String: String]) -> String {
    guard text.hasPrefix("__MSG_"), text.hasSuffix("__") else { return text }

    return words[text.dropFirst(6).dropLast(2).lowercased()] ?? text
  }
}
