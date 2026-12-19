import Observation
import SwiftUI
import VisorKit

@Observable
final class ReviewDiff {
  let key: String
  let diff = Resource<WorkspaceDiff>()
  private(set) var files: [PatchFile] = []
  var folded: Set<String> = []
  var shown: String?
  private var viewed: Set<String>

  init(key: String) {
    self.key = key
    viewed = Set(UserDefaults.standard.stringArray(forKey: Self.storageKey(key)) ?? [])
  }

  func load(_ client: VisorClient?) async {
    await diff.load(client) { [key] in try await $0.workspaceDiff(key, scope: WorkspaceDiff.branchScope) }
    files = diff.value?.patch.map(PatchFile.parse) ?? []
    folded.formUnion(files.filter(isViewed).map(\.path))
  }

  var viewedCount: Int { files.count(where: isViewed) }

  func isViewed(_ file: PatchFile) -> Bool { viewed.contains(Self.fingerprint(file)) }

  func mark(_ file: PatchFile, viewed on: Bool) {
    let print = Self.fingerprint(file)

    DeskMotion.panel {
      if on {
        viewed.insert(print)
        folded.insert(file.path)
      } else {
        viewed.remove(print)
        folded.remove(file.path)
      }
    }

    let current = Set(files.map(Self.fingerprint))

    UserDefaults.standard.set(Array(viewed.intersection(current)), forKey: Self.storageKey(key))
  }

  func toggleFold(_ file: PatchFile) {
    DeskMotion.panel {
      if folded.remove(file.path) == nil { folded.insert(file.path) }
    }
  }

  func rows(_ file: PatchFile) -> [ReviewRow] {
    var index = 0

    return file.hunks.enumerated().flatMap { number, hunk in
      let prefix = "\(file.path):\(number)"

      return [ReviewRow(id: prefix, part: .hunk(hunk.header))]
        + hunk.lines.filter { $0.kind != .note }.map { line in
          defer { index += 1 }

          return ReviewRow(id: "\(prefix):\(index)", part: .line(line, index: index))
        }
    }
  }

  private static func storageKey(_ key: String) -> String { "review.viewed.\(key)" }

  // oxlint-disable-next-line visor/comments -- GitHub clears a viewed mark when a file's change changes
  /// As on GitHub, a viewed mark belongs to one version of a file's change and clears when it changes.
  private static func fingerprint(_ file: PatchFile) -> String {
    var hash: UInt64 = 0xcbf2_9ce4_8422_2325

    for line in file.hunks.flatMap(\.lines) {
      for byte in "\(line.kind)\u{0}\(line.text)\n".utf8 {
        hash = (hash ^ UInt64(byte)) &* 0x100_0000_01b3
      }
    }

    return "\(file.path):\(String(hash, radix: 36))"
  }
}

struct ReviewRow: DiffRow {
  let id: String
  let part: DiffPart
}
