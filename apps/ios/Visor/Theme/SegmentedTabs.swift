import SwiftUI

extension View {
  func segmentedTabs<Value: Equatable>(_ selection: Value) -> some View {
    pickerStyle(.segmented).sensoryFeedback(.selection, trigger: selection)
  }
}
