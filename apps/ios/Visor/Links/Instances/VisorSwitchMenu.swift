import SwiftUI
import VisorKit

struct VisorSwitchMenuItems: View {
  @Environment(AppModel.self) private var app
  let members: [LinkMember]
  let shown: LinkMember

  var body: some View {
    let listed = app.viewing != nil ? members.filter { $0.url != app.ownURL } : members

    if app.viewing != nil {
      Button("Back to \(app.homeName ?? "your Visor")", systemImage: "arrow.uturn.backward") {
        app.switchHome()
      }

      if !listed.isEmpty { Divider() }
    }

    ForEach(listed) { member in
      if member.url == shown.url {
        Label(member.name, systemImage: "checkmark")
      } else {
        Button {
          Task { await app.switchTo(member) }
        } label: {
          Text(member.name)
          Text(app.group.nowRead.problem ?? status(app.group.now(on: member)))
        }
        .accessibilityIdentifier("linked-instance")
      }
    }
  }

  private func status(_ now: LinkedNow?) -> String {
    guard let now else { return "Checking" }

    if let error = now.error { return error }

    let working = now.items.filter { $0.status == .running }.count
    let waiting = now.items.filter { ActivityStatus($0).needsOwner }.count

    return (["Online"] + [working > 0 ? "\(working) working" : nil, waiting > 0 ? "\(waiting) need you" : nil])
      .compactMap { $0 }.joined(separator: " · ")
  }
}
