import VisorKit

struct PullMergeChoice: Identifiable {
  let head: String

  var id: String { head }
}
