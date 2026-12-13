import SwiftUI
import VisorKit

struct RexHostFilterMenu: View {
  @Binding var chosen: Set<RexHostFilter>

  var body: some View {
    Menu {
      ForEach(RexHostFilter.allCases, id: \.self) { filter in
        Toggle(filter.label, isOn: $chosen.contains(filter))
      }

      if !chosen.isEmpty {
        Button("Clear filters", systemImage: "xmark") { chosen = [] }
      }
    } label: {
      FilterLabel(title: "Filter machines", active: !chosen.isEmpty)
    }
  }
}
