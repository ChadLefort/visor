import SwiftUI
import VisorKit

struct ProjectHeader: View {
  @Environment(AppModel.self) private var app
  let project: Project
  let known: Bool
  let count: Int
  let groups: [[String]]
  let moves: ProjectMoves
  let folds: Folds
  let edit: () -> Void

  var body: some View {
    let path = project.path
    let steps = [("Move up", -1), ("Move down", 1)]
    let landing = { (target: String) in Order.dropPlacement(groups, path, onto: target) }

    GroupHeader(
      title: project.name, count: count, counting: "conversations", tint: project.tint, closed: folds.contains(path),
      fold: { folds.toggle(path) },
      newChat: ("New chat in \(project.name)", { app.compose = NewChatRequest(directory: project) }),
      edit: known ? edit : nil,
      moves: steps.compactMap { label, step in
        Order.stepPlacement(groups, path, by: step).map { placement in HeaderAction(label: label) { move(placement) } }
      },
      lift: known
        ? HeaderLift(
          path, frames: moves.frames, held: Bindable(moves).held, accepts: { landing($0) != nil },
          drop: { target in if let placement = landing(target) { move(placement) } }) : nil,
      landing: HeaderLanding(id: path, frames: moves.frames, held: moves.held),
      icon: { ProjectIcon(project: project) })
  }

  private func move(_ placement: Order.Placement) {
    moves.move(project, placement, in: groups, app: app)
  }
}
