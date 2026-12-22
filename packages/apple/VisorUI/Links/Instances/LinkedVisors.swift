import SwiftUI
import VisorKit

struct LinkedVisors: View {
  @Environment(AppModel.self) private var app
  let rows: [LinkMember]

  var body: some View {
    if let link = app.group.link, !rows.isEmpty {
      let backends = app.group.backends

      LinkedInstancesSection(
        group: link.members, rows: rows, shown: app.viewing?.url ?? link.selfURL,
        notes: backends.notes(for: link.members), restartable: backends.restartable(link.members),
        pending: backends.pending, anyAvailable: backends.anyAvailable,
        open: { instance in Task { await app.switchTo(instance) } },
        restart: { backends.restart($0, last: link.selfURL) }
      )
    }
  }
}
