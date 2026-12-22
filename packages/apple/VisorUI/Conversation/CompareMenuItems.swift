import SwiftUI
import VisorKit

struct CompareMenuItems: View {
  let changes: DiffChangesReport
  let compare: (String) -> Void
  let canPickCommit: Bool
  let pickCommit: () -> Void

  var body: some View {
    Picker("Compare", selection: Binding(get: { changes.scope }, set: { compare($0) })) {
      ForEach(changes.scopes) { Text($0.label).tag($0.id) }
    }
    .pickerStyle(.inline)

    Button("Against a commit…", systemImage: "clock.arrow.circlepath", action: pickCommit)
      .disabled(!canPickCommit)
  }
}
