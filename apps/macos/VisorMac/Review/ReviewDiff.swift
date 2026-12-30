import Observation
import VisorKit

@Observable
final class ReviewDiff {
  let key: String
  let diff = Resource<WorkspaceDiff>()
  let patch = PatchReview()
  private(set) var comments: ReviewComments?
  private(set) var scope: String = WorkspaceDiff.branchScope

  init(key: String) {
    self.key = key
  }

  func openComments(in folder: String) {
    guard comments?.page.directory != folder else { return }

    comments = ReviewComments(folder: folder, scope: scope)
  }

  func load(_ client: VisorClient?, scope nextScope: String? = nil) async {
    if let nextScope {
      scope = nextScope
      comments?.compare(nextScope)
    } else if let page = comments?.page {
      Task { await page.refresh() }
    }

    let activeScope = scope

    await diff.load(client) { [key] in try await $0.workspaceDiff(key, scope: activeScope) }

    let files = await PatchFile.parsed(diff.value?.patch ?? "")

    guard scope == activeScope else { return }

    patch.show(files)
  }
}
