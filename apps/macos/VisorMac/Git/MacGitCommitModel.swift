import Observation
import VisorKit

@Observable
final class MacGitCommitModel {
  let target: GitTarget
  private(set) var commitID: String
  let commit = Resource<GitCommit>()
  let patch = PatchReview()
  private(set) var binaryFiles: [String] = []
  private(set) var unreadableFiles: [String] = []
  private(set) var loadingPatches = false
  private(set) var patchFailure: String?

  init(target: GitTarget, commitID: String) {
    self.target = target
    self.commitID = commitID
  }

  func load(_ client: VisorClient?, commitID nextID: String? = nil) async {
    if let nextID { commitID = nextID }

    let activeID = commitID
    let target = target

    patch.show([])
    binaryFiles = []
    unreadableFiles = []
    patchFailure = nil

    await commit.load(client) { try await $0.gitCommit(target, id: activeID) }

    guard let client, let loaded = commit.value else { return }

    loadingPatches = true
    defer { loadingPatches = false }

    var diffsByPath: [String: GitFileDiff] = [:]
    var failed: [String] = []

    await withTaskGroup(of: (String, Result<GitFileDiff, Error>).self) { group in
      for file in loaded.files {
        group.addTask {
          do {
            return (file.path, .success(try await client.gitCommitFile(target, id: activeID, path: file.path)))
          } catch {
            return (file.path, .failure(error))
          }
        }
      }

      for await (path, result) in group {
        switch result {
        case .success(let diff): diffsByPath[path] = diff
        case .failure: failed.append(path)
        }
      }
    }

    guard commitID == activeID else { return }

    var parsed: [PatchFile] = []
    var binaries: [String] = []

    for entry in loaded.files {
      guard let diff = diffsByPath[entry.path] else { continue }

      if diff.binary {
        binaries.append(entry.path)
        continue
      }

      let patchFiles = await PatchFile.parsed(diff.patch)

      if patchFiles.isEmpty {
        var placeholder = PatchFile(path: entry.path)
        placeholder.from = entry.oldPath
        placeholder.change = entry.change
        parsed.append(placeholder)
      } else {
        parsed.append(contentsOf: patchFiles)
      }
    }

    patch.show(parsed)
    binaryFiles = binaries
    unreadableFiles = failed.sorted()

    if !failed.isEmpty, parsed.isEmpty {
      patchFailure = "Couldn't read the diff for \(failed.joined(separator: ", "))."
    }
  }
}
