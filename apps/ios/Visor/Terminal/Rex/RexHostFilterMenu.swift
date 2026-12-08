import SwiftUI
import VisorKit

struct RexHostFilterMenu: View {
  @Binding var chosen: Set<RexHostFilter>

  var body: some View {
    Menu {
      ForEach(RexHostFilter.allCases, id: \.self) { filter in
        Toggle(filter.label, isOn: $chosen.contains(filter)).menuActionDismissBehavior(.disabled)
      }

      if !chosen.isEmpty {
        Button("Clear filters", systemImage: "xmark") { chosen = [] }
      }
    } label: {
      Label("Filter machines", systemImage: "line.3.horizontal.decrease")
        .foregroundStyle(chosen.isEmpty ? Palette.text : Palette.accent)
    }
  }
}
