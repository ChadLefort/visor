import SwiftUI
import VisorKit

struct ProgressPanel: View {
  #if !os(macOS)
    @Environment(ConversationModel.self) private var model
  #endif
  let close: () -> Void
  let addRun: () -> Void

  var body: some View {
    #if os(macOS)
      MacProgressPanel(close: close, addRun: addRun)
    #else
      let todos = model.todos

      ScrollView {
        VStack(alignment: .leading, spacing: 14) {
          HStack {
            Label("Checklist", systemImage: "checklist").font(.subheadline.weight(.semibold)).foregroundStyle(
              Palette.muted)
            Text("\(todos.filter(\.done).count)/\(todos.count)").font(.caption.weight(.semibold)).padding(
              .horizontal, 7
            )
            .padding(.vertical, 2)
            .background(Palette.panelLight, in: .capsule)
            Spacer()
            Button("Close", systemImage: "chevron.up", action: close).labelStyle(.iconOnly).foregroundStyle(
              Palette.muted)
          }

          ProgressSections(addRun: addRun)
        }
        .padding(18)
      }
      .frame(maxHeight: 460)
      .fixedSize(horizontal: false, vertical: true)
      .controlGlass(in: .rect(cornerRadius: 24), interactive: false)
    #endif
  }
}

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
