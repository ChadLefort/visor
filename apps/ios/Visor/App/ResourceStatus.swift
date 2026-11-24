import SwiftUI
import VisorKit

struct ResourceStatus<Value>: View {
  let resource: Resource<Value>
  let failure: String
  var symbol = "exclamationmark.triangle"
  /// The screen draws its own ghost while it first reads, so this shows only a failure.
  var ghosted = false

  var body: some View {
    if let problem = resource.problem, resource.value == nil {
      ContentUnavailableView(failure, systemImage: symbol, description: Text(problem))
    } else if resource.value == nil, !ghosted {
      SentinelLoading(size: 56)
    }
  }
}
