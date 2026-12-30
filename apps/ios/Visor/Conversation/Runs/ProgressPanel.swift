import SwiftUI
import VisorKit

struct ProgressPanel: View {
  @Environment(ConversationModel.self) private var model
  let close: () -> Void
  let addRun: () -> Void

  var body: some View {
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
  }
}
