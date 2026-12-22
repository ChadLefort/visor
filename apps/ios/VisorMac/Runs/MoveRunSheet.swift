import SwiftUI
import VisorKit

struct MoveRunSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let run: Run
  let here: String?
  @State private var answers: RunInstances?
  @State private var target: String?
  @State private var submission = Submission()

  private var targets: [RunTarget] {
    (app.group.link?.members ?? []).filter { $0.url != here && $0.url != run.instance?.url }.map { member in
      RunTarget(member, answer: answers?.instances.first { $0.url == member.url })
    }
  }

  var body: some View {
    ConfirmSheet(
      title: "Move \(run.title)", confirm: "Move", pending: "Moving…", submission: submission, ready: target != nil,
      action: move
    ) {
      SheetField(label: "Where it carries on") {
        SheetScroll {
          if run.instance != nil, let here {
            choice(here) {
              Image(systemName: "display").foregroundStyle(Palette.muted).frame(width: 24)
              Text("This instance")
            }
          }

          ForEach(targets) { option in
            choice(option.id) {
              InstanceBadge(instance: option.member, size: 24).opacity(option.pickable ? 1 : 0.5)

              VStack(alignment: .leading, spacing: 1) {
                Text(option.member.name).lineLimit(1)
                Text(option.status).font(.system(size: 12)).foregroundStyle(Palette.muted)
              }
            }
            .disabled(!option.pickable)
          }
        }
      }
    }
    .task { await askInstances() }
  }

  private func choice(_ url: String, @ViewBuilder label: () -> some View) -> some View {
    Toggle(isOn: Binding(get: { target == url }, set: { _ in target = url })) {
      HStack(spacing: Space.sm) { label() }
    }
    .toggleStyle(BoardCheckStyle(mark: .radio))
  }

  private func askInstances() async {
    guard let project = run.project ?? model.ticket?.repository, let client = model.client else { return }

    do {
      answers = try await client.runInstances(project: project)
    } catch {
      submission.problem = error.localizedDescription
    }
  }

  private func move() {
    guard let client = model.client, let target else { return }

    let (moved, key) = (run.key, model.key)

    submission.run {
      try await client.moveRun(moved, of: key, to: target)
      dismiss()
    }
  }
}
