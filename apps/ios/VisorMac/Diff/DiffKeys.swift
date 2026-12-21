import SwiftUI

struct DiffKeys {
  nonisolated struct Stamp: Equatable {
    let hasFiles: Bool
    let hasChanges: Bool
  }

  let hasFiles: Bool
  let stepFile: (Int) -> Void
  var stepChange: ((Int) -> Void)?

  var stamp: Stamp {
    Stamp(hasFiles: hasFiles, hasChanges: stepChange != nil)
  }
}

extension DiffKeys: PaneValue {}
