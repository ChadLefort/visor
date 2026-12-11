import SwiftUI
import VisorKit

@Observable final class ProjectMoves {
  var held: HeldHeader?
  @ObservationIgnored let frames = HeaderFrames()
  private var moved: [String]?
  @ObservationIgnored private var sending: Task<Void, Never>?

  func order(_ projects: [Project]) -> [String] { moved ?? projects.map(\.path) }

  func settle() { moved = nil }

  func move(_ project: Project, _ placement: Order.Placement, in groups: [[String]], app: AppModel) {
    let change = ProjectOrder.Move(path: project.path, placement)

    guard let next = ProjectOrder.move(groups, change) else { return }

    withAnimation(.snappy) { moved = next }

    let previous = sending

    sending = Task {
      await previous?.value

      let saved: Void? = await app.attempt("Couldn't move \(project.name)") {
        try await $0.moveProject(change)
      }

      if saved == nil { withAnimation(.snappy) { moved = nil } }
    }
  }
}
