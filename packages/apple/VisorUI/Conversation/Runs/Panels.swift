import SwiftUI
import VisorKit

extension View {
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

struct RowMenu<Items: View>: View {
  let title: String
  @ViewBuilder let items: () -> Items

  init(_ title: String, @ViewBuilder items: @escaping () -> Items) {
    self.title = title
    self.items = items
  }

  var body: some View {
    #if os(macOS)
      MoreMenu(title, items: items).labelStyle(QuietIconLabel()).buttonStyle(QuietButtonStyle())
    #else
      Menu(content: items) {
        Image(systemName: "ellipsis").frame(width: 32, height: 32)
      }
      .glassButton().buttonBorderShape(.circle).hint(title)
    #endif
  }
}
