import SwiftUI
import VisorKit

enum LinkedSheet: Identifiable {
  case menu, checks, picker, vm

  var id: Self { self }
}

extension View {
  func linkedSheets(_ items: LinkedItems, sheet: Binding<LinkedSheet?>, edge: Edge) -> some View {
    modifier(LinkedSheets(items: items, sheet: sheet, edge: edge))
  }
}

private struct LinkedSheets: ViewModifier {
  @Environment(ConversationModel.self) private var model
  let items: LinkedItems
  @Binding var sheet: LinkedSheet?
  let edge: Edge

  func body(content: Content) -> some View {
    content.anchoredPopover(item: $sheet, arrowEdge: edge) { shown in
      Group {
        switch shown {
        case .menu: LinkedMenu(items: items, sheet: $sheet)
        case .checks: checks
        case .picker: ChatLinkPicker()
        case .vm: if let folder = items.vmFolder { VmPanel(folder: folder) { sheet = nil } }
        }
      }
      .environment(model)
    }
  }

  @ViewBuilder private var checks: some View {
    if let pull = items.shownPull, let detail = items.detail(pull) {
      PullChecksView(repository: detail.pull.repository, checks: detail.checks) { await items.refresh(pull) }
        .frame(width: 960, height: 600)
    }
  }
}
