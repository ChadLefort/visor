import SwiftUI
import VisorKit

@Observable
final class BoardDrag {
  struct Choice {
    let issue: JiraIssue
    let column: String
    let moves: [JiraTransition]
  }

  private(set) var lifted: JiraIssue?
  private(set) var landing = false
  /// The system's drag session is still going, settling a drop included.
  private(set) var carrying = false
  var choice: Choice?
  var moves: [String: JiraTransition] = [:]
  var notices: [String: String] = [:]
  var dropped = 0
  var refused = 0
  private var reads: [String: [JiraTransition]] = [:]

  /// Whether the dialog for a drop with several moves is up: a dialog doesn't open while the system's
  /// drag is still settling the drop. A view reads this in its body, so it hears `carrying` end.
  var asking: Bool { choice != nil && !carrying }

  var choosing: Binding<Bool> {
    Binding {
      self.asking
    } set: {
      if !$0 { self.choice = nil }
    }
  }

  func pending(_ issues: [JiraIssue]) -> [JiraIssue] {
    issues.map { issue in
      moves[issue.key].map { issue.moved(to: $0.status, category: $0.statusCategory) } ?? issue
    }
  }

  func transitions(of issue: JiraIssue) -> [JiraTransition]? { reads["\(issue.key) \(issue.status)"] }

  func read(_ issue: JiraIssue, _ client: VisorClient) async throws -> [JiraTransition] {
    if let known = transitions(of: issue) { return known }

    let read = try await client.transitions(of: issue.key)

    reads["\(issue.key) \(issue.status)"] = read

    return read
  }

  func forget(_ issue: JiraIssue) {
    reads = reads.filter { !$0.key.hasPrefix("\(issue.key) ") }
  }

  func carry(_ issue: JiraIssue) -> Bool {
    carrying = true

    guard lifted?.key != issue.key else { return false }

    lifted = issue

    return true
  }

  /// The system's drag ended. Not while it's ending: the drop lands after that, where the board still is.
  func letGo(_ issue: JiraIssue) {
    carrying = false

    if lifted?.key == issue.key { lifted = nil }
  }

  /// A drop is being worked out until `landed`, so the board stays where the drop puts it. The card's
  /// own view may leave its column before its drag says it ended.
  func land() {
    landing = true
    lifted = nil
  }

  func landed() { landing = false }

  func refuse(_ column: String, _ notice: String) {
    notices[column] = notice
    refused += 1
  }

  func reachable(_ column: String, on board: JiraBoard) -> [String]? {
    guard let lifted else { return nil }

    return board.reachable(lifted, in: column, transitions: transitions(of: lifted))
  }

  func refuses(_ column: String, on board: JiraBoard) -> Bool {
    guard let lifted, let reachable = reachable(column, on: board) else { return false }

    return reachable.isEmpty && board.column(of: lifted) != column
  }
}

struct ColumnDrop: ViewModifier {
  let column: String
  let board: JiraBoard
  let drag: BoardDrag
  @Binding var targeted: Bool
  let onDrop: ([String]) -> Void

  func body(content: Content) -> some View {
    let refuses = drag.refuses(column, on: board)

    content
      .dropDestination(for: String.self) { keys, _ in onDrop(keys) }
      .dropConfiguration { _ in DropConfiguration(operation: refuses ? .forbidden : .move) }
      .onDropSessionUpdated { session in
        switch session.phase {
        case .entering, .active: targeted = true
        default: targeted = false
        }
      }
      // A drag that ends somewhere else never says it left.
      .onChange(of: drag.lifted == nil) { if drag.lifted == nil { targeted = false } }
  }
}

struct DropStrip: View {
  let columns: [JiraColumn.Shown]
  let board: JiraBoard
  let drag: BoardDrag
  let onDrop: (String, [String]) -> Void

  var body: some View {
    LazyVGrid(columns: [GridItem(.adaptive(minimum: 108), spacing: 8)], spacing: 8) {
      ForEach(columns, id: \.name) { column in
        Target(column: column, board: board, drag: drag) { onDrop(column.name, $0) }
      }
    }
    .padding(10)
    .glassEffect(.regular, in: .rect(cornerRadius: 24))
    .padding(.horizontal, 16)
    .padding(.bottom, 12)
  }

  private struct Target: View {
    let column: JiraColumn.Shown
    let board: JiraBoard
    let drag: BoardDrag
    let onDrop: ([String]) -> Void
    @State private var targeted = false

    var body: some View {
      let refuses = drag.refuses(column.name, on: board)
      let stage = column.stage(on: board)

      HStack(spacing: 6) {
        Image(systemName: refuses ? "nosign" : "circle.fill")
          .font(.system(size: refuses ? 11 : 7))
          .foregroundStyle(refuses ? Palette.dim : Palette.stage(stage))
        Text(column.name).lineLimit(1).minimumScaleFactor(0.8)
      }
      .font(.footnote.weight(.medium))
      .foregroundStyle(refuses ? Palette.dim : Palette.text)
      .frame(maxWidth: .infinity, minHeight: 44)
      .padding(.horizontal, 8)
      .background(targeted && !refuses ? Palette.accentSoft : Palette.panel.opacity(0.6), in: .capsule)
      .overlay { Capsule().strokeBorder(targeted && !refuses ? Palette.accent : Palette.borderSubtle) }
      .modifier(ColumnDrop(column: column.name, board: board, drag: drag, targeted: $targeted, onDrop: onDrop))
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("jira-drop-\(column.name)")
    }
  }
}
