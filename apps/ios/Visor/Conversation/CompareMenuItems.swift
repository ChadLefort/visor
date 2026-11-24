import SwiftUI
import VisorKit

/// The Changes page's comparisons as the page reports them, with the commit it's compared against
/// among them, and a way to pick another commit.
struct CompareMenuItems: View {
  let changes: DiffChangesReport
  let compare: (String) -> Void
  /// Whether the branch is known, which the commits to pick from are this one's.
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
