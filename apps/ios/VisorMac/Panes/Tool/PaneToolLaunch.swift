import SwiftUI
import VisorKit

extension View {
  // oxlint-disable-next-line visor/comments -- launch arguments passed by the screenshot capture scripts
  /// For screenshots. `-paneTool '[{"action":"split","direction":"down"}]'` runs those tool calls as the server
  /// would send them, in order, once the window has its size; a `pane` of "changed" is the pane the call before
  /// made or changed. `-paneToolAnswers <file>` saves what each answered.
  func runsPaneToolAtLaunch() -> some View {
    #if DEBUG
      modifier(PaneToolAtLaunch())
    #else
      self
    #endif
  }
}

#if DEBUG
  private struct PaneToolAtLaunch: ViewModifier {
    private static let settle = Duration.seconds(1)

    @Environment(AppModel.self) private var app
    @State private var ran = false

    func body(content: Content) -> some View {
      let area = PaneStore.shared.area

      content.task(id: [area.width, area.height, app.dashboard == nil ? 0 : 1]) {
        try? await Task.sleep(for: Self.settle)

        if !Task.isCancelled { await run() }
      }
    }

    private func argument(_ name: String) -> String? {
      let arguments = ProcessInfo.processInfo.arguments

      return arguments.firstIndex(of: "-\(name)").flatMap {
        arguments.indices.contains($0 + 1) ? arguments[$0 + 1] : nil
      }
    }

    private func run() async {
      guard !ran, PaneLaunchWindow.sized, app.dashboard != nil, let text = argument("paneTool"),
        let calls = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [[String: Any]]
      else { return }

      ran = true

      let runner = PaneCommandRunner(app: app, store: .shared)
      var outcomes: [PaneOutcome] = []
      var changed: PaneID?

      for var call in calls {
        if call["pane"] as? String == "changed" { call["pane"] = changed?.raw }

        guard let data = try? JSONSerialization.data(withJSONObject: call),
          let command = try? JSONDecoder().decode(PaneCommand.self, from: data)
        else { continue }

        let outcome = await runner.run(command)

        if case .layout(let layout) = outcome { changed = layout.changed ?? changed }

        outcomes.append(outcome)

        if command.action != .list { try? await Task.sleep(for: .milliseconds(300)) }
      }

      guard let file = argument("paneToolAnswers"), let data = try? JSONEncoder().encode(outcomes) else { return }

      try? data.write(to: URL(fileURLWithPath: file))
    }
  }
#endif
