import SwiftUI
import VisorKit

extension View {
  func rowMenu(_ label: String) -> some View {
    #if os(macOS)
      menuStyle(.button).buttonStyle(QuietButtonStyle()).menuIndicator(.hidden).fixedSize()
        .accessibilityLabel(label).hint(label)
    #else
      glassButton().buttonBorderShape(.circle).hint(label)
    #endif
  }

  func combinesRuns(_ runs: Binding<[Run]>) -> some View {
    sheet(isPresented: Binding(get: { !runs.wrappedValue.isEmpty }, set: { if !$0 { runs.wrappedValue = [] } })) {
      CombineSheet(runs: runs.wrappedValue)
    }
  }
}

struct TodoAgent: View {
  let agent: StageAgent

  var body: some View {
    HStack(spacing: 6) {
      SubagentIcon(icon: agent.icon, role: agent.role, color: agent.color, size: 13)
      Text(agent.name).font(.footnote.weight(.semibold)).lineLimit(1)
    }
    .foregroundStyle(Palette.named(agent.tone))
  }
}
