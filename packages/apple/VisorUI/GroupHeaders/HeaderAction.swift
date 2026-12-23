import SwiftUI

nonisolated let headerPlusSize: CGFloat = 32

struct HeaderAction: Identifiable {
  let label: String
  let run: () -> Void

  var id: String { label }
}
