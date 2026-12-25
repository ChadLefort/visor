import Observation
import VisorKit

@Observable
final class ReviewDiff {
  let key: String
  let diff = Resource<WorkspaceDiff>()
  let patch = PatchReview()
  private(set) var scope: String = WorkspaceDiff.branchScope

  init(key: String) {
    self.key = key
  }

  func load(_ client: VisorClient?, scope nextScope: String? = nil) async {
    if let nextScope { scope = nextScope }

    let activeScope = scope

    await diff.load(client) { [key] in try await $0.workspaceDiff(key, scope: activeScope) }

    let files = await PatchFile.parsed(diff.value?.patch ?? "")

    guard scope == activeScope else { return }

    patch.show(files)
  }
}
